import type { V1Node } from "@kubernetes/client-node";
import { type Actor } from "../../lib/access";
import { cluster, core, namespace, release } from "../../lib/kubernetes";
import { Instance } from "../service/instance";

const NODE_ROLE_LABEL_PREFIX = "node-role.kubernetes.io/";

export function extractNodeRole(labels?: Record<string, string>): string {
    const roles = new Set<string>();

    for (const [key, value] of Object.entries(labels ?? {})) {
        if (key.startsWith(NODE_ROLE_LABEL_PREFIX)) {
            const role = key.slice(NODE_ROLE_LABEL_PREFIX.length).trim();
            if (role) {
                roles.add(role);
            }
        } else if (key === "kubernetes.io/role") {
            const legacyRole = value.trim();
            if (legacyRole) {
                roles.add(legacyRole);
            }
        }
    }

    if (roles.has("control-plane") || roles.has("master")) {
        return "Control Plane";
    }

    if (roles.size === 0 || (roles.size === 1 && roles.has("worker"))) {
        return "Worker";
    }

    return Array.from(roles).sort().join(", ");
}

function summarizeNode(node: V1Node) {
    return {
        name: node.metadata?.name ?? "",
        role: extractNodeRole(node.metadata?.labels),
        bootId: node.status?.nodeInfo?.bootID || null,
        machineId: node.status?.nodeInfo?.machineID || null,
    };
}

export abstract class Shiplet {
    static async getResource(_actor: Actor) {
        const pods = await Instance.list(namespace, release);

        return {
            success: true,
            message: "Shiplet resources retrieved successfully",
            data: { pods },
        };
    }

    static async getNodes(_actor: Actor) {
        const { items } = await cluster(() => core.listNode());

        return {
            success: true,
            message: "Cluster nodes retrieved successfully",
            data: items.map(summarizeNode),
        };
    }
}
