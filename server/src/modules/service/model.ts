import { t, type UnwrapSchema } from "elysia";

const kind = t.Union([t.Literal("application"), t.Literal("database"), t.Literal("template")]);
const origin = t.Union([t.Literal("created"), t.Literal("imported")]);

const name = t.String({ minLength: 1, maxLength: 100 });
const description = t.String({ maxLength: 500 });

const service = t.Object({
    id: t.String(),
    name: t.String(),
    description: t.String(),
    kind,
    origin,
    namespace: t.String(),
    releaseName: t.String(),
    projectId: t.String(),
    userId: t.String(),
    canManage: t.Boolean(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
});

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

const services = t.Object({
    name: t.String(),
    type: t.String(),
    clusterIp: t.Nullable(t.String()),
    externalIp: t.Nullable(t.String()),
    ports: t.Array(
        t.Object({
            name: t.Nullable(t.String()),
            port: t.Number(),
            targetPort: t.Nullable(t.Union([t.Number(), t.String()])),
            nodePort: t.Nullable(t.Number()),
            protocol: t.String(),
        }),
    ),
    createdAt: t.Nullable(t.Date()),
});

export const ServiceModel = {
    kind,
    origin,
    name,
    description,
    service,
    params: t.Object({ id: t.String() }),
    releaseParams: t.Object({
        namespace: t.String(),
        release: t.String(),
    }),
    podParams: t.Object({
        id: t.String(),
        podName: t.String({ minLength: 1 }),
    }),
    listQuery: t.Object({
        projectId: t.Optional(t.String({ minLength: 1 })),
        kind: t.Optional(kind),
        search: t.Optional(t.String()),
        page: t.Numeric({ minimum: 1, default: 1 }),
        limit: t.Numeric({ minimum: 1, maximum: 60, default: 6 }),
    }),
    logsQuery: t.Object({
        podName: t.String({ minLength: 1 }),
        container: t.String({ minLength: 1 }),
        tail: t.Optional(t.Numeric({ minimum: 1, maximum: 10000, default: 100 })),
        sinceSeconds: t.Optional(t.Numeric({ minimum: 1 })),
    }),
    updateBody: t.Object({
        name: t.Optional(name),
        description: t.Optional(description),
    }),
    serviceResponse: t.Object({ success: t.Boolean(), message: t.String(), data: service }),
    resourceResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({ status: t.String(), pods: t.Array(pods), services: t.Array(services) }),
    }),
    listResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Array(service),
        meta: t.Object({ page: t.Number(), limit: t.Number(), total: t.Number(), totalPages: t.Number() }),
    }),
    deleteResponse: t.Object({ success: t.Boolean(), message: t.String() }),
} as const;

export type ServiceModel = {
    [k in keyof typeof ServiceModel]: UnwrapSchema<(typeof ServiceModel)[k]>;
};
