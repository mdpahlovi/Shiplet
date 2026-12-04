import { beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../src/database";
import { gitProvider, github, gitlab } from "../src/database/schema";
import { encrypt } from "../src/lib/crypto";
import { registerGitClient } from "../src/modules/git-provider/client";
import { createTestUser, request, type TestUser } from "./helpers";

describe("git-providers API", () => {
    let owner: TestUser;
    let teammate: TestUser;
    let outsider: TestUser;

    beforeAll(async () => {
        owner = await createTestUser();
        teammate = await createTestUser({ organizationId: owner.organizationId });
        outsider = await createTestUser();
    });

    async function seedGithubProvider(opts: { name?: string; shared?: boolean; installed?: boolean } = {}) {
        const [prov] = await db
            .insert(gitProvider)
            .values({
                name: opts.name ?? "Acme GitHub",
                type: "github",
                shared: opts.shared ?? false,
                organizationId: owner.organizationId,
                userId: owner.id,
            })
            .returning();

        await db.insert(github).values({
            gitProviderId: prov.id,
            appName: "shiplet-acme",
            appSlug: "shiplet-acme",
            appId: 4242,
            clientId: "Iv1.test",
            clientSecret: encrypt("secret-client"),
            privateKey: encrypt("-----BEGIN RSA PRIVATE KEY-----"),
            webhookSecret: encrypt("whsec_test"),
            installationId: opts.installed === false ? null : "998877",
            url: "https://github.com",
        });

        return prov;
    }

    async function seedGitlabProvider(opts: { name?: string; shared?: boolean; connected?: boolean; expired?: boolean } = {}) {
        const [prov] = await db
            .insert(gitProvider)
            .values({
                name: opts.name ?? "Acme GitLab",
                type: "gitlab",
                shared: opts.shared ?? false,
                organizationId: owner.organizationId,
                userId: owner.id,
            })
            .returning();

        const past = Math.floor(Date.now() / 1000) - 3600;
        const future = Math.floor(Date.now() / 1000) + 3600;

        await db.insert(gitlab).values({
            gitProviderId: prov.id,
            url: "https://gitlab.com",
            applicationId: "app-123",
            secret: encrypt("gl-secret"),
            accessToken: opts.connected === false ? null : encrypt("gl-access-token"),
            refreshToken: opts.expired ? null : encrypt("gl-refresh-token"),
            expiresAt: opts.expired ? past : future,
            groupName: "acme-group",
        });

        return prov;
    }

    it("requires authentication", async () => {
        const res = await request("GET", "/api/git-providers");
        expect(res.status).toBe(401);
    });

    it("lists providers with safe metadata and strips all secrets", async () => {
        const gh = await seedGithubProvider({ name: "Private GH", shared: false, installed: true });
        const gl = await seedGitlabProvider({ name: "Shared GL", shared: true, connected: true, expired: true });

        const res = await request("GET", "/api/git-providers", { cookie: owner.cookie });
        expect(res.status).toBe(200);

        const ghItem = res.body.data.find((p: { id: string }) => p.id === gh.id);
        expect(ghItem).toBeDefined();
        expect(ghItem.github).toMatchObject({
            appName: "shiplet-acme",
            appSlug: "shiplet-acme",
            appId: 4242,
            installationId: "998877",
            installed: true,
        });
        expect(ghItem.github.privateKey).toBeUndefined();
        expect(ghItem.github.clientSecret).toBeUndefined();
        expect(ghItem.github.webhookSecret).toBeUndefined();

        const glItem = res.body.data.find((p: { id: string }) => p.id === gl.id);
        expect(glItem).toBeDefined();
        expect(glItem.gitlab).toMatchObject({
            url: "https://gitlab.com",
            groupName: "acme-group",
            connected: true,
            expired: true,
        });
        expect(glItem.gitlab.secret).toBeUndefined();
        expect(glItem.gitlab.accessToken).toBeUndefined();
        expect(glItem.gitlab.refreshToken).toBeUndefined();

        // Teammate sees only the shared provider
        const teammateList = await request("GET", "/api/git-providers", { cookie: teammate.cookie });
        const teammateIds = teammateList.body.data.map((p: { id: string }) => p.id);
        expect(teammateIds).toContain(gl.id);
        expect(teammateIds).not.toContain(gh.id);

        // Outsider sees nothing
        const outsiderList = await request("GET", "/api/git-providers", { cookie: outsider.cookie });
        expect(outsiderList.body.data).toHaveLength(0);
    });

    it("updates name and shared flag, enforcing permissions", async () => {
        const prov = await seedGithubProvider({ name: "Initial Name", shared: true });

        const forbidden = await request("PUT", `/api/git-providers/${prov.id}`, {
            cookie: teammate.cookie,
            body: { name: "Nope" },
        });
        expect(forbidden.status).toBe(403);

        const updated = await request("PUT", `/api/git-providers/${prov.id}`, {
            cookie: owner.cookie,
            body: { name: "Updated Name", shared: false },
        });
        expect(updated.status).toBe(200);
        expect(updated.body.data).toMatchObject({ name: "Updated Name", shared: false });
    });

    it("deletes a provider and cascades to the child github/gitlab record", async () => {
        const prov = await seedGithubProvider({ name: "To Delete", shared: true });

        const forbidden = await request("DELETE", `/api/git-providers/${prov.id}`, { cookie: teammate.cookie });
        expect(forbidden.status).toBe(403);

        const deleted = await request("DELETE", `/api/git-providers/${prov.id}`, { cookie: owner.cookie });
        expect(deleted.status).toBe(200);

        const childRows = await db.select().from(github).where(eq(github.gitProviderId, prov.id));
        expect(childRows).toHaveLength(0);
    });

    it("delegates repository and branch listing to the registered GitClient", async () => {
        const prov = await seedGithubProvider({ name: "Client Test" });

        registerGitClient("github", {
            async listRepositories(providerId) {
                expect(providerId).toBe(prov.id);
                return [
                    {
                        id: "1",
                        name: "shiplet",
                        fullName: "acme/shiplet",
                        defaultBranch: "main",
                        private: true,
                        htmlUrl: "https://github.com/acme/shiplet",
                        cloneUrl: "https://github.com/acme/shiplet.git",
                    },
                ];
            },
            async listBranches(providerId, repo) {
                expect(providerId).toBe(prov.id);
                expect(repo).toBe("acme/shiplet");
                return [{ name: "main", commitSha: "abc1234", protected: true }];
            },
            async getCommitInfo() {
                return { sha: "abc1234", message: "test commit" };
            },
            async getCloneAuth() {
                return { cloneUrl: "https://github.com/acme/shiplet.git", username: "x-access-token", token: "tok" };
            },
        });

        const reposRes = await request("GET", `/api/git-providers/${prov.id}/repositories`, { cookie: owner.cookie });
        expect(reposRes.status).toBe(200);
        expect(reposRes.body.data).toHaveLength(1);
        expect(reposRes.body.data[0].fullName).toBe("acme/shiplet");

        const branchesRes = await request("GET", `/api/git-providers/${prov.id}/branches?repo=acme/shiplet`, {
            cookie: owner.cookie,
        });
        expect(branchesRes.status).toBe(200);
        expect(branchesRes.body.data).toEqual([{ name: "main", commitSha: "abc1234", protected: true }]);
    });
});
