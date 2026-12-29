import { t, type UnwrapSchema } from "elysia";
import { DOMAIN_PATTERN } from "../../lib/patterns";

const pods = t.Object({
    name: t.String(),
    ready: t.Object({
        ready: t.Number(),
        total: t.Number(),
    }),
    status: t.String(),
    restarts: t.Number(),
    lastRestartAt: t.Nullable(t.Date()),
    createdAt: t.Nullable(t.Date()),
    ip: t.Nullable(t.String()),
    node: t.Nullable(t.String()),
    containers: t.Array(t.String()),
    initContainers: t.Array(t.String()),
});

const node = t.Object({
    name: t.String(),
    role: t.String(),
    bootId: t.Nullable(t.String()),
    machineId: t.Nullable(t.String()),
});

const domain = t.Object({
    host: t.String(),
    https: t.Boolean(),
    createdAt: t.Date(),
});

export const ShipletModel = {
    domain,
    updateDomainBody: t.Object({
        host: t.String({
            minLength: 1,
            maxLength: 253,
            pattern: DOMAIN_PATTERN.source,
            error: "Invalid domain, e.g. shiplet.example.com",
        }),
        https: t.Boolean({ default: true }),
    }),
    resourceResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({ pods: t.Array(pods) }),
    }),
    nodesResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Array(node),
    }),
    domainResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Nullable(domain),
    }),
    updateDomainResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: domain,
    }),
    deleteResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
    }),
} as const;

export type ShipletModel = {
    [k in keyof typeof ShipletModel]: UnwrapSchema<(typeof ShipletModel)[k]>;
};
