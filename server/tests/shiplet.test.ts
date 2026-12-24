import { ApiException } from "@kubernetes/client-node";
import { afterEach, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { core } from "../src/lib/kubernetes";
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
