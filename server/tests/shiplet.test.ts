import { ApiException } from "@kubernetes/client-node";
import { afterEach, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { apps, core, custom, namespace, networking, release } from "../src/lib/kubernetes";
import { resolveClusterIssuer } from "../src/modules/shiplet/domain";
import { extractNodeRole } from "../src/modules/shiplet/service";
import { createTestUser, request, type TestUser } from "./helpers";

describe("shiplet nodes", () => {
    let user: TestUser;
    const spies: Array<{ mockRestore(): void }> = [];

    beforeAll(async () => {
        user = await createTestUser();
    });

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it("extracts node roles from Kubernetes node labels", () => {
        expect(extractNodeRole({ "node-role.kubernetes.io/control-plane": "" })).toBe("Control Plane");
        expect(
            extractNodeRole({
                "node-role.kubernetes.io/control-plane": "true",
                "node-role.kubernetes.io/etcd": "true",
                "node-role.kubernetes.io/master": "true",
            }),
        ).toBe("Control Plane");
        expect(extractNodeRole({ "node-role.kubernetes.io/master": "" })).toBe("Control Plane");
        expect(extractNodeRole({ "node-role.kubernetes.io/worker": "true" })).toBe("Worker");
        expect(extractNodeRole({ "kubernetes.io/role": "worker" })).toBe("Worker");
        expect(extractNodeRole({ "kubernetes.io/hostname": "node-1" })).toBe("Worker");
        expect(extractNodeRole(undefined)).toBe("Worker");
        expect(extractNodeRole({ "node-role.kubernetes.io/gpu": "true" })).toBe("gpu");
        expect(extractNodeRole({ "node-role.kubernetes.io/control-plane": "false" })).toBe("Control Plane");
    });

    it("requires authentication", async () => {
        const res = await request("GET", "/api/shiplet/nodes");
        expect(res.status).toBe(401);
        expect(res.body.code).toBe("UNAUTHORIZED");
    });

    it("lists cluster nodes with name, role, bootId, and machineId", async () => {
        const listSpy = spyOn(core, "listNode").mockResolvedValue({
            items: [
                {
                    metadata: {
                        name: "cp-1",
                        labels: {
                            "node-role.kubernetes.io/control-plane": "true",
                            "node-role.kubernetes.io/master": "true",
                        },
                    },
                    status: {
                        nodeInfo: {
                            bootID: "6f1c2e3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a",
                            machineID: "0123456789abcdef0123456789abcdef",
                        },
                    },
                },
                {
                    metadata: {
                        name: "worker-1",
                        labels: {
                            "kubernetes.io/hostname": "worker-1",
                        },
                    },
                    status: {
                        nodeInfo: {
                            bootID: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
                            machineID: "fedcba9876543210fedcba9876543210",
                        },
                    },
                },
                {
                    metadata: {
                        name: "gpu-1",
                        labels: {
                            "node-role.kubernetes.io/gpu": "",
                        },
                    },
                    status: {
                        nodeInfo: {
                            bootID: "",
                            machineID: "",
                        },
                    },
                },
            ],
        } as any);
        spies.push(listSpy);

        const res = await request("GET", "/api/shiplet/nodes", { cookie: user.cookie });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            success: true,
            message: "Cluster nodes retrieved successfully",
            data: [
                {
                    name: "cp-1",
                    role: "Control Plane",
                    bootId: "6f1c2e3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a",
                    machineId: "0123456789abcdef0123456789abcdef",
                },
                {
                    name: "worker-1",
                    role: "Worker",
                    bootId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
                    machineId: "fedcba9876543210fedcba9876543210",
                },
                {
                    name: "gpu-1",
                    role: "gpu",
                    bootId: null,
                    machineId: null,
                },
            ],
        });
    });

    it("maps Kubernetes forbidden errors to 403", async () => {
        const listSpy = spyOn(core, "listNode").mockRejectedValue(
            new ApiException(403, "Forbidden", JSON.stringify({ message: "nodes is forbidden" }), {}),
        );
        spies.push(listSpy);

        const res = await request("GET", "/api/shiplet/nodes", { cookie: user.cookie });

        expect(res.status).toBe(403);
        expect(res.body.code).toBe("FORBIDDEN");
    });
});

describe("resolveClusterIssuer", () => {
    const spies: Array<{ mockRestore(): void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it("reuses an existing ClusterIssuer when found by name", async () => {
        const getSpy = spyOn(custom, "getClusterCustomObject").mockResolvedValue({
            metadata: { name: "letsencrypt-prod" },
        } as any);
        const createSpy = spyOn(custom, "createClusterCustomObject").mockResolvedValue({} as any);
        spies.push(getSpy, createSpy);

        const resolved = await resolveClusterIssuer("ops@example.com");

        expect(resolved).toBe("letsencrypt-prod");
        expect(getSpy).toHaveBeenCalledWith({
            group: "cert-manager.io",
            version: "v1",
            plural: "clusterissuers",
            name: "letsencrypt-prod",
        });
        expect(createSpy).not.toHaveBeenCalled();
    });

    it("creates a Let's Encrypt ClusterIssuer with the provided email when none exists", async () => {
        const getSpy = spyOn(custom, "getClusterCustomObject").mockRejectedValue(
            new ApiException(404, "Not Found", JSON.stringify({ message: "clusterissuers.cert-manager.io \"letsencrypt-prod\" not found" }), {}),
        );
        const createSpy = spyOn(custom, "createClusterCustomObject").mockResolvedValue({} as any);
        spies.push(getSpy, createSpy);

        const resolved = await resolveClusterIssuer("ops@example.com");

        expect(resolved).toBe("letsencrypt-prod");
        expect(createSpy).toHaveBeenCalledWith({
            group: "cert-manager.io",
            version: "v1",
            plural: "clusterissuers",
            body: {
                apiVersion: "cert-manager.io/v1",
                kind: "ClusterIssuer",
                metadata: { name: "letsencrypt-prod" },
                spec: {
                    acme: {
                        email: "ops@example.com",
                        server: "https://acme-v02.api.letsencrypt.org/directory",
                        privateKeySecretRef: { name: "letsencrypt-prod-key" },
                        solvers: [{ http01: { ingress: { ingressClassName: "traefik" } } }],
                    },
                },
            },
        });
    });

    it("ignores 409 Conflict when another request creates the ClusterIssuer concurrently", async () => {
        const getSpy = spyOn(custom, "getClusterCustomObject").mockRejectedValue(
            new ApiException(404, "Not Found", JSON.stringify({ message: "not found" }), {}),
        );
        const createSpy = spyOn(custom, "createClusterCustomObject").mockRejectedValue(
            new ApiException(409, "Conflict", JSON.stringify({ message: "already exists" }), {}),
        );
        spies.push(getSpy, createSpy);

        const resolved = await resolveClusterIssuer("ops@example.com", "custom-issuer");

        expect(resolved).toBe("custom-issuer");
        const call = createSpy.mock.calls[0]?.[0] as any;
        expect(call.body.spec.acme.email).toBe("ops@example.com");
        expect(call.body.spec.acme.privateKeySecretRef.name).toBe("custom-issuer-key");
    });
});

describe("shiplet domain", () => {
    let owner: TestUser;
    let adminUser: TestUser;
    let memberUser: TestUser;
    const spies: Array<{ mockRestore(): void }> = [];

    beforeAll(async () => {
        owner = await createTestUser();
        adminUser = await createTestUser({ organizationId: owner.organizationId, role: "admin" });
        memberUser = await createTestUser({ organizationId: owner.organizationId, role: "member" });
    });

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it("requires authentication", async () => {
        const getRes = await request("GET", "/api/shiplet/domain");
        const putRes = await request("PUT", "/api/shiplet/domain", { body: { host: "shiplet.example.com", https: true } });
        const delRes = await request("DELETE", "/api/shiplet/domain");

        expect(getRes.status).toBe(401);
        expect(putRes.status).toBe(401);
        expect(delRes.status).toBe(401);
    });

    it("returns null when Shiplet domain is unconfigured", async () => {
        const listSpy = spyOn(networking, "listNamespacedIngress").mockResolvedValue({ items: [] } as any);
        spies.push(listSpy);

        const res = await request("GET", "/api/shiplet/domain", { cookie: owner.cookie });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            success: true,
            message: "Shiplet domain retrieved successfully",
            data: null,
        });
    });

    it("returns configured domain for authenticated members", async () => {
        const createdAt = new Date("2026-12-28T00:00:00.000Z");
        const listSpy = spyOn(networking, "listNamespacedIngress").mockResolvedValue({
            items: [
                {
                    metadata: { name: "shiplet", creationTimestamp: createdAt },
                    spec: {
                        tls: [{ hosts: ["panel.example.com"], secretName: "shiplet-tls" }],
                        rules: [{ host: "panel.example.com" }],
                    },
                },
            ],
        } as any);
        spies.push(listSpy);

        const res = await request("GET", "/api/shiplet/domain", { cookie: memberUser.cookie });

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({
            host: "panel.example.com",
            https: true,
            createdAt: createdAt.toISOString(),
        });
    });

    it("forbids regular members from updating or deleting Shiplet's domain", async () => {
        const putRes = await request("PUT", "/api/shiplet/domain", {
            cookie: memberUser.cookie,
            body: { host: "panel.example.com", https: true },
        });
        const delRes = await request("DELETE", "/api/shiplet/domain", { cookie: memberUser.cookie });

        expect(putRes.status).toBe(403);
        expect(putRes.body.code).toBe("FORBIDDEN");
        expect(delRes.status).toBe(403);
        expect(delRes.body.code).toBe("FORBIDDEN");
    });

    it("rejects invalid hostnames", async () => {
        const res = await request("PUT", "/api/shiplet/domain", {
            cookie: owner.cookie,
            body: { host: "https://invalid host", https: true },
        });

        expect(res.status).toBe(422);
        expect(res.body.code).toBe("VALIDATION_ERROR");
    });

    it("creates a Shiplet Ingress and registers the organization owner's email when auto-creating the ClusterIssuer", async () => {
        const createdAt = new Date("2026-12-29T00:00:00.000Z");
        const getIssuerSpy = spyOn(custom, "getClusterCustomObject").mockRejectedValue(
            new ApiException(404, "Not Found", JSON.stringify({ message: "not found" }), {}),
        );
        const createIssuerSpy = spyOn(custom, "createClusterCustomObject").mockResolvedValue({} as any);
        const listIngressSpy = spyOn(networking, "listNamespacedIngress").mockResolvedValue({ items: [] } as any);
        const listSvcSpy = spyOn(core, "listNamespacedService").mockResolvedValue({
            items: [{ metadata: { name: "my-shiplet" }, spec: { ports: [{ name: "http", port: 3000 }] } }],
        } as any);
        const listDeploySpy = spyOn(apps, "listNamespacedDeployment").mockResolvedValue({
            items: [{ metadata: { name: "my-shiplet", uid: "deploy-uid-123" } }],
        } as any);
        const createIngressSpy = spyOn(networking, "createNamespacedIngress").mockImplementation(async ({ body }: any) => ({
            ...body,
            metadata: { ...body.metadata, creationTimestamp: createdAt },
        }));
        spies.push(getIssuerSpy, createIssuerSpy, listIngressSpy, listSvcSpy, listDeploySpy, createIngressSpy);

        const res = await request("PUT", "/api/shiplet/domain", {
            cookie: adminUser.cookie,
            body: { host: "panel.example.com", https: true },
        });

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({
            host: "panel.example.com",
            https: true,
            createdAt: createdAt.toISOString(),
        });

        const createdIssuerArg = createIssuerSpy.mock.calls[0]?.[0] as any;
        expect(createdIssuerArg.body.spec.acme.email).toBe(owner.email);

        const createdArg = createIngressSpy.mock.calls[0]?.[0] as any;
        expect(createdArg.namespace).toBe(namespace);
        expect(createdArg.body).toEqual({
            apiVersion: "networking.k8s.io/v1",
            kind: "Ingress",
            metadata: {
                name: "my-shiplet",
                namespace,
                labels: {
                    "app.kubernetes.io/instance": release,
                    "app.kubernetes.io/component": "app",
                },
                ownerReferences: [
                    {
                        apiVersion: "apps/v1",
                        kind: "Deployment",
                        name: "my-shiplet",
                        uid: "deploy-uid-123",
                        controller: true,
                        blockOwnerDeletion: true,
                    },
                ],
                annotations: {
                    "cert-manager.io/cluster-issuer": "letsencrypt-prod",
                },
            },
            spec: {
                ingressClassName: "traefik",
                tls: [{ hosts: ["panel.example.com"], secretName: "my-shiplet-tls" }],
                rules: [
                    {
                        host: "panel.example.com",
                        http: {
                            paths: [
                                {
                                    path: "/",
                                    pathType: "Prefix",
                                    backend: {
                                        service: {
                                            name: "my-shiplet",
                                            port: { name: "http" },
                                        },
                                    },
                                },
                            ],
                        },
                    },
                ],
            },
        });
    });

    it("replaces an existing Shiplet Ingress and skips ClusterIssuer when HTTPS is disabled", async () => {
        const createdAt = new Date("2026-12-28T00:00:00.000Z");
        const getIssuerSpy = spyOn(custom, "getClusterCustomObject").mockResolvedValue({} as any);
        const listIngressSpy = spyOn(networking, "listNamespacedIngress").mockResolvedValue({
            items: [{ metadata: { name: "my-shiplet", resourceVersion: "42", creationTimestamp: createdAt } }],
        } as any);
        const listSvcSpy = spyOn(core, "listNamespacedService").mockResolvedValue({
            items: [{ metadata: { name: "my-shiplet" } }],
        } as any);
        const listDeploySpy = spyOn(apps, "listNamespacedDeployment").mockResolvedValue({ items: [] } as any);
        const replaceIngressSpy = spyOn(networking, "replaceNamespacedIngress").mockImplementation(async ({ body }: any) => ({
            ...body,
            metadata: { ...body.metadata, creationTimestamp: createdAt },
        }));
        spies.push(getIssuerSpy, listIngressSpy, listSvcSpy, listDeploySpy, replaceIngressSpy);

        const res = await request("PUT", "/api/shiplet/domain", {
            cookie: owner.cookie,
            body: { host: "shiplet.internal.dev", https: false },
        });

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({
            host: "shiplet.internal.dev",
            https: false,
            createdAt: createdAt.toISOString(),
        });
        expect(getIssuerSpy).not.toHaveBeenCalled();

        const replacedArg = replaceIngressSpy.mock.calls[0]?.[0] as any;
        expect(replacedArg.name).toBe("my-shiplet");
        expect(replacedArg.body.metadata.resourceVersion).toBe("42");
        expect(replacedArg.body.metadata.annotations).toBeUndefined();
        expect(replacedArg.body.spec.tls).toBeUndefined();
        expect(replacedArg.body.spec.rules[0].http.paths[0].backend.service).toEqual({
            name: "my-shiplet",
            port: { name: "http" },
        });
    });

    it("falls back to release name when Shiplet's Kubernetes Service is not found", async () => {
        const listIngressSpy = spyOn(networking, "listNamespacedIngress").mockResolvedValue({ items: [] } as any);
        const listSvcSpy = spyOn(core, "listNamespacedService").mockResolvedValue({ items: [] } as any);
        const listDeploySpy = spyOn(apps, "listNamespacedDeployment").mockResolvedValue({ items: [] } as any);
        const createIngressSpy = spyOn(networking, "createNamespacedIngress").mockImplementation(async ({ body }: any) => body);
        spies.push(listIngressSpy, listSvcSpy, listDeploySpy, createIngressSpy);

        const res = await request("PUT", "/api/shiplet/domain", {
            cookie: owner.cookie,
            body: { host: "panel.example.com", https: false },
        });

        expect(res.status).toBe(200);
        const createdArg = createIngressSpy.mock.calls[0]?.[0] as any;
        expect(createdArg.body.metadata.name).toBe(release);
        expect(createdArg.body.spec.rules[0].http.paths[0].backend.service).toEqual({
            name: release,
            port: { name: "http" },
        });
    });

    it("deletes the Shiplet Ingress without touching Shiplet's Service", async () => {
        const listIngressSpy = spyOn(networking, "listNamespacedIngress").mockResolvedValue({
            items: [{ metadata: { name: "shiplet" } }],
        } as any);
        const deleteIngressSpy = spyOn(networking, "deleteNamespacedIngress").mockResolvedValue({} as any);
        const deleteSvcSpy = spyOn(core, "deleteNamespacedService").mockResolvedValue({} as any);
        spies.push(listIngressSpy, deleteIngressSpy, deleteSvcSpy);

        const res = await request("DELETE", "/api/shiplet/domain", { cookie: owner.cookie });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            success: true,
            message: "Shiplet domain removed successfully",
        });
        expect(deleteIngressSpy).toHaveBeenCalledWith({ namespace, name: "shiplet" });
        expect(deleteSvcSpy).not.toHaveBeenCalled();
    });

    it("returns 404 when deleting a domain that is not configured", async () => {
        const listIngressSpy = spyOn(networking, "listNamespacedIngress").mockResolvedValue({ items: [] } as any);
        spies.push(listIngressSpy);

        const res = await request("DELETE", "/api/shiplet/domain", { cookie: owner.cookie });

        expect(res.status).toBe(404);
        expect(res.body.code).toBe("RESOURCE_NOT_FOUND");
    });
});
