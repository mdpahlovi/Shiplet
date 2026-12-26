import { beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../src/database";
import { chartSource, project, service } from "../src/database/schema";
import { createTestUser, request, type TestUser } from "./helpers";

async function seedProject(owner: TestUser, name = "Test Project") {
    const id = nanoid();
    const namespace = `svc-test-${nanoid(6).toLowerCase()}`;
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

async function seedChartSource(owner: TestUser, name = "Bitnami") {
    const id = nanoid();
    await db.insert(chartSource).values({
        id,
        name,
        type: "helm",
        url: "https://charts.bitnami.com/bitnami",
        organizationId: owner.organizationId,
        userId: owner.id,
    });
    return id;
}

describe("service API", () => {
    let manager: TestUser;
    let member: TestUser;
    let otherMember: TestUser;
    let outsider: TestUser;
    let projectId: string;
    let projectNamespace: string;
    let secondProjectId: string;
    let foreignProjectId: string;
    let foreignProjectNamespace: string;

    beforeAll(async () => {
        manager = await createTestUser();
        member = await createTestUser({ organizationId: manager.organizationId, role: "member" });
        otherMember = await createTestUser({ organizationId: manager.organizationId, role: "member" });
        outsider = await createTestUser();

        const primary = await seedProject(manager, "Primary Project");
        projectId = primary.id;
        projectNamespace = primary.namespace;
        secondProjectId = (await seedProject(manager, "Secondary Project")).id;
        const foreign = await seedProject(outsider, "Foreign Project");
        foreignProjectId = foreign.id;
        foreignProjectNamespace = foreign.namespace;
    });

    describe("authentication & validation", () => {
        it("rejects unauthenticated requests on every endpoint", async () => {
            const cases: Array<[string, string, unknown?]> = [
                ["GET", `/api/services/?projectId=${projectId}`],
                ["POST", "/api/services/", { projectId, name: "Unauth" }],
                ["GET", "/api/projects/anything/services/anything"],
                ["PUT", "/api/services/anything", {}],
                ["DELETE", "/api/services/anything"],
            ];

            for (const [method, path, body] of cases) {
                const res = await request(method, path, { body });
                expect(res.status).toBe(401);
                expect(res.body.code).toBe("UNAUTHORIZED");
            }
        });

        it("validates required parameters and request bodies", async () => {
            const listMissingProject = await request("GET", "/api/services/", { cookie: manager.cookie });
            expect(listMissingProject.status).toBe(422);
            expect(listMissingProject.body.code).toBe("VALIDATION_ERROR");

            const createInvalid = await request("POST", "/api/services/", { cookie: manager.cookie, body: {} });
            expect(createInvalid.status).toBe(422);
            expect(createInvalid.body.code).toBe("VALIDATION_ERROR");
        });
    });

    describe("POST /api/services/ (create)", () => {
        it("creates a service in the database and derives releaseName when omitted", async () => {
            const res = await request("POST", "/api/services/", {
                cookie: member.cookie,
                body: { projectId, name: "Web API" },
            });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.message).toBe("Service created successfully");
            expect(res.body.data).toMatchObject({
                name: "Web API",
                description: "",
                kind: "application",
                origin: "created",
                releaseName: "web-api",
                chartSourceId: null,
                projectId,
                userId: member.id,
                canManage: true,
            });
            expect(res.body.data.id).toBeString();

            const [row] = await db.select().from(service).where(eq(service.id, res.body.data.id));
            expect(row).toBeDefined();
            expect(row.releaseName).toBe("web-api");
        });

        it("accepts explicit releaseName, kind, description, and organization chartSourceId", async () => {
            const chartId = await seedChartSource(manager);
            const res = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: {
                    projectId,
                    name: "Main Database",
                    description: "Primary Postgres instance",
                    kind: "database",
                    releaseName: "main-pg-1",
                    chartSourceId: chartId,
                },
            });

            expect(res.status).toBe(200);
            expect(res.body.data).toMatchObject({
                name: "Main Database",
                description: "Primary Postgres instance",
                kind: "database",
                origin: "created",
                releaseName: "main-pg-1",
                chartSourceId: chartId,
                projectId,
            });
        });

        it("rejects invalid release names", async () => {
            const invalidSlug = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId, name: "!!!" },
            });
            expect(invalidSlug.status).toBe(400);
            expect(invalidSlug.body.code).toBe("BAD_REQUEST");

            const invalidRelease = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId, name: "Valid", releaseName: "Not_Valid" },
            });
            expect(invalidRelease.status).toBe(400);
        });

        it("rejects duplicate releaseName within the same project but allows it in another project", async () => {
            const first = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId, name: "Worker", releaseName: "worker-svc" },
            });
            expect(first.status).toBe(200);

            const duplicate = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId, name: "Worker 2", releaseName: "worker-svc" },
            });
            expect(duplicate.status).toBe(409);
            expect(duplicate.body.code).toBe("CONFLICT");

            const otherProject = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId: secondProjectId, name: "Worker", releaseName: "worker-svc" },
            });
            expect(otherProject.status).toBe(200);
        });

        it("returns 404 for unknown or foreign projects and chart sources", async () => {
            const missingProject = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId: "does-not-exist", name: "Orphan" },
            });
            expect(missingProject.status).toBe(404);

            const foreignProject = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId: foreignProjectId, name: "Forbidden" },
            });
            expect(foreignProject.status).toBe(404);

            const foreignChartId = await seedChartSource(outsider, "Foreign Chart");
            const foreignChart = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId, name: "Bad Chart", releaseName: "bad-chart", chartSourceId: foreignChartId },
            });
            expect(foreignChart.status).toBe(404);
        });
    });

    describe("GET /api/services/ (list)", () => {
        it("lists services for a given projectId with kind, search, pagination, and per-actor canManage", async () => {
            const isolatedProject = (await seedProject(manager, "List Project")).id;

            const createdByMember = await request("POST", "/api/services/", {
                cookie: member.cookie,
                body: { projectId: isolatedProject, name: "Searchable API", kind: "application", releaseName: "member-svc" },
            });
            const createdByManager = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId: isolatedProject, name: "Searchable DB", kind: "database", releaseName: "manager-svc" },
            });
            const third = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId: isolatedProject, name: "Other Template", kind: "template", releaseName: "other-tmpl" },
            });
            expect(createdByMember.status).toBe(200);
            expect(createdByManager.status).toBe(200);
            expect(third.status).toBe(200);

            const managerList = await request("GET", `/api/services/?projectId=${isolatedProject}`, { cookie: manager.cookie });
            expect(managerList.status).toBe(200);
            expect(managerList.body.success).toBe(true);
            expect(managerList.body.message).toBe("Services retrieved successfully");
            expect(managerList.body.data).toHaveLength(3);
            expect(managerList.body.meta).toMatchObject({ page: 1, limit: 6, total: 3, totalPages: 1 });
            expect(managerList.body.data.every((s: any) => s.canManage === true)).toBe(true);

            const memberList = await request("GET", `/api/services/?projectId=${isolatedProject}`, { cookie: member.cookie });
            expect(memberList.status).toBe(200);
            const memberSvc = memberList.body.data.find((s: any) => s.releaseName === "member-svc");
            const managerSvc = memberList.body.data.find((s: any) => s.releaseName === "manager-svc");
            expect(memberSvc.canManage).toBe(true);
            expect(managerSvc.canManage).toBe(false);

            const byKind = await request("GET", `/api/services/?projectId=${isolatedProject}&kind=database`, {
                cookie: manager.cookie,
            });
            expect(byKind.status).toBe(200);
            expect(byKind.body.data).toHaveLength(1);
            expect(byKind.body.data[0].releaseName).toBe("manager-svc");

            const searched = await request("GET", `/api/services/?projectId=${isolatedProject}&search=searchable`, {
                cookie: manager.cookie,
            });
            expect(searched.status).toBe(200);
            expect(searched.body.data).toHaveLength(2);
            expect(searched.body.meta.total).toBe(2);

            const paged = await request("GET", `/api/services/?projectId=${isolatedProject}&page=2&limit=2`, {
                cookie: manager.cookie,
            });
            expect(paged.status).toBe(200);
            expect(paged.body.data).toHaveLength(1);
            expect(paged.body.meta).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
        });

        it("returns 404 for unknown or foreign projectId", async () => {
            const missing = await request("GET", "/api/services/?projectId=does-not-exist", { cookie: manager.cookie });
            expect(missing.status).toBe(404);

            const foreign = await request("GET", `/api/services/?projectId=${foreignProjectId}`, { cookie: manager.cookie });
            expect(foreign.status).toBe(404);
        });
    });

    describe("GET /api/projects/:namespace/services/:release (get)", () => {
        it("retrieves a service by namespace and release", async () => {
            const created = await request("POST", "/api/services/", {
                cookie: member.cookie,
                body: { projectId, name: "Get Service", releaseName: "get-service" },
            });
            const id = created.body.data.id;

            const ownerView = await request("GET", `/api/projects/${projectNamespace}/services/get-service`, { cookie: member.cookie });
            expect(ownerView.status).toBe(200);
            expect(ownerView.body.message).toBe("Service retrieved successfully");
            expect(ownerView.body.data).toMatchObject({ id, name: "Get Service", releaseName: "get-service", canManage: true });

            const peerView = await request("GET", `/api/projects/${projectNamespace}/services/get-service`, {
                cookie: otherMember.cookie,
            });
            expect(peerView.status).toBe(200);
            expect(peerView.body.data.canManage).toBe(false);
        });

        it("returns 404 for unknown releases and hides other organizations' services", async () => {
            const missing = await request("GET", `/api/projects/${projectNamespace}/services/does-not-exist`, {
                cookie: manager.cookie,
            });
            expect(missing.status).toBe(404);
            expect(missing.body.code).toBe("RESOURCE_NOT_FOUND");

            await request("POST", "/api/services/", {
                cookie: outsider.cookie,
                body: { projectId: foreignProjectId, name: "Secret", releaseName: "secret" },
            });
            const hidden = await request("GET", `/api/projects/${foreignProjectNamespace}/services/secret`, { cookie: manager.cookie });
            expect(hidden.status).toBe(404);
        });
    });

    describe("PUT /api/services/:id (update)", () => {
        it("updates name and description in the database", async () => {
            const created = await request("POST", "/api/services/", {
                cookie: member.cookie,
                body: { projectId, name: "Before", description: "Old", releaseName: "update-svc" },
            });
            const id = created.body.data.id;

            const updated = await request("PUT", `/api/services/${id}`, {
                cookie: member.cookie,
                body: { name: "After", description: "New" },
            });
            expect(updated.status).toBe(200);
            expect(updated.body.message).toBe("Service updated successfully");
            expect(updated.body.data).toMatchObject({
                id,
                name: "After",
                description: "New",
                releaseName: "update-svc",
            });
        });

        it("forbids non-owners who are not managers", async () => {
            const created = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId, name: "Locked", releaseName: "locked-update" },
            });

            const res = await request("PUT", `/api/services/${created.body.data.id}`, {
                cookie: member.cookie,
                body: { name: "Hijacked" },
            });
            expect(res.status).toBe(403);
            expect(res.body.code).toBe("FORBIDDEN");
        });

        it("returns 404 for unknown service ids", async () => {
            const missingService = await request("PUT", "/api/services/does-not-exist", {
                cookie: manager.cookie,
                body: { name: "Nope" },
            });
            expect(missingService.status).toBe(404);
        });
    });

    describe("DELETE /api/services/:id (delete)", () => {
        it("forbids non-owners who are not managers", async () => {
            const created = await request("POST", "/api/services/", {
                cookie: manager.cookie,
                body: { projectId, name: "Keep", releaseName: "keep-delete" },
            });

            const res = await request("DELETE", `/api/services/${created.body.data.id}`, { cookie: member.cookie });
            expect(res.status).toBe(403);
            expect(res.body.code).toBe("FORBIDDEN");
        });

        it("deletes the service from the database", async () => {
            const created = await request("POST", "/api/services/", {
                cookie: member.cookie,
                body: { projectId, name: "Delete Me", releaseName: "delete-me" },
            });
            const id = created.body.data.id;

            const res = await request("DELETE", `/api/services/${id}`, { cookie: member.cookie });
            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ success: true, message: "Service deleted successfully" });

            const [row] = await db.select().from(service).where(eq(service.id, id));
            expect(row).toBeUndefined();

            const get = await request("GET", `/api/projects/${projectNamespace}/services/delete-me`, { cookie: manager.cookie });
            expect(get.status).toBe(404);
        });

        it("returns 404 for unknown or foreign service ids", async () => {
            const missing = await request("DELETE", "/api/services/does-not-exist", { cookie: manager.cookie });
            expect(missing.status).toBe(404);
        });
    });
});
