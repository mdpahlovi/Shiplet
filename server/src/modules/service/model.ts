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

const name = t.String({ minLength: 1, maxLength: 100 });
const description = t.String({ maxLength: 500 });
const releaseName = t.String({ minLength: 1, maxLength: 63 });
const password = t.String({ minLength: 8, maxLength: 128 });

const dbCommon = {
    projectId: t.String({ minLength: 1 }),
    name,
    description: t.Optional(description),
    releaseName: t.Optional(releaseName),
    replica: t.Integer({ minimum: 0, maximum: 5, default: 1 }),
};
const sqlFields = {
    database: t.String({ minLength: 1, maxLength: 63, pattern: "^[A-Za-z_][A-Za-z0-9_]*$" }),
    username: t.String({ minLength: 1, maxLength: 63, pattern: "^[A-Za-z_][A-Za-z0-9_]*$" }),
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
    createApplicationBody: t.Object({
        projectId: t.String({ minLength: 1 }),
    }),
    createDatabaseBody: t.Union([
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
