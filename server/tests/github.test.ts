import crypto from "node:crypto";
import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../src/database";
import { github } from "../src/database/schema";
import {
    clearGithubTokenCache,
    createGithubAppJwt,
    githubApiBase,
    githubClient,
    normalizeGithubUrl,
    verifyGithubWebhookSignature,
} from "../src/modules/github/api";
import { registerGitClient } from "../src/modules/git-provider/client";
import { createTestUser, json, mockFetch, request, type TestUser } from "./helpers";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

let fetchMock: ReturnType<typeof mockFetch> | undefined;
afterEach(() => {
    fetchMock?.restore();
    fetchMock = undefined;
    clearGithubTokenCache();
    registerGitClient("github", githubClient);
});

describe("GitHub helpers", () => {
    it("normalizes GitHub and GitHub Enterprise URLs", () => {
        expect(normalizeGithubUrl()).toBe("https://github.com");
        expect(normalizeGithubUrl("https://github.acme.internal/")).toBe("https://github.acme.internal");
        expect(githubApiBase("https://github.com")).toBe("https://api.github.com");
        expect(githubApiBase("https://github.acme.internal")).toBe("https://github.acme.internal/api/v3");
    });

    it("creates a valid RS256 GitHub App JWT", () => {
        const jwt = createGithubAppJwt(12345, privateKey, 1_700_000_000);
        const [headerB64, payloadB64, signatureB64] = jwt.split(".");
        expect(JSON.parse(Buffer.from(headerB64, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
        expect(JSON.parse(Buffer.from(payloadB64, "base64url").toString())).toEqual({
            iat: 1_700_000_000 - 60,
            exp: 1_700_000_000 + 9 * 60,
            iss: "12345",
        });

        const verified = crypto.verify(
            "RSA-SHA256",
            Buffer.from(`${headerB64}.${payloadB64}`),
            publicKey,
            Buffer.from(signatureB64, "base64url"),
        );
        expect(verified).toBe(true);
    });

    it("verifies X-Hub-Signature-256 HMAC signatures", () => {
        const body = JSON.stringify({ zen: "Keep it logically awesome." });
        const sig = `sha256=${crypto.createHmac("sha256", "whsec_123").update(body).digest("hex")}`;
        expect(verifyGithubWebhookSignature(body, sig, "whsec_123")).toBe(true);
        expect(verifyGithubWebhookSignature(body, sig, "wrong")).toBe(false);
        expect(verifyGithubWebhookSignature(body, "sha256=deadbeef", "whsec_123")).toBe(false);
        expect(verifyGithubWebhookSignature(body, null, "whsec_123")).toBe(false);
    });
});

describe("GitHub App integration flow", () => {
    let owner: TestUser;

    beforeAll(async () => {
        owner = await createTestUser();
    });

    it("completes manifest -> callback -> setup -> repositories/branches -> webhook lifecycle", async () => {
        // 1. Generate manifest
        const manifestRes = await request(
            "GET",
            "/api/github/manifest?name=Acme%20GitHub&organization=acme-org&shared=true",
            { cookie: owner.cookie },
        );
        expect(manifestRes.status).toBe(200);
        const { actionUrl, manifest, state } = manifestRes.body.data;
        expect(actionUrl).toContain("https://github.com/organizations/acme-org/settings/apps/new?state=");
        const parsedManifest = JSON.parse(manifest);
        expect(parsedManifest.redirect_url).toBe("http://localhost:4000/api/github/callback");
        expect(parsedManifest.setup_url).toBe("http://localhost:4000/api/github/setup");
        // Local server URL omits hook_attributes so GitHub does not reject localhost
        expect(parsedManifest.hook_attributes).toBeUndefined();

        // 2. Callback exchanges manifest code for app credentials
        fetchMock = mockFetch((url, init) => {
            if (url === "https://api.github.com/app-manifests/temp-code-123/conversions" && init.method === "POST") {
                return json({
                    id: 778899,
                    slug: "shiplet-acme-app",
                    name: "shiplet-acme-app",
                    client_id: "Iv1.abc",
                    client_secret: "gh_client_secret",
                    pem: privateKey,
                    webhook_secret: "whsec_live_secret",
                });
            }
            return new Response("", { status: 404 });
        });

        const callbackRes = await request(
            "GET",
            `/api/github/callback?code=temp-code-123&state=${encodeURIComponent(state)}`,
        );
        expect(callbackRes.status).toBe(302);
        const installRedirect = callbackRes.headers.get("location")!;
        expect(installRedirect).toContain("https://github.com/apps/shiplet-acme-app/installations/new?state=");
        const installState = new URL(installRedirect).searchParams.get("state")!;

        // Provider is created but not installed yet
        const listBeforeInstall = await request("GET", "/api/git-providers", { cookie: owner.cookie });
        const created = listBeforeInstall.body.data.find((p: { name: string }) => p.name === "Acme GitHub");
        expect(created).toBeDefined();
        expect(created.shared).toBe(true);
        expect(created.github.installed).toBe(false);

        // Secrets are encrypted in DB
        const [dbRow] = await db.select().from(github).where(eq(github.gitProviderId, created.id));
        expect(dbRow.privateKey?.startsWith("enc:v1:")).toBe(true);
        expect(dbRow.clientSecret?.startsWith("enc:v1:")).toBe(true);
        expect(dbRow.webhookSecret?.startsWith("enc:v1:")).toBe(true);

        // 3. Setup callback records installation_id
        const setupRes = await request(
            "GET",
            `/api/github/setup?installation_id=554433&setup_action=install&state=${encodeURIComponent(installState)}`,
        );
        expect(setupRes.status).toBe(302);
        expect(setupRes.headers.get("location")).toBe("http://localhost:3000/settings?tab=git&connected=github");

        // Install URL endpoint works for re-installing / reconfiguring
        const installUrlRes = await request("GET", `/api/github/${created.id}/install`, { cookie: owner.cookie });
        expect(installUrlRes.status).toBe(200);
        expect(installUrlRes.body.data.installUrl).toContain("https://github.com/apps/shiplet-acme-app/installations/new?state=");

        // 4. Repositories and branches use RS256 App JWT -> installation token (and cache the token)
        fetchMock.restore();
        fetchMock = mockFetch((url, init) => {
            if (url === "https://api.github.com/app/installations/554433/access_tokens" && init.method === "POST") {
                return json({
                    token: "ghs_installation_token_1",
                    expires_at: new Date(Date.now() + 3600_000).toISOString(),
                });
            }
            if (url === "https://api.github.com/installation/repositories?per_page=100") {
                const authHeader = (init.headers as Record<string, string>)?.Authorization;
                expect(authHeader).toBe("Bearer ghs_installation_token_1");
                return json({
                    repositories: [
                        {
                            id: 101,
                            name: "web",
                            full_name: "acme-org/web",
                            default_branch: "main",
                            private: true,
                            html_url: "https://github.com/acme-org/web",
                            clone_url: "https://github.com/acme-org/web.git",
                        },
                    ],
                });
            }
            if (url === "https://api.github.com/repos/acme-org/web/branches?per_page=100") {
                return json([
                    { name: "main", commit: { sha: "11223344" }, protected: true },
                    { name: "feat/ui", commit: { sha: "55667788" }, protected: false },
                ]);
            }
            return new Response("", { status: 404 });
        });

        const reposRes = await request("GET", `/api/git-providers/${created.id}/repositories`, { cookie: owner.cookie });
        expect(reposRes.status).toBe(200);
        expect(reposRes.body.data).toEqual([
            {
                id: "101",
                name: "web",
                fullName: "acme-org/web",
                defaultBranch: "main",
                private: true,
                htmlUrl: "https://github.com/acme-org/web",
                cloneUrl: "https://github.com/acme-org/web.git",
            },
        ]);

        const branchesRes = await request(
            "GET",
            `/api/git-providers/${created.id}/branches?repo=acme-org/web`,
            { cookie: owner.cookie },
        );
        expect(branchesRes.status).toBe(200);
        expect(branchesRes.body.data).toHaveLength(2);

        // Installation token was only requested once thanks to caching
        const tokenCalls = fetchMock.calls.filter((c) => c.url.endsWith("/access_tokens"));
        expect(tokenCalls).toHaveLength(1);

        // 5. Webhook verification & installation removal
        const webhookPayload = JSON.stringify({
            action: "deleted",
            installation: { id: 554433 },
        });
        const validSig = `sha256=${crypto.createHmac("sha256", "whsec_live_secret").update(webhookPayload).digest("hex")}`;

        const badWebhook = await request("POST", "/api/github/webhook", {
            body: webhookPayload,
            headers: {
                "x-github-event": "installation",
                "x-github-signature-256": "sha256=bad",
            },
        });
        expect(badWebhook.status).toBe(401);

        const goodWebhook = await request("POST", "/api/github/webhook", {
            body: webhookPayload,
            headers: {
                "x-github-event": "installation",
                "x-github-signature-256": validSig,
            },
        });
        expect(goodWebhook.status).toBe(200);
        expect(goodWebhook.body.event).toBe("installation");

        const [afterDelete] = await db.select().from(github).where(eq(github.gitProviderId, created.id));
        expect(afterDelete.installationId).toBeNull();
    });
});
