import { afterAll, beforeAll, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../src/database";
import { project, service, template } from "../src/database/schema";
import { buildChartSpec, Chart } from "../src/modules/template/chart";
import { parseChartUrl } from "../src/modules/template/source";
import { extractChartFiles, pickLatestVersion, readChartValues } from "../src/modules/template/values";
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
    let deploySpy: ReturnType<typeof spyOn<typeof Chart, "deploy">>;
    let removeSpy: ReturnType<typeof spyOn<typeof Chart, "remove">>;

    beforeAll(async () => {
        deploySpy = spyOn(Chart, "deploy").mockResolvedValue(undefined);
        removeSpy = spyOn(Chart, "remove").mockResolvedValue(undefined);

        manager = await createTestUser();
        member = await createTestUser({ organizationId: manager.organizationId, role: "member" });
        outsider = await createTestUser();

        const primary = await seedProject(manager, "Primary Project");
        projectId = primary.id;
        projectNamespace = primary.namespace;
        secondProjectId = (await seedProject(manager, "Secondary Project")).id;
        foreignProjectId = (await seedProject(outsider, "Foreign Project")).id;
    });

    beforeEach(() => {
        deploySpy.mockClear();
        removeSpy.mockClear();
    });

    afterAll(() => {
        deploySpy.mockRestore();
        removeSpy.mockRestore();
    });

    describe("POST /api/templates/", () => {
        it("rejects unauthenticated requests", async () => {
            const res = await request("POST", "/api/templates/", {
                body: { projectId, name: "Unauth", chart: "oci://ghcr.io/org/charts/app", values: "" },
            });
            expect(res.status).toBe(401);
            expect(res.body.code).toBe("UNAUTHORIZED");
        });

        it("validates required request body fields", async () => {
            const res = await request("POST", "/api/templates/", { cookie: manager.cookie, body: {} });
            expect(res.status).toBe(422);
            expect(res.body.code).toBe("VALIDATION_ERROR");

            const missingValues = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId, name: "Missing Values", chart: "oci://ghcr.io/org/charts/app" },
            });
            expect(missingValues.status).toBe(422);
            expect(missingValues.body.code).toBe("VALIDATION_ERROR");
        });

        it("creates a template service with an oci:// chart URL", async () => {
            const res = await request("POST", "/api/templates/", {
                cookie: member.cookie,
                body: {
                    projectId,
                    name: "My Template",
                    chart: "oci://ghcr.io/org/charts/app",
                    values: "",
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
                projectId,
                userId: member.id,
                canManage: true,
            });
            expect(res.body.data.id).toBeString();

            const [row] = await db.select().from(service).where(eq(service.id, res.body.data.id));
            expect(row).toBeDefined();
            expect(row.kind).toBe("template");
            expect(row.releaseName).toBe("my-template");

            const [tmpl] = await db.select().from(template).where(eq(template.serviceId, res.body.data.id));
            expect(tmpl).toBeDefined();
            expect(tmpl.chart).toBe("oci://ghcr.io/org/charts/app");
            expect(tmpl.values).toBe("");
            expect(deploySpy).toHaveBeenCalledWith({
                namespace: projectNamespace,
                release: "my-template",
                source: parseChartUrl("oci://ghcr.io/org/charts/app"),
                values: "",
            });
        });

        it("accepts an https:// chart URL, optional values YAML, and optional description", async () => {
            const res = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: {
                    projectId,
                    name: "HTTPS Chart",
                    chart: "https://charts.example.com/my-chart-1.0.0.tgz",
                    values: "replicaCount: 2\nservice:\n  port: 8080\n",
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

            const [tmpl] = await db.select().from(template).where(eq(template.serviceId, res.body.data.id));
            expect(tmpl).toBeDefined();
            expect(tmpl.chart).toBe("https://charts.example.com/my-chart-1.0.0.tgz");
            expect(tmpl.values).toBe("replicaCount: 2\nservice:\n  port: 8080\n");
        });

        it("rejects invalid service names and chart URLs", async () => {
            const invalidName = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId, name: "!!!", chart: "oci://ghcr.io/org/charts/app", values: "" },
            });
            expect(invalidName.status).toBe(400);
            expect(invalidName.body.code).toBe("BAD_REQUEST");

            const reservedName = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId, name: "Create", chart: "oci://ghcr.io/org/charts/app", values: "" },
            });
            expect(reservedName.status).toBe(400);
            expect(reservedName.body.code).toBe("BAD_REQUEST");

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
                    body: { projectId, name: "Invalid Chart", chart, values: "" },
                });
                expect(res.status).toBe(400);
                expect(res.body.code).toBe("BAD_REQUEST");
            }

            for (const values of ["invalid: [unclosed", "- list\n- not-a-map", "just-a-string"]) {
                const res = await request("POST", "/api/templates/", {
                    cookie: manager.cookie,
                    body: { projectId, name: "Invalid Values", chart: "oci://ghcr.io/org/charts/app", values },
                });
                expect(res.status).toBe(400);
                expect(res.body.code).toBe("BAD_REQUEST");
            }
        });

        it("rejects duplicate release names within the same project but allows them across projects", async () => {
            const first = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId, name: "Redis Cache", chart: "oci://ghcr.io/org/charts/redis", values: "" },
            });
            expect(first.status).toBe(200);

            const duplicate = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId, name: "Redis Cache", chart: "oci://ghcr.io/org/charts/redis", values: "" },
            });
            expect(duplicate.status).toBe(409);
            expect(duplicate.body.code).toBe("CONFLICT");

            const otherProject = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId: secondProjectId, name: "Redis Cache", chart: "oci://ghcr.io/org/charts/redis", values: "" },
            });
            expect(otherProject.status).toBe(200);
        });

        it("returns 404 for unknown or foreign projects", async () => {
            const missing = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId: "does-not-exist", name: "Orphan", chart: "oci://ghcr.io/org/charts/app", values: "" },
            });
            expect(missing.status).toBe(404);
            expect(missing.body.code).toBe("RESOURCE_NOT_FOUND");

            const foreign = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: { projectId: foreignProjectId, name: "Forbidden", chart: "oci://ghcr.io/org/charts/app", values: "" },
            });
            expect(foreign.status).toBe(404);
            expect(foreign.body.code).toBe("RESOURCE_NOT_FOUND");
        });
    });

    describe("POST /api/templates/values", () => {
        it("rejects unauthenticated requests", async () => {
            const res = await request("POST", "/api/templates/values", { body: { chart: "oci://ghcr.io/org/charts/app" } });
            expect(res.status).toBe(401);
            expect(res.body.code).toBe("UNAUTHORIZED");
        });

        it("validates the request body and chart URL", async () => {
            const missing = await request("POST", "/api/templates/values", { cookie: manager.cookie, body: {} });
            expect(missing.status).toBe(422);

            for (const chart of ["http://charts.example.com/app-1.0.0.tgz", "ftp://charts.example.com/app.tgz", "oci://"]) {
                const res = await request("POST", "/api/templates/values", { cookie: manager.cookie, body: { chart } });
                expect(res.status).toBe(400);
                expect(res.body.code).toBe("BAD_REQUEST");
            }
        });
    });

    describe("GET /api/templates/:id and PUT /api/templates/:id", () => {
        let managerTemplateId: string;
        let memberTemplateId: string;
        let appServiceId: string;

        beforeAll(async () => {
            const mRes = await request("POST", "/api/templates/", {
                cookie: manager.cookie,
                body: {
                    projectId,
                    name: "Manager Template",
                    chart: "oci://ghcr.io/org/charts/manager",
                    values: "replicaCount: 1\n",
                },
            });
            managerTemplateId = mRes.body.data.id;

            const uRes = await request("POST", "/api/templates/", {
                cookie: member.cookie,
                body: {
                    projectId,
                    name: "Member Template",
                    chart: "oci://ghcr.io/org/charts/member",
                    values: "",
                },
            });
            memberTemplateId = uRes.body.data.id;

            appServiceId = nanoid();
            await db.insert(service).values({
                id: appServiceId,
                name: "Not A Template",
                description: "",
                kind: "application",
                releaseName: "not-a-template",
                projectId,
                userId: manager.id,
            });
        });

        it("retrieves template configuration for org members", async () => {
            const res = await request("GET", `/api/templates/${managerTemplateId}`, { cookie: member.cookie });
            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data).toMatchObject({
                serviceId: managerTemplateId,
                chart: "oci://ghcr.io/org/charts/manager",
                values: "replicaCount: 1\n",
            });
        });

        it("rejects unauthenticated, non-template, unknown, and foreign GET requests", async () => {
            const unauth = await request("GET", `/api/templates/${managerTemplateId}`);
            expect(unauth.status).toBe(401);

            const wrongKind = await request("GET", `/api/templates/${appServiceId}`, { cookie: manager.cookie });
            expect(wrongKind.status).toBe(400);
            expect(wrongKind.body.code).toBe("BAD_REQUEST");

            const missing = await request("GET", "/api/templates/does-not-exist", { cookie: manager.cookie });
            expect(missing.status).toBe(404);

            const foreign = await request("GET", `/api/templates/${managerTemplateId}`, { cookie: outsider.cookie });
            expect(foreign.status).toBe(404);
        });

        it("updates values with proper authorization and validation", async () => {
            const forbidden = await request("PUT", `/api/templates/${managerTemplateId}`, {
                cookie: member.cookie,
                body: { values: "replicaCount: 3\n" },
            });
            expect(forbidden.status).toBe(403);
            expect(forbidden.body.code).toBe("FORBIDDEN");

            const missingValues = await request("PUT", `/api/templates/${memberTemplateId}`, {
                cookie: member.cookie,
                body: {},
            });
            expect(missingValues.status).toBe(422);

            const invalidYaml = await request("PUT", `/api/templates/${memberTemplateId}`, {
                cookie: member.cookie,
                body: { values: "- not-a-mapping" },
            });
            expect(invalidYaml.status).toBe(400);

            const ownerUpdate = await request("PUT", `/api/templates/${memberTemplateId}`, {
                cookie: member.cookie,
                body: { values: "replicaCount: 4\n" },
            });
            expect(ownerUpdate.status).toBe(200);
            expect(ownerUpdate.body.data).toMatchObject({
                serviceId: memberTemplateId,
                chart: "oci://ghcr.io/org/charts/member",
                values: "replicaCount: 4\n",
            });

            const managerUpdate = await request("PUT", `/api/templates/${memberTemplateId}`, {
                cookie: manager.cookie,
                body: { values: "" },
            });
            expect(managerUpdate.status).toBe(200);
            expect(managerUpdate.body.data).toMatchObject({
                serviceId: memberTemplateId,
                chart: "oci://ghcr.io/org/charts/member",
                values: "",
            });
        });

        it("deploys templates with proper authorization and latest stored values", async () => {
            const unauth = await request("POST", `/api/templates/${managerTemplateId}/deploy`);
            expect(unauth.status).toBe(401);

            const forbidden = await request("POST", `/api/templates/${managerTemplateId}/deploy`, { cookie: member.cookie });
            expect(forbidden.status).toBe(403);
            expect(forbidden.body.code).toBe("FORBIDDEN");

            const wrongKind = await request("POST", `/api/templates/${appServiceId}/deploy`, { cookie: manager.cookie });
            expect(wrongKind.status).toBe(400);
            expect(wrongKind.body.code).toBe("BAD_REQUEST");

            const missing = await request("POST", "/api/templates/does-not-exist/deploy", { cookie: manager.cookie });
            expect(missing.status).toBe(404);

            const foreign = await request("POST", `/api/templates/${managerTemplateId}/deploy`, { cookie: outsider.cookie });
            expect(foreign.status).toBe(404);

            const ownerDeploy = await request("POST", `/api/templates/${memberTemplateId}/deploy`, { cookie: member.cookie });
            expect(ownerDeploy.status).toBe(200);
            expect(ownerDeploy.body).toEqual({ success: true, message: "Template deployment started" });
            expect(deploySpy).toHaveBeenCalledWith({
                namespace: projectNamespace,
                release: "member-template",
                source: parseChartUrl("oci://ghcr.io/org/charts/member"),
                values: "",
            });

            deploySpy.mockClear();

            const managerDeploy = await request("POST", `/api/templates/${managerTemplateId}/deploy`, { cookie: manager.cookie });
            expect(managerDeploy.status).toBe(200);
            expect(deploySpy).toHaveBeenCalledWith({
                namespace: projectNamespace,
                release: "manager-template",
                source: parseChartUrl("oci://ghcr.io/org/charts/manager"),
                values: "replicaCount: 1\n",
            });
        });
    });
});

describe("template chart helpers", () => {
    const sampleDigest = `sha256:${"a".repeat(64)}`;

    it("extracts only the top-level Chart.yaml and values.yaml", async () => {
        const archive = new Bun.Archive({
            "app/charts/redis/Chart.yaml": "apiVersion: v2\nname: redis\nversion: 9.9.9\n",
            "app/charts/redis/values.yaml": "redis: true\n",
            "app/Chart.yaml": "apiVersion: v2\nname: app\nversion: 1.2.3\n",
            "app/templates/deployment.yaml": "kind: Deployment\n",
            "app/values.yaml": "replicaCount: 1\n",
        });
        const tar = await archive.bytes();

        expect(await extractChartFiles(tar)).toEqual({
            chartYaml: "apiVersion: v2\nname: app\nversion: 1.2.3\n",
            valuesYaml: "replicaCount: 1\n",
        });

        const result = await readChartValues(Bun.gzipSync(tar as Uint8Array<ArrayBuffer>));
        expect(result).toEqual({ name: "app", version: "1.2.3", values: "replicaCount: 1\n" });
    });

    it("rejects archives that are not charts", async () => {
        await expect(readChartValues(new TextEncoder().encode("not gzip"))).rejects.toThrow("not a valid gzip");
        await expect(readChartValues(Bun.gzipSync(new TextEncoder().encode("not a tar")))).rejects.toThrow("not a valid tar");

        const noChartTar = await new Bun.Archive({ "app/values.yaml": "a: 1\n" }).bytes();
        const noChart = Bun.gzipSync(noChartTar as Uint8Array<ArrayBuffer>);
        await expect(readChartValues(noChart)).rejects.toThrow("Chart.yaml");
    });

    it("parses OCI, archive, and classic repository chart URLs", () => {
        expect(parseChartUrl("oci://ghcr.io/org/charts/app")).toEqual({
            kind: "oci",
            url: "oci://ghcr.io/org/charts/app",
            host: "ghcr.io",
            registry: "ghcr.io",
            repository: "org/charts/app",
            tag: null,
            digest: null,
        });
        expect(parseChartUrl("oci://localhost:5000/charts/app:1.0.0+20260101")).toMatchObject({
            kind: "oci",
            host: "localhost:5000",
            registry: "localhost:5000",
            repository: "charts/app",
            tag: "1.0.0_20260101",
            digest: null,
        });
        expect(parseChartUrl("oci://docker.io/bitnamicharts/nginx")).toMatchObject({
            kind: "oci",
            host: "docker.io",
            registry: "registry-1.docker.io",
            repository: "bitnamicharts/nginx",
        });
        expect(parseChartUrl(`oci://ghcr.io/org/charts/app@${sampleDigest}`)).toMatchObject({
            kind: "oci",
            repository: "org/charts/app",
            tag: null,
            digest: sampleDigest,
        });
        expect(parseChartUrl("https://charts.example.com/my-chart-1.0.0.tgz?sig=abc")).toMatchObject({
            kind: "archive",
            url: "https://charts.example.com/my-chart-1.0.0.tgz?sig=abc",
        });
        expect(parseChartUrl("https://charts.bitnami.com/bitnami/nginx")).toMatchObject({
            kind: "repo",
            chart: "nginx",
            version: null,
        });
        expect(parseChartUrl("https://charts.bitnami.com/bitnami/nginx@15.0.0")).toMatchObject({
            kind: "repo",
            chart: "nginx",
            version: "15.0.0",
        });

        expect(() => parseChartUrl("oci://ghcr.io/")).toThrow("OCI chart URL must include a valid repository");
        expect(() => parseChartUrl("oci://ghcr.io/org/app@sha256:short")).toThrow("OCI chart URL has an invalid digest");
        expect(() => parseChartUrl("oci://ghcr.io/org/app:-bad")).toThrow("OCI chart URL has an invalid tag");
        expect(() => parseChartUrl("https://user:pass@charts.example.com/app")).toThrow("must not contain credentials");
        expect(() => parseChartUrl("https://charts.example.com/app?foo=bar")).toThrow('must not contain "?" or "#"');
        expect(() => parseChartUrl("https://charts.example.com/")).toThrow("Chart URL must include a chart name");
        expect(() => parseChartUrl("https://charts.example.com/@1.0.0")).toThrow("Chart URL must include a chart name");
    });

    it("picks the latest stable version", () => {
        expect(pickLatestVersion(["1.2.0", "1.10.0", "2.0.0-rc.1", "1.9.9"])).toBe("1.10.0");
        expect(pickLatestVersion(["v1.0.0", "v1.1.0"])).toBe("v1.1.0");
        expect(pickLatestVersion(["2.0.0-rc.1", "2.0.0-rc.2"])).toBe("2.0.0-rc.2");
        expect(pickLatestVersion(["latest"])).toBe("latest");
    });

    it("builds HelmChart specs across OCI, archive, and repository sources", () => {
        expect(buildChartSpec(parseChartUrl("oci://docker.io/bitnamicharts/nginx:18.0.0"), "")).toEqual({
            chart: "oci://docker.io/bitnamicharts/nginx",
            version: "18.0.0",
            timeout: "10m",
            backOffLimit: 3,
            failurePolicy: "retry",
            valuesContent: "",
        });
        expect(buildChartSpec(parseChartUrl(`oci://ghcr.io/org/charts/app@${sampleDigest}`), "")).toEqual({
            chart: `oci://ghcr.io/org/charts/app@${sampleDigest}`,
            timeout: "10m",
            backOffLimit: 3,
            failurePolicy: "retry",
            valuesContent: "",
        });
        expect(buildChartSpec(parseChartUrl("https://charts.example.com/my-chart-1.0.0.tgz"), "")).toEqual({
            chart: "https://charts.example.com/my-chart-1.0.0.tgz",
            timeout: "10m",
            backOffLimit: 3,
            failurePolicy: "retry",
            valuesContent: "",
        });
        expect(buildChartSpec(parseChartUrl("https://charts.example.com/app@2.1.0"), "replicaCount: 2\n")).toEqual({
            repo: "https://charts.example.com/",
            chart: "app",
            version: "2.1.0",
            timeout: "10m",
            backOffLimit: 3,
            failurePolicy: "retry",
            valuesContent: "replicaCount: 2\n",
        });
    });
});
