import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { core } from "../src/lib/kubernetes";
import { createTestUser, request, type TestUser } from "./helpers";

const createdNamespaces: string[] = [];
const randomNs = (prefix = "test") => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;

async function createNamespace(name: string) {
    createdNamespaces.push(name);
    await core.createNamespace({ body: { metadata: { name } } });
}

async function namespaceExists(name: string) {
    try {
        await core.readNamespace({ name });
        return true;
    } catch {
        return false;
    }
}

/** Namespace deletion in Kubernetes is asynchronous, so poll until it is actually gone. */
async function waitForNamespaceGone(name: string, timeoutMs = 10_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (!(await namespaceExists(name))) return;
        await Bun.sleep(250);
    }
    throw new Error(`Namespace "${name}" was not deleted within ${timeoutMs}ms`);
}

afterAll(async () => {
    for (const name of createdNamespaces) {
        try {
            await core.deleteNamespace({ name });
        } catch {}
    }
});

describe("project API", () => {
    let manager: TestUser;
    let member: TestUser;
    let outsider: TestUser;

    beforeAll(async () => {
        manager = await createTestUser();
        member = await createTestUser({ organizationId: manager.organizationId, role: "member" });
        outsider = await createTestUser();
    });

    describe("authentication & validation", () => {
        it("rejects unauthenticated requests on every endpoint", async () => {
            // Bodies are valid here so schema validation does not mask the auth check.
            const cases: Array<[string, string, any?]> = [
                ["GET", "/api/projects/"],
                ["POST", "/api/projects/", { name: "Unauthenticated" }],
                ["GET", "/api/projects/namespaces"],
                ["POST", "/api/projects/import", { namespace: "unauthenticated" }],
                ["GET", "/api/projects/anything"],
                ["PUT", "/api/projects/anything", {}],
                ["DELETE", "/api/projects/anything"],
            ];

            for (const [method, path, body] of cases) {
                const res = await request(method, path, { body });
                expect(res.status).toBe(401);
                expect(res.body.code).toBe("UNAUTHORIZED");
            }
        });

        it("validates create and import bodies", async () => {
            const create = await request("POST", "/api/projects/", { cookie: manager.cookie, body: {} });
            expect(create.status).toBe(422);
            expect(create.body.code).toBe("VALIDATION_ERROR");

            const imported = await request("POST", "/api/projects/import", { cookie: manager.cookie, body: {} });
            expect(imported.status).toBe(422);
        });
    });

    describe("POST /api/projects/ (create)", () => {
        it("creates a project and its Kubernetes namespace", async () => {
            const namespace = randomNs("create");
            createdNamespaces.push(namespace);

            const res = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Demo App", description: "Hello world", namespace },
            });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.message).toBe("Project created successfully");
            expect(res.body.data).toMatchObject({
                name: "Demo App",
                description: "Hello world",
                namespace,
                origin: "created",
                status: "Active",
                canManage: true,
                services: [],
            });
            expect(res.body.data.id).toBeString();

            const ns = await core.readNamespace({ name: namespace });
            expect(ns.metadata?.name).toBe(namespace);
        });

        it("derives a slug namespace when none is provided", async () => {
            const suffix = Math.random().toString(36).slice(2, 8);
            const namespace = `slug-app-${suffix}`;
            createdNamespaces.push(namespace);

            const res = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: `Slug App ${suffix}` },
            });

            expect(res.status).toBe(200);
            expect(res.body.data.namespace).toBe(namespace);
            expect(res.body.data.description).toBe("");
        });

        it("rejects reserved and invalid namespaces", async () => {
            const reserved = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Reserved", namespace: "kube-system" },
            });
            expect(reserved.status).toBe(400);
            expect(reserved.body.code).toBe("BAD_REQUEST");

            const invalid = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Invalid", namespace: "Not_Valid_Name" },
            });
            expect(invalid.status).toBe(400);
        });

        it("rejects a namespace already claimed by a project", async () => {
            const namespace = randomNs("dupe");
            createdNamespaces.push(namespace);

            const first = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "First", namespace },
            });
            expect(first.status).toBe(200);

            const second = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Second", namespace },
            });
            expect(second.status).toBe(409);
            expect(second.body.code).toBe("CONFLICT");
        });
    });

    describe("GET /api/projects/ (list)", () => {
        it("lists projects with pagination, search, and canManage state", async () => {
            const user = await createTestUser();
            for (const name of ["Searchable Alpha", "Searchable Beta", "Other Gamma"]) {
                const namespace = randomNs("list");
                createdNamespaces.push(namespace);
                const res = await request("POST", "/api/projects/", {
                    cookie: user.cookie,
                    body: { name, namespace },
                });
                expect(res.status).toBe(200);
            }

            const all = await request("GET", "/api/projects/?page=1&limit=6", { cookie: user.cookie });
            expect(all.status).toBe(200);
            expect(all.body.success).toBe(true);
            expect(all.body.message).toBe("Projects retrieved successfully");
            expect(all.body.data).toHaveLength(3);
            expect(all.body.meta).toMatchObject({ page: 1, limit: 6, total: 3, totalPages: 1 });
            expect(all.body.data.every((p: any) => p.canManage === true)).toBe(true);

            const searched = await request("GET", "/api/projects/?search=searchable", { cookie: user.cookie });
            expect(searched.status).toBe(200);
            expect(searched.body.data).toHaveLength(2);
            expect(searched.body.meta.total).toBe(2);

            const paged = await request("GET", "/api/projects/?page=2&limit=2", { cookie: user.cookie });
            expect(paged.status).toBe(200);
            expect(paged.body.data).toHaveLength(1);
            expect(paged.body.meta).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
        });
    });

    describe("GET /api/projects/:namespace (get)", () => {
        it("returns a project by namespace", async () => {
            const namespace = randomNs("get");
            createdNamespaces.push(namespace);
            const created = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Get Me", namespace },
            });
            const id = created.body.data.id;

            const res = await request("GET", `/api/projects/${namespace}`, { cookie: manager.cookie });
            expect(res.status).toBe(200);
            expect(res.body.message).toBe("Project retrieved successfully");
            expect(res.body.data).toMatchObject({ id, name: "Get Me", namespace, origin: "created", status: "Active" });
        });

        it("returns 404 for unknown namespaces and hides other organizations' projects", async () => {
            const missing = await request("GET", "/api/projects/does-not-exist", { cookie: manager.cookie });
            expect(missing.status).toBe(404);
            expect(missing.body.code).toBe("RESOURCE_NOT_FOUND");

            const namespace = randomNs("private");
            createdNamespaces.push(namespace);
            await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Private", namespace },
            });

            const foreign = await request("GET", `/api/projects/${namespace}`, { cookie: outsider.cookie });
            expect(foreign.status).toBe(404);
        });
    });

    describe("GET /api/projects/namespaces (available namespaces)", () => {
        it("lists unclaimed namespaces for managers, excluding reserved and claimed ones", async () => {
            const namespace = randomNs("available");
            await createNamespace(namespace);

            const claimedNamespace = randomNs("claimed");
            createdNamespaces.push(claimedNamespace);
            await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Claimed", namespace: claimedNamespace },
            });

            const res = await request("GET", "/api/projects/namespaces", { cookie: manager.cookie });
            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            const names = res.body.data.map((ns: any) => ns.name);
            expect(names).toContain(namespace);
            expect(names).not.toContain(claimedNamespace);
            expect(names).not.toContain("default");
            expect(names).not.toContain("kube-system");
            // Namespaces from earlier runs may still be Terminating, so only assert real values.
            expect(res.body.data.every((ns: any) => typeof ns.status === "string" && ns.status.length > 0)).toBe(true);
            expect(res.body.data.find((ns: any) => ns.name === namespace)?.status).toBe("Active");
        });

        it("forbids non-managers", async () => {
            const res = await request("GET", "/api/projects/namespaces", { cookie: member.cookie });
            expect(res.status).toBe(403);
            expect(res.body.code).toBe("FORBIDDEN");
        });
    });

    describe("POST /api/projects/import (import)", () => {
        it("adopts an existing namespace for a manager", async () => {
            const namespace = randomNs("import");
            await createNamespace(namespace);

            const res = await request("POST", "/api/projects/import", {
                cookie: manager.cookie,
                body: { namespace, name: "Imported App", description: "Adopted" },
            });

            expect(res.status).toBe(200);
            expect(res.body.message).toBe("Project imported successfully");
            expect(res.body.data).toMatchObject({
                name: "Imported App",
                description: "Adopted",
                namespace,
                origin: "imported",
                status: "Active",
                canManage: true,
            });
        });

        it("defaults the project name to the namespace", async () => {
            const namespace = randomNs("import-default");
            await createNamespace(namespace);

            const res = await request("POST", "/api/projects/import", {
                cookie: manager.cookie,
                body: { namespace },
            });
            expect(res.status).toBe(200);
            expect(res.body.data.name).toBe(namespace);
        });

        it("returns 404 for a namespace that does not exist", async () => {
            const res = await request("POST", "/api/projects/import", {
                cookie: manager.cookie,
                body: { namespace: randomNs("ghost") },
            });
            expect(res.status).toBe(404);
            expect(res.body.code).toBe("RESOURCE_NOT_FOUND");
        });

        it("returns 409 for an already claimed namespace", async () => {
            const namespace = randomNs("import-dupe");
            createdNamespaces.push(namespace);
            await request("POST", "/api/projects/", { cookie: manager.cookie, body: { name: "Owner", namespace } });

            const res = await request("POST", "/api/projects/import", {
                cookie: manager.cookie,
                body: { namespace },
            });
            expect(res.status).toBe(409);
        });

        it("forbids non-managers", async () => {
            const namespace = randomNs("import-member");
            await createNamespace(namespace);

            const res = await request("POST", "/api/projects/import", {
                cookie: member.cookie,
                body: { namespace },
            });
            expect(res.status).toBe(403);
        });
    });

    describe("PUT /api/projects/:id (update)", () => {
        it("updates name and description", async () => {
            const namespace = randomNs("update");
            createdNamespaces.push(namespace);
            const created = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Before", description: "Old", namespace },
            });
            const id = created.body.data.id;

            const res = await request("PUT", `/api/projects/${id}`, {
                cookie: manager.cookie,
                body: { name: "After", description: "New" },
            });
            expect(res.status).toBe(200);
            expect(res.body.message).toBe("Project updated successfully");
            expect(res.body.data).toMatchObject({ id, name: "After", description: "New", namespace });
        });

        it("forbids non-owners who are not managers", async () => {
            const namespace = randomNs("update-forbidden");
            createdNamespaces.push(namespace);
            const created = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Locked", namespace },
            });

            const res = await request("PUT", `/api/projects/${created.body.data.id}`, {
                cookie: member.cookie,
                body: { name: "Hacked" },
            });
            expect(res.status).toBe(403);
            expect(res.body.code).toBe("FORBIDDEN");
        });

        it("returns 404 for unknown ids", async () => {
            const res = await request("PUT", "/api/projects/does-not-exist", {
                cookie: manager.cookie,
                body: { name: "Nope" },
            });
            expect(res.status).toBe(404);
        });
    });

    describe("DELETE /api/projects/:id (delete)", () => {
        it("forbids non-owners who are not managers", async () => {
            const namespace = randomNs("delete-forbidden");
            createdNamespaces.push(namespace);
            const created = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Keep Me", namespace },
            });

            const res = await request("DELETE", `/api/projects/${created.body.data.id}`, { cookie: member.cookie });
            expect(res.status).toBe(403);
        });

        it("deletes the project and its namespace", async () => {
            // Namespace finalization in minikube can take several seconds.
            const namespace = randomNs("delete");
            createdNamespaces.push(namespace);
            const created = await request("POST", "/api/projects/", {
                cookie: manager.cookie,
                body: { name: "Delete Me", namespace },
            });
            const id = created.body.data.id;

            const res = await request("DELETE", `/api/projects/${id}`, { cookie: manager.cookie });
            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ success: true, message: "Project deleted successfully" });

            const get = await request("GET", `/api/projects/${namespace}`, { cookie: manager.cookie });
            expect(get.status).toBe(404);

            await waitForNamespaceGone(namespace);
            expect(await namespaceExists(namespace)).toBe(false);
        }, 30_000);

        it("returns 404 for unknown ids", async () => {
            const res = await request("DELETE", "/api/projects/does-not-exist", { cookie: manager.cookie });
            expect(res.status).toBe(404);
        });
    });
});
