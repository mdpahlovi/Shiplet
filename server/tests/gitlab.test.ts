import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../src/database";
import { gitlab } from "../src/database/schema";
import { decryptNullable } from "../src/lib/crypto";
import { registerGitClient } from "../src/modules/git-provider/client";
import { gitlabBase, gitlabClient, normalizeGitlabUrl } from "../src/modules/gitlab/api";
import { createTestUser, json, mockFetch, request, type TestUser } from "./helpers";

let fetchMock: ReturnType<typeof mockFetch> | undefined;
afterEach(() => {
    fetchMock?.restore();
    fetchMock = undefined;
    registerGitClient("gitlab", gitlabClient);
});

describe("GitLab helpers", () => {
    it("normalizes GitLab URLs and prefers internalUrl for server API requests", () => {
        expect(normalizeGitlabUrl()).toBe("https://gitlab.com");
        expect(normalizeGitlabUrl("https://git.acme.io/")).toBe("https://git.acme.io");
        expect(gitlabBase({ url: "https://git.acme.io", internalUrl: null })).toBe("https://git.acme.io");
        expect(gitlabBase({ url: "https://git.acme.io", internalUrl: "http://10.0.0.12:8080/" })).toBe("http://10.0.0.12:8080");
    });
});

describe("GitLab OAuth integration flow", () => {
    let owner: TestUser;
    let teammate: TestUser;

    beforeAll(async () => {
        owner = await createTestUser();
        teammate = await createTestUser({ organizationId: owner.organizationId });
    });

    it("completes create -> callback -> update -> repositories/branches -> auto token refresh", async () => {
        // 1. Create GitLab OAuth provider
        const createRes = await request("POST", "/api/gitlab", {
            cookie: owner.cookie,
            body: {
                name: "Acme GitLab",
                url: "https://gitlab.com",
                internalUrl: "http://gitlab.internal:8080",
                applicationId: "gl_app_id_123",
                secret: "gl_app_secret_xyz",
                groupName: "acme-team",
                shared: true,
            },
        });
        expect(createRes.status).toBe(200);
        const { provider, authorizeUrl } = createRes.body.data;
        expect(provider.name).toBe("Acme GitLab");
        expect(provider.gitlab.connected).toBe(false);
        expect(provider.gitlab.redirectUri).toBe("http://localhost:4000/api/gitlab/callback");

        const authUrl = new URL(authorizeUrl);
        expect(authUrl.origin + authUrl.pathname).toBe("https://gitlab.com/oauth/authorize");
        expect(authUrl.searchParams.get("client_id")).toBe("gl_app_id_123");
        expect(authUrl.searchParams.get("scope")).toBe("api read_user read_repository");
        const state = authUrl.searchParams.get("state")!;

        // Secret is encrypted in DB
        const [initialRow] = await db.select().from(gitlab).where(eq(gitlab.gitProviderId, provider.id));
        expect(initialRow.secret?.startsWith("enc:v1:")).toBe(true);

        // 2. OAuth callback exchanges authorization code via internalUrl
        const nowSeconds = Math.floor(Date.now() / 1000);
        fetchMock = mockFetch((url, init) => {
            if (url === "http://gitlab.internal:8080/oauth/token" && init.method === "POST") {
                const params = new URLSearchParams(String(init.body));
                expect(params.get("grant_type")).toBe("authorization_code");
                expect(params.get("client_id")).toBe("gl_app_id_123");
                expect(params.get("client_secret")).toBe("gl_app_secret_xyz");
                expect(params.get("code")).toBe("gl_auth_code_999");
                return json({
                    access_token: "gl_access_1",
                    refresh_token: "gl_refresh_1",
                    expires_in: 7200,
                    created_at: nowSeconds,
                });
            }
            return new Response("", { status: 404 });
        });

        const callbackRes = await request(
            "GET",
            `/api/gitlab/callback?code=gl_auth_code_999&state=${encodeURIComponent(state)}`,
        );
        expect(callbackRes.status).toBe(302);
        expect(callbackRes.headers.get("location")).toBe("http://localhost:3000/settings?tab=git&connected=gitlab");

        // Verify authorize URL endpoint works for reconnecting
        const reconnectRes = await request("GET", `/api/gitlab/${provider.id}/authorize`, { cookie: owner.cookie });
        expect(reconnectRes.status).toBe(200);
        expect(reconnectRes.body.data.authorizeUrl).toContain("https://gitlab.com/oauth/authorize");

        // 3. Update provider settings (keeping secret when blank, enforcing permissions)
        const forbiddenUpdate = await request("PUT", `/api/gitlab/${provider.id}`, {
            cookie: teammate.cookie,
            body: { name: "Unauthorized" },
        });
        expect(forbiddenUpdate.status).toBe(403);

        const updateRes = await request("PUT", `/api/gitlab/${provider.id}`, {
            cookie: owner.cookie,
            body: { name: "Acme GitLab Self-Hosted", secret: "", groupName: "acme-platform" },
        });
        expect(updateRes.status).toBe(200);
        expect(updateRes.body.data.name).toBe("Acme GitLab Self-Hosted");
        expect(updateRes.body.data.gitlab.groupName).toBe("acme-platform");
        expect(updateRes.body.data.gitlab.connected).toBe(true);

        // 4. Expire token in DB to test automatic refresh during repository listing
        await db
            .update(gitlab)
            .set({ expiresAt: nowSeconds - 10 })
            .where(eq(gitlab.gitProviderId, provider.id));

        fetchMock.restore();
        fetchMock = mockFetch((url, init) => {
            if (url === "http://gitlab.internal:8080/oauth/token" && init.method === "POST") {
                const params = new URLSearchParams(String(init.body));
                expect(params.get("grant_type")).toBe("refresh_token");
                expect(params.get("refresh_token")).toBe("gl_refresh_1");
                return json({
                    access_token: "gl_access_2_refreshed",
                    refresh_token: "gl_refresh_2",
                    expires_in: 7200,
                    created_at: nowSeconds,
                });
            }
            if (
                url ===
                "http://gitlab.internal:8080/api/v4/groups/acme-platform/projects?include_subgroups=true&per_page=100&simple=true"
            ) {
                const authHeader = (init.headers as Record<string, string>)?.Authorization;
                expect(authHeader).toBe("Bearer gl_access_2_refreshed");
                return json([
                    {
                        id: 501,
                        name: "api-service",
                        path_with_namespace: "acme-platform/api-service",
                        default_branch: "main",
                        visibility: "private",
                        web_url: "https://gitlab.com/acme-platform/api-service",
                        http_url_to_repo: "https://gitlab.com/acme-platform/api-service.git",
                    },
                ]);
            }
            if (url === "http://gitlab.internal:8080/api/v4/projects/acme-platform%2Fapi-service/repository/branches?per_page=100") {
                return json([{ name: "main", commit: { id: "deadbeef123" }, protected: true }]);
            }
            return new Response("", { status: 404 });
        });

        const reposRes = await request("GET", `/api/git-providers/${provider.id}/repositories`, { cookie: owner.cookie });
        expect(reposRes.status).toBe(200);
        expect(reposRes.body.data).toEqual([
            {
                id: "501",
                name: "api-service",
                fullName: "acme-platform/api-service",
                defaultBranch: "main",
                private: true,
                htmlUrl: "https://gitlab.com/acme-platform/api-service",
                cloneUrl: "https://gitlab.com/acme-platform/api-service.git",
            },
        ]);

        const [afterRefresh] = await db.select().from(gitlab).where(eq(gitlab.gitProviderId, provider.id));
        expect(decryptNullable(afterRefresh.accessToken)).toBe("gl_access_2_refreshed");
        expect(decryptNullable(afterRefresh.refreshToken)).toBe("gl_refresh_2");

        const branchesRes = await request(
            "GET",
            `/api/git-providers/${provider.id}/branches?repo=${encodeURIComponent("acme-platform/api-service")}`,
            { cookie: owner.cookie },
        );
        expect(branchesRes.status).toBe(200);
        expect(branchesRes.body.data).toEqual([{ name: "main", commitSha: "deadbeef123", protected: true }]);
    });
});
