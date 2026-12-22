import { BadRequest, NotFound } from "../../lib/errors";
import { cluster, core, namespace } from "../../lib/kubernetes";

const NAMESPACE_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const RESERVED = new Set(["default", "kube-system", "kube-public", "kube-node-lease", "helm-controller", "cert-manager", "traefik", namespace]);

export function slugify(value: string) {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 63)
        .replace(/-+$/g, "");
}

export function isReserved(namespace: string) {
    return RESERVED.has(namespace) || namespace.startsWith("kube-");
}

export function assertValidNamespace(namespace: string) {
    if (namespace.length > 63 || !NAMESPACE_PATTERN.test(namespace)) {
        throw new BadRequest("Namespace must be lowercase letters, numbers or '-', start and end with an alphanumeric, max 63 characters");
    }
    if (isReserved(namespace)) throw new BadRequest(`Namespace "${namespace}" is reserved`);
}

export abstract class Namespace {
    static async list() {
        const { items } = await cluster(() => core.listNamespace());
        return items.map((ns) => ({
            name: ns.metadata?.name ?? "",
            status: ns.status?.phase ?? "Unknown",
            createdAt: ns.metadata?.creationTimestamp ?? new Date(),
        }));
    }

    /** Returns null when the namespace does not exist. */
    static async find(name: string) {
        try {
            return await cluster(() => core.readNamespace({ name }));
        } catch (error) {
            if (error instanceof NotFound) return null;
            throw error;
        }
    }

    static async create(name: string) {
        await cluster(() =>
            core.createNamespace({
                body: {
                    metadata: { name },
                },
            }),
        );
    }

    static async remove(name: string) {
        await cluster(() => core.deleteNamespace({ name }));
    }
}
