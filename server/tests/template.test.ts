import { beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../src/database";
import { project, service } from "../src/database/schema";
import { extractChartFiles, parseOciReference, pickLatestVersion, readChartValues } from "../src/modules/template/chart";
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
});

function tarEntry(name: string, content: string, type = "0"): Uint8Array {
    const data = new TextEncoder().encode(content);
    const header = new Uint8Array(512);
    const write = (value: string, offset: number) => header.set(new TextEncoder().encode(value), offset);
    write(name, 0);
    write("0000644\0", 100);
    write(data.length.toString(8).padStart(11, "0") + "\0", 124);
    write(type, 156);
    write("ustar\0", 257);
    const body = new Uint8Array(Math.ceil(data.length / 512) * 512);
    body.set(data);
    const out = new Uint8Array(512 + body.length);
    out.set(header);
    out.set(body, 512);
    return out;
}

function tarball(...entries: Uint8Array[]): Uint8Array {
    const total = entries.reduce((sum, entry) => sum + entry.length, 0) + 1024;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const entry of entries) {
        out.set(entry, offset);
        offset += entry.length;
    }
    return out;
}

describe("template chart helpers", () => {
    it("extracts only the top-level Chart.yaml and values.yaml", async () => {
        const tar = tarball(
            tarEntry("app/charts/redis/values.yaml", "redis: true\n"),
            tarEntry("app/Chart.yaml", "apiVersion: v2\nname: app\nversion: 1.2.3\n"),
            tarEntry("app/templates/deployment.yaml", "kind: Deployment\n"),
            tarEntry("app/values.yaml", "replicaCount: 1\n"),
        );

        expect(extractChartFiles(tar)).toEqual({
            chartYaml: "apiVersion: v2\nname: app\nversion: 1.2.3\n",
            valuesYaml: "replicaCount: 1\n",
        });

        const result = await readChartValues(Bun.gzipSync(tar as Uint8Array<ArrayBuffer>));
        expect(result).toEqual({ name: "app", version: "1.2.3", values: "replicaCount: 1\n" });
    });

    it("honours PAX long path headers", () => {
        const record = "24 path=app/values.yaml\n";
        const tar = tarball(tarEntry("PaxHeader/x", record, "x"), tarEntry("ignored-name", "a: 1\n"));
        expect(extractChartFiles(tar).valuesYaml).toBe("a: 1\n");
    });

    it("rejects archives that are not charts", async () => {
        await expect(readChartValues(new TextEncoder().encode("not gzip"))).rejects.toThrow("not a valid gzip");
        const noChart = Bun.gzipSync(tarball(tarEntry("app/values.yaml", "a: 1\n")) as Uint8Array<ArrayBuffer>);
        await expect(readChartValues(noChart)).rejects.toThrow("Chart.yaml");
    });

    it("parses OCI references", () => {
        expect(parseOciReference(new URL("oci://ghcr.io/org/charts/app"))).toEqual({
            registry: "ghcr.io",
            repository: "org/charts/app",
            tag: null,
            digest: null,
        });
        expect(parseOciReference(new URL("oci://localhost:5000/charts/app:1.0.0"))).toMatchObject({
            registry: "localhost:5000",
            repository: "charts/app",
            tag: "1.0.0",
        });
        expect(parseOciReference(new URL("oci://docker.io/bitnamicharts/nginx")).registry).toBe("registry-1.docker.io");
    });

    it("picks the latest stable version", () => {
        expect(pickLatestVersion(["1.2.0", "1.10.0", "2.0.0-rc.1", "1.9.9"])).toBe("1.10.0");
        expect(pickLatestVersion(["v1.0.0", "v1.1.0"])).toBe("v1.1.0");
        expect(pickLatestVersion(["2.0.0-rc.1", "2.0.0-rc.2"])).toBe("2.0.0-rc.2");
        expect(pickLatestVersion(["latest"])).toBe("latest");
    });
});
