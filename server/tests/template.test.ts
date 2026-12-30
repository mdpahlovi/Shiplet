import { beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../src/database";
import { project, service } from "../src/database/schema";
import { createTestUser, request, type TestUser } from "./helpers";

async function seedProject(owner: TestUser, name = "Test Project") {
    const id = nanoid();
    const namespace = `tmpl-test-${nanoid(6).toLowerCase()}`;
    await db.insert(project).values({
        id,
        name,
        description: "",
        namespace,
        origin: "created",
        organizationId: owner.organizationId,
        userId: owner.id,
    });
    return { id, namespace };
}

describe("template API", () => {
    let manager: TestUser;
    let member: TestUser;
    let outsider: TestUser;
    let projectId: string;
    let projectNamespace: string;
    let secondProjectId: string;
    let foreignProjectId: string;

    beforeAll(async () => {
        manager = await createTestUser();
        member = await createTestUser({ organizationId: manager.organizationId, role: "member" });
        outsider = await createTestUser();

        const primary = await seedProject(manager, "Primary Project");
        projectId = primary.id;
        projectNamespace = primary.namespace;
        secondProjectId = (await seedProject(manager, "Secondary Project")).id;
        foreignProjectId = (await seedProject(outsider, "Foreign Project")).id;
    });

    describe("POST /api/templates/", () => {
        it("rejects unauthenticated requests", async () => {
            const res = await request("POST", "/api/templates/", {
                body: { projectId, name: "Unauth", chart: "oci://ghcr.io/org/charts/app" },
            });
            expect(res.status).toBe(401);
            expect(res.body.code).toBe("UNAUTHORIZED");
        });

        it("validates required request body fields", async () => {
            const res = await request("POST", "/api/templates/", { cookie: manager.cookie, body: {} });
            expect(res.status).toBe(422);
            expect(res.body.code).toBe("VALIDATION_ERROR");
        });

        it("creates a template service with an oci:// chart URL", async () => {
            const res = await request("POST", "/api/templates/", {
                cookie: member.cookie,
                body: {
                    projectId,
                    name: "My Template",
                    chart: "oci://ghcr.io/org/charts/app",
                },
            });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.message).toBe("Template service created successfully");
            expect(res.body.data).toMatchObject({
                name: "My Template",
                description: "",
                kind: "template",
                origin: "created",
                namespace: projectNamespace,
                releaseName: "my-template",
                chartSourceId: null,
                projectId,
                userId: member.id,
                canManage: true,
            });
            expect(res.body.data.id).toBeString();

            const [row] = await db.select().from(service).where(eq(service.id, res.body.data.id));
            expect(row).toBeDefined();
            expect(row.kind).toBe("template");
            expect(row.releaseName).toBe("my-template");
        });

        it("accepts an https:// chart URL and optional description", async () => {
            const res = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: {
                    projectId,
                    name: "HTTPS Chart",
                    chart: "https://charts.example.com/my-chart-1.0.0.tgz",
                    description: "Helm chart over HTTPS",
                },
            });

            expect(res.status).toBe(200);
            expect(res.body.data).toMatchObject({
                name: "HTTPS Chart",
                description: "Helm chart over HTTPS",
                kind: "template",
                releaseName: "https-chart",
            });
        });

        it("rejects invalid service names and chart URLs", async () => {
            const invalidName = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId, name: "!!!", chart: "oci://ghcr.io/org/charts/app" },
            });
            expect(invalidName.status).toBe(400);
            expect(invalidName.body.code).toBe("BAD_REQUEST");

            const invalidUrls = [
                "http://charts.example.com/app-1.0.0.tgz",
                "ftp://charts.example.com/app.tgz",
                "oci://",
                "oci:///no-host",
                "not-a-url",
                "oci://ghcr.io/org/my chart",
                "   ",
            ];

            for (const chart of invalidUrls) {
                const res = await request("POST", "/api/templates/", {
                    cookie: manager.cookie,
                    body: { projectId, name: "Invalid Chart", chart },
                });
                expect(res.status).toBe(400);
                expect(res.body.code).toBe("BAD_REQUEST");
            }
        });

        it("rejects duplicate release names within the same project but allows them across projects", async () => {
            const first = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId, name: "Redis Cache", chart: "oci://ghcr.io/org/charts/redis" },
            });
            expect(first.status).toBe(200);

            const duplicate = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId, name: "Redis Cache", chart: "oci://ghcr.io/org/charts/redis" },
            });
            expect(duplicate.status).toBe(409);
            expect(duplicate.body.code).toBe("CONFLICT");

            const otherProject = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId: secondProjectId, name: "Redis Cache", chart: "oci://ghcr.io/org/charts/redis" },
            });
            expect(otherProject.status).toBe(200);
        });

        it("returns 404 for unknown or foreign projects", async () => {
            const missing = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId: "does-not-exist", name: "Orphan", chart: "oci://ghcr.io/org/charts/app" },
            });
            expect(missing.status).toBe(404);
            expect(missing.body.code).toBe("RESOURCE_NOT_FOUND");

            const foreign = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId: foreignProjectId, name: "Forbidden", chart: "oci://ghcr.io/org/charts/app" },
            });
            expect(foreign.status).toBe(404);
            expect(foreign.body.code).toBe("RESOURCE_NOT_FOUND");
        });
    });
});
