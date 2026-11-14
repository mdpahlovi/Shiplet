import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../src/database";
import { registry } from "../src/database/schema";
import { normalizeRegistryUrl, parseChallenge, registryApiBase } from "../src/modules/registry/docker";
import { createTestUser, json, mockFetch, request, type TestUser } from "./helpers";

const base = {
    name: "Docker Hub",
    type: "dockerhub",
    url: "docker.io",
    username: "shiplet",
    password: "hunter2",
};

let fetchMock: ReturnType<typeof mockFetch> | undefined;
afterEach(() => {
    fetchMock?.restore();
    fetchMock = undefined;
});

describe("registry helpers", () => {
    it("normalizes registry URLs", () => {
        expect(normalizeRegistryUrl("dockerhub", "anything")).toBe("docker.io");
        expect(normalizeRegistryUrl("ghcr", "")).toBe("ghcr.io");
        expect(normalizeRegistryUrl("custom", "https://registry.example.com:5000/v2/")).toBe("registry.example.com:5000");
        expect(normalizeRegistryUrl("custom", "http://10.0.0.5:5000")).toBe("http://10.0.0.5:5000");
        expect(() => normalizeRegistryUrl("custom", "   ")).toThrow();
    });

    it("maps Docker Hub to its API host", () => {
        expect(registryApiBase("docker.io")).toBe("https://registry-1.docker.io");
        expect(registryApiBase("http://10.0.0.5:5000")).toBe("http://10.0.0.5:5000");
    });

    it("parses WWW-Authenticate challenges", () => {
        expect(parseChallenge('Bearer realm="https://auth.docker.io/token",service="registry.docker.io"')).toEqual({
            scheme: "bearer",
            params: { realm: "https://auth.docker.io/token", service: "registry.docker.io" },
        });
        expect(parseChallenge('Basic realm="Registry"')?.scheme).toBe("basic");
        expect(parseChallenge(null)).toBeNull();
    });
});

describe("registries API", () => {
    let owner: TestUser;
    let teammate: TestUser;
    let outsider: TestUser;

    beforeAll(async () => {
        owner = await createTestUser();
        teammate = await createTestUser({ organizationId: owner.organizationId });
        outsider = await createTestUser();
    });

    it("requires authentication", async () => {
        const res = await request("GET", "/api/registries");
        expect(res.status).toBe(401);
    });

    it("validates the request body", async () => {
        const res = await request("POST", "/api/registries", { cookie: owner.cookie, body: { name: "" } });
        expect(res.status).toBe(422);
    });

    it("creates a registry, encrypts the password and never returns it", async () => {
        const res = await request("POST", "/api/registries", { cookie: owner.cookie, body: base });
        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({ name: "Docker Hub", type: "dockerhub", url: "docker.io", shared: false, canManage: true });
        expect(res.body.data.password).toBeUndefined();
        expect(res.body.data.organizationId).toBeUndefined();

        const [row] = await db.select().from(registry).where(eq(registry.id, res.body.data.id));
        expect(row.password).not.toBe("hunter2");
        expect(row.password.startsWith("enc:v1:")).toBe(true);
    });

    it("scopes private registries to their owner and shared ones to the organization", async () => {
        const shared = await request("POST", "/api/registries", {
            cookie: owner.cookie,
            body: { ...base, name: "Shared GHCR", type: "ghcr", shared: true },
        });

        const teammateList = await request("GET", "/api/registries", { cookie: teammate.cookie });
        const names = teammateList.body.data.map((r: { name: string }) => r.name);
        expect(names).toContain("Shared GHCR");
        expect(names).not.toContain("Docker Hub");

        const outsiderList = await request("GET", "/api/registries", { cookie: outsider.cookie });
        expect(outsiderList.body.data).toHaveLength(0);

        const outsiderGet = await request("GET", `/api/registries/${shared.body.data.id}`, { cookie: outsider.cookie });
        expect(outsiderGet.status).toBe(404);
    });

    it("lets only the creator or an organization admin modify a shared registry", async () => {
        const created = await request("POST", "/api/registries", {
            cookie: owner.cookie,
            body: { ...base, name: "Team Registry", shared: true },
        });
        const id = created.body.data.id;

        const teammateView = await request("GET", `/api/registries/${id}`, { cookie: teammate.cookie });
        expect(teammateView.body.data.canManage).toBe(false);

        const forbidden = await request("PUT", `/api/registries/${id}`, { cookie: teammate.cookie, body: { name: "Hijacked" } });
        expect(forbidden.status).toBe(403);

        const forbiddenDelete = await request("DELETE", `/api/registries/${id}`, { cookie: teammate.cookie });
        expect(forbiddenDelete.status).toBe(403);

        const admin = await createTestUser({ organizationId: owner.organizationId, role: "admin" });
        const adminUpdate = await request("PUT", `/api/registries/${id}`, { cookie: admin.cookie, body: { name: "Renamed by admin" } });
        expect(adminUpdate.status).toBe(200);
        expect(adminUpdate.body.data.name).toBe("Renamed by admin");
    });

    it("updates fields and keeps the password when omitted", async () => {
        const created = await request("POST", "/api/registries", { cookie: owner.cookie, body: base });
        const id = created.body.data.id;
        const [before] = await db.select().from(registry).where(eq(registry.id, id));

        const res = await request("PUT", `/api/registries/${id}`, {
            cookie: owner.cookie,
            body: { type: "custom", url: "https://registry.example.com/", password: "", imagePrefix: " acme " },
        });
        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({ type: "custom", url: "registry.example.com", imagePrefix: "acme" });

        const [after] = await db.select().from(registry).where(eq(registry.id, id));
        expect(after.password).toBe(before.password);

        await request("PUT", `/api/registries/${id}`, { cookie: owner.cookie, body: { password: "new-secret" } });
        const [changed] = await db.select().from(registry).where(eq(registry.id, id));
        expect(changed.password).not.toBe(before.password);
    });

    it("deletes a registry", async () => {
        const created = await request("POST", "/api/registries", { cookie: owner.cookie, body: base });
        const id = created.body.data.id;

        const res = await request("DELETE", `/api/registries/${id}`, { cookie: owner.cookie });
        expect(res.status).toBe(200);

        const after = await request("GET", `/api/registries/${id}`, { cookie: owner.cookie });
        expect(after.status).toBe(404);
    });

    describe("connection test", () => {
        const bearerRegistry = (validPassword: string) =>
            mockFetch((url, init) => {
                const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
                if (url === "https://registry-1.docker.io/v2/") {
                    if (auth === "Bearer good-token") return new Response("{}", { status: 200 });
                    return new Response("", {
                        status: 401,
                        headers: { "www-authenticate": 'Bearer realm="https://auth.docker.io/token",service="registry.docker.io"' },
                    });
                }
                if (url.startsWith("https://auth.docker.io/token")) {
                    const expected = `Basic ${Buffer.from(`shiplet:${validPassword}`).toString("base64")}`;
                    return auth === expected ? json({ token: "good-token" }) : new Response("", { status: 401 });
                }
                return new Response("", { status: 404 });
            });

        it("succeeds with valid bearer-token credentials", async () => {
            fetchMock = bearerRegistry("hunter2");
            const res = await request("POST", "/api/registries/test", { cookie: owner.cookie, body: base });
            expect(res.status).toBe(200);
            expect(res.body.data.ok).toBe(true);

            const tokenCall = fetchMock.calls.find((c) => c.url.startsWith("https://auth.docker.io/token"));
            expect(tokenCall?.url).toContain("service=registry.docker.io");
            expect(tokenCall?.url).toContain("account=shiplet");
        });

        it("fails with invalid credentials", async () => {
            fetchMock = bearerRegistry("other");
            const res = await request("POST", "/api/registries/test", { cookie: owner.cookie, body: base });
            expect(res.status).toBe(400);
            expect(res.body.message).toBe("Invalid username or password");
        });

        it("supports basic-auth registries", async () => {
            fetchMock = mockFetch((_url, init) => {
                const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
                if (auth === `Basic ${Buffer.from("shiplet:hunter2").toString("base64")}`) return new Response("{}", { status: 200 });
                return new Response("", { status: 401, headers: { "www-authenticate": 'Basic realm="Registry"' } });
            });

            const res = await request("POST", "/api/registries/test", {
                cookie: owner.cookie,
                body: { ...base, type: "custom", url: "registry.example.com" },
            });
            expect(res.status).toBe(200);
            expect(fetchMock.calls[0].url).toBe("https://registry.example.com/v2/");
        });

        it("reports unreachable registries", async () => {
            fetchMock = mockFetch(() => {
                throw new Error("getaddrinfo ENOTFOUND");
            });
            const res = await request("POST", "/api/registries/test", {
                cookie: owner.cookie,
                body: { ...base, type: "custom", url: "nope.invalid" },
            });
            expect(res.status).toBe(400);
            expect(res.body.message).toContain("Could not reach registry");
        });

        it("tests saved credentials using the decrypted password", async () => {
            const created = await request("POST", "/api/registries", { cookie: owner.cookie, body: base });
            fetchMock = bearerRegistry("hunter2");

            const res = await request("POST", `/api/registries/${created.body.data.id}/test`, { cookie: owner.cookie });
            expect(res.status).toBe(200);
            expect(res.body.data.ok).toBe(true);
        });
    });
});
