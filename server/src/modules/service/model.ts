import { t, type UnwrapSchema } from "elysia";

const kind = t.Union([t.Literal("application"), t.Literal("database"), t.Literal("template")]);
const origin = t.Union([t.Literal("created"), t.Literal("imported")]);

const service = t.Object({
    id: t.String(),
    name: t.String(),
    description: t.String(),
    kind,
    origin,
    releaseName: t.String(),
    chartSourceId: t.Nullable(t.String()),
    projectId: t.String(),
    userId: t.String(),
    canManage: t.Boolean(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
});

const connection = t.Object({
    engine: t.UnionEnum(["postgresql", "mysql", "mongodb", "redis"]),
    host: t.String(),
    readHost: t.Nullable(t.String()),
    port: t.Number(),
    replicaSet: t.Nullable(t.String()),
    database: t.Nullable(t.String()),
    username: t.Nullable(t.String()),
    password: t.String(),
    rootPassword: t.Nullable(t.String()),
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

const name = t.String({ minLength: 1, maxLength: 100 });
const description = t.String({ maxLength: 500 });
const identifier = t.String({ minLength: 1, maxLength: 63, pattern: "^[A-Za-z_][A-Za-z0-9_]*$" });
const password = t.String({ minLength: 8, maxLength: 128 });

const dbCommon = {
    projectId: t.String({ minLength: 1 }),
    name,
    description: t.Optional(description),
    replica: t.Integer({ minimum: 0, maximum: 5, default: 1 }),
};
const sqlFields = {
    database: identifier,
    username: identifier,
    password,
    rootPassword: password,
};

export const ServiceModel = {
    kind,
    origin,
    service,
    params: t.Object({ id: t.String() }),
    listQuery: t.Object({
        projectId: t.String({ minLength: 1 }),
        kind: t.Optional(kind),
        search: t.Optional(t.String()),
        page: t.Numeric({ minimum: 1, default: 1 }),
        limit: t.Numeric({ minimum: 1, maximum: 60, default: 6 }),
    }),
    logsQuery: t.Object({
        pod: t.String({ minLength: 1 }),
        container: t.Optional(t.String({ minLength: 1 })),
        tail: t.Optional(t.Numeric({ minimum: 1, maximum: 10000, default: 100 })),
        sinceSeconds: t.Optional(t.Numeric({ minimum: 1 })),
    }),
    applicationBody: t.Object({
        projectId: t.String({ minLength: 1 }),
    }),
    databaseBody: t.Union([
        t.Object({ ...dbCommon, engine: t.Literal("postgresql"), ...sqlFields }),
        t.Object({ ...dbCommon, engine: t.Literal("mysql"), ...sqlFields }),
        t.Object({ ...dbCommon, engine: t.Literal("mongodb"), ...sqlFields }),
        t.Object({ ...dbCommon, engine: t.Literal("redis"), password }),
    ]),
    updateBody: t.Object({
        name: t.Optional(name),
        description: t.Optional(description),
    }),
    serviceResponse: t.Object({ success: t.Boolean(), message: t.String(), data: service }),
    connectionResponse: t.Object({ success: t.Boolean(), message: t.String(), data: connection }),
    resourceResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({
            pods: t.Array(pods),
        }),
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
