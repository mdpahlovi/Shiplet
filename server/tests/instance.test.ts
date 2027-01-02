import { ApiException } from "@kubernetes/client-node";
import { afterEach, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { nanoid } from "nanoid";
import { db } from "../src/database";
import { project, service } from "../src/database/schema";
import { NotFound } from "../src/lib/errors";
import { core } from "../src/lib/kubernetes";
import { Workload } from "../src/modules/application/workload";
import { Instance } from "../src/modules/service/instance";
import { createTestUser, request, type TestUser } from "./helpers";

async function seedProject(owner: TestUser, name = "Instance Project") {
    const id = nanoid();
    const namespace = `inst-test-${nanoid(6).toLowerCase()}`;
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

async function seedService(owner: TestUser, projectId: string, releaseName: string, kind: "application" | "database" = "application") {
    const id = nanoid();
    await db.insert(service).values({
        id,
        name: releaseName,
        description: "",
        kind,
        origin: "created",
        releaseName,
        projectId,
        userId: owner.id,
    });
    return id;
}

describe("Instance.restart", () => {
    const spies: Array<{ mockRestore(): void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it("deletes a pod belonging to the release", async () => {
        const readSpy = spyOn(core, "readNamespacedPod").mockResolvedValue({
            metadata: {
                name: "web-abc",
                labels: { "app.kubernetes.io/instance": "web" },
            },
        } as any);
        const deleteSpy = spyOn(core, "deleteNamespacedPod").mockResolvedValue({} as any);
        spies.push(readSpy, deleteSpy);

        await Instance.restart("proj-ns", "web", "web-abc");

        expect(readSpy).toHaveBeenCalledWith({ namespace: "proj-ns", name: "web-abc" });
        expect(deleteSpy).toHaveBeenCalledWith({ namespace: "proj-ns", name: "web-abc" });
    });

    it("rejects pods belonging to a different release without deleting them", async () => {
        const readSpy = spyOn(core, "readNamespacedPod").mockResolvedValue({
            metadata: {
                name: "other-abc",
                labels: { "app.kubernetes.io/instance": "other-service" },
            },
        } as any);
        const deleteSpy = spyOn(core, "deleteNamespacedPod").mockResolvedValue({} as any);
        spies.push(readSpy, deleteSpy);

        await expect(Instance.restart("proj-ns", "web", "other-abc")).rejects.toThrow(NotFound);
        expect(deleteSpy).not.toHaveBeenCalled();
    });

    it("rejects batch job pods without deleting them", async () => {
        const readSpy = spyOn(core, "readNamespacedPod").mockResolvedValue({
            metadata: {
                name: "web-build-1",
                labels: {
                    "app.kubernetes.io/instance": "web",
                    "batch.kubernetes.io/job-name": "web-build",
                },
            },
        } as any);
        const deleteSpy = spyOn(core, "deleteNamespacedPod").mockResolvedValue({} as any);
        spies.push(readSpy, deleteSpy);

        await expect(Instance.restart("proj-ns", "web", "web-build-1")).rejects.toThrow(NotFound);
        expect(deleteSpy).not.toHaveBeenCalled();
    });

    it("maps Kubernetes 404 errors to NotFound", async () => {
        const readSpy = spyOn(core, "readNamespacedPod").mockRejectedValue(
            new ApiException(404, "Not Found", JSON.stringify({ message: 'pods "missing" not found' }), {}),
        );
        const deleteSpy = spyOn(core, "deleteNamespacedPod").mockResolvedValue({} as any);
        spies.push(readSpy, deleteSpy);

        await expect(Instance.restart("proj-ns", "web", "missing")).rejects.toThrow(NotFound);
        expect(deleteSpy).not.toHaveBeenCalled();
    });
});

describe("Instance.services", () => {
    const spies: Array<{ mockRestore(): void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it("lists release services with kubectl-matching columns and structured ports", async () => {
        const createdAt = new Date("2027-01-02T09:00:00.000Z");
        const listSpy = spyOn(core, "listNamespacedService").mockResolvedValue({
            items: [
                {
                    metadata: {
                        name: "demo-web",
                        creationTimestamp: createdAt,
                    },
                    spec: {
                        type: "ClusterIP",
                        clusterIP: "10.43.12.34",
                        clusterIPs: ["10.43.12.34"],
                        ports: [{ name: "http", port: 80, targetPort: "http", protocol: "TCP" }],
                    },
                },
                {
                    metadata: {
                        name: "demo-headless",
                        creationTimestamp: createdAt,
                    },
                    spec: {
                        clusterIP: "None",
                        ports: [{ port: 6379, targetPort: 6379 }],
                    },
                },
                {
                    metadata: {
                        name: "demo-lb-pending",
                        creationTimestamp: createdAt,
                    },
                    spec: {
                        type: "LoadBalancer",
                        clusterIP: "10.43.12.99",
                        ports: [{ name: "https", port: 443, targetPort: 8443, nodePort: 31443, protocol: "TCP" }],
                    },
                },
                {
                    metadata: {
                        name: "demo-lb-ready",
                    },
                    spec: {
                        type: "LoadBalancer",
                        clusterIP: "10.43.12.100",
                        externalIPs: ["203.0.113.20"],
                        ports: [],
                    },
                    status: {
                        loadBalancer: {
                            ingress: [{ ip: "203.0.113.10" }, { hostname: "lb.example.com" }],
                        },
                    },
                },
                {
                    metadata: {
                        name: "demo-ext",
                    },
                    spec: {
                        type: "ExternalName",
                        clusterIP: "",
                        externalName: "api.example.com",
                    },
                },
            ],
        } as any);
        spies.push(listSpy);

        const result = await Instance.services("template-test", "demo");

        expect(listSpy).toHaveBeenCalledWith({
            namespace: "template-test",
            labelSelector: "app.kubernetes.io/instance=demo",
        });
        expect(result).toEqual([
            {
                name: "demo-web",
                type: "ClusterIP",
                clusterIp: "10.43.12.34",
                externalIp: null,
                ports: [{ name: "http", port: 80, targetPort: "http", nodePort: null, protocol: "TCP" }],
                createdAt,
            },
            {
                name: "demo-headless",
                type: "ClusterIP",
                clusterIp: "None",
                externalIp: null,
                ports: [{ name: null, port: 6379, targetPort: 6379, nodePort: null, protocol: "TCP" }],
                createdAt,
            },
            {
                name: "demo-lb-pending",
                type: "LoadBalancer",
                clusterIp: "10.43.12.99",
                externalIp: "<pending>",
                ports: [{ name: "https", port: 443, targetPort: 8443, nodePort: 31443, protocol: "TCP" }],
                createdAt,
            },
            {
                name: "demo-lb-ready",
                type: "LoadBalancer",
                clusterIp: "10.43.12.100",
                externalIp: "203.0.113.10,lb.example.com,203.0.113.20",
                ports: [],
                createdAt: null,
            },
            {
                name: "demo-ext",
                type: "ExternalName",
                clusterIp: null,
                externalIp: "api.example.com",
                ports: [],
                createdAt: null,
            },
        ]);
    });
});

describe("POST /api/services/:id/pods/:podName/restart", () => {
    let manager: TestUser;
    let member: TestUser;
    let otherMember: TestUser;
    let outsider: TestUser;
    let namespace: string;
    let memberServiceId: string;
    let foreignServiceId: string;
    const spies: Array<{ mockRestore(): void }> = [];

    beforeAll(async () => {
        manager = await createTestUser();
        member = await createTestUser({ organizationId: manager.organizationId, role: "member" });
        otherMember = await createTestUser({ organizationId: manager.organizationId, role: "member" });
        outsider = await createTestUser();

        const primaryProject = await seedProject(manager, "Restart Primary");
        namespace = primaryProject.namespace;
        memberServiceId = await seedService(member, primaryProject.id, "restart-app");

        const foreignProject = await seedProject(outsider, "Restart Foreign");
        foreignServiceId = await seedService(outsider, foreignProject.id, "foreign-app");
    });

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it("rejects unauthenticated requests", async () => {
        const res = await request("POST", `/api/services/${memberServiceId}/pods/restart-app-1/restart`);
        expect(res.status).toBe(401);
        expect(res.body.code).toBe("UNAUTHORIZED");
    });

    it("returns 404 for unknown or foreign-org services", async () => {
        const missing = await request("POST", "/api/services/does-not-exist/pods/pod-1/restart", { cookie: manager.cookie });
        expect(missing.status).toBe(404);
        expect(missing.body.code).toBe("RESOURCE_NOT_FOUND");

        const foreign = await request("POST", `/api/services/${foreignServiceId}/pods/foreign-app-1/restart`, {
            cookie: manager.cookie,
        });
        expect(foreign.status).toBe(404);
        expect(foreign.body.code).toBe("RESOURCE_NOT_FOUND");
    });

    it("forbids non-owner members from restarting pods", async () => {
        const deleteSpy = spyOn(core, "deleteNamespacedPod").mockResolvedValue({} as any);
        spies.push(deleteSpy);

        const res = await request("POST", `/api/services/${memberServiceId}/pods/restart-app-1/restart`, {
            cookie: otherMember.cookie,
        });
        expect(res.status).toBe(403);
        expect(res.body.code).toBe("FORBIDDEN");
        expect(deleteSpy).not.toHaveBeenCalled();
    });

    it("returns 404 when the target pod does not belong to the service", async () => {
        const readSpy = spyOn(core, "readNamespacedPod").mockResolvedValue({
            metadata: {
                name: "other-app-1",
                labels: { "app.kubernetes.io/instance": "other-app" },
            },
        } as any);
        const deleteSpy = spyOn(core, "deleteNamespacedPod").mockResolvedValue({} as any);
        spies.push(readSpy, deleteSpy);

        const res = await request("POST", `/api/services/${memberServiceId}/pods/other-app-1/restart`, {
            cookie: member.cookie,
        });
        expect(res.status).toBe(404);
        expect(res.body.code).toBe("RESOURCE_NOT_FOUND");
        expect(deleteSpy).not.toHaveBeenCalled();
    });

    it("restarts the pod for the service owner and organization managers", async () => {
        const readSpy = spyOn(core, "readNamespacedPod").mockResolvedValue({
            metadata: {
                name: "restart-app-1",
                labels: { "app.kubernetes.io/instance": "restart-app" },
            },
        } as any);
        const deleteSpy = spyOn(core, "deleteNamespacedPod").mockResolvedValue({} as any);
        spies.push(readSpy, deleteSpy);

        const ownerRes = await request("POST", `/api/services/${memberServiceId}/pods/restart-app-1/restart`, {
            cookie: member.cookie,
        });
        expect(ownerRes.status).toBe(200);
        expect(ownerRes.body).toEqual({
            success: true,
            message: 'Pod "restart-app-1" is restarting',
        });
        expect(deleteSpy).toHaveBeenCalledWith({ namespace, name: "restart-app-1" });

        const managerRes = await request("POST", `/api/services/${memberServiceId}/pods/restart-app-1/restart`, {
            cookie: manager.cookie,
        });
        expect(managerRes.status).toBe(200);
        expect(managerRes.body.success).toBe(true);
    });
});

describe("GET /api/services/:id/resource", () => {
    let manager: TestUser;
    let namespace: string;
    let serviceId: string;
    const spies: Array<{ mockRestore(): void }> = [];

    beforeAll(async () => {
        manager = await createTestUser();
        const proj = await seedProject(manager, "Resource Project");
        namespace = proj.namespace;
        serviceId = await seedService(manager, proj.id, "resource-app");
    });

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it("returns status, pods, and services for the release", async () => {
        const createdAt = new Date("2027-01-02T09:00:00.000Z");
        spies.push(
            spyOn(Workload, "find").mockResolvedValue(undefined),
            spyOn(core, "listNamespacedPod").mockResolvedValue({ items: [] } as any),
            spyOn(core, "listNamespacedService").mockResolvedValue({
                items: [
                    {
                        metadata: { name: "resource-app", creationTimestamp: createdAt },
                        spec: {
                            type: "ClusterIP",
                            clusterIP: "10.43.1.2",
                            ports: [{ name: "http", port: 80, targetPort: 3000, protocol: "TCP" }],
                        },
                    },
                ],
            } as any),
        );

        const res = await request("GET", `/api/services/${serviceId}/resource`, { cookie: manager.cookie });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            success: true,
            message: "Service resources retrieved successfully",
            data: {
                status: "Missing",
                pods: [],
                services: [
                    {
                        name: "resource-app",
                        type: "ClusterIP",
                        clusterIp: "10.43.1.2",
                        externalIp: null,
                        ports: [{ name: "http", port: 80, targetPort: 3000, nodePort: null, protocol: "TCP" }],
                        createdAt: createdAt.toISOString(),
                    },
                ],
            },
        });
        expect(core.listNamespacedService).toHaveBeenCalledWith({
            namespace,
            labelSelector: "app.kubernetes.io/instance=resource-app",
        });
    });
});
