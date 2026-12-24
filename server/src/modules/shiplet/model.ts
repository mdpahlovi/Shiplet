import { t, type UnwrapSchema } from "elysia";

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

export const ShipletModel = {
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
} as const;

export type ShipletModel = {
    [k in keyof typeof ShipletModel]: UnwrapSchema<(typeof ShipletModel)[k]>;
};
