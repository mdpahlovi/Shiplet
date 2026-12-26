import { t, type UnwrapSchema } from "elysia";

const origin = t.Union([t.Literal("created"), t.Literal("imported")]);
const serviceKind = t.Union([t.Literal("application"), t.Literal("database"), t.Literal("template")]);

const project = t.Object({
    id: t.String(),
    name: t.String(),
    description: t.String(),
    namespace: t.String(),
    origin,
    status: t.String(),
    userId: t.String(),
    services: t.Array(
        t.Object({
            id: t.String(),
            name: t.String(),
            kind: serviceKind,
            releaseName: t.String(),
        }),
    ),
    canManage: t.Boolean(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
});

const availableNamespace = t.Object({
    name: t.String(),
    status: t.String(),
    createdAt: t.Date(),
});

const name = t.String({ minLength: 1, maxLength: 100 });
const description = t.String({ maxLength: 500 });
const namespace = t.String({ minLength: 1, maxLength: 63 });

export const ProjectModel = {
    origin,
    project,
    params: t.Object({ id: t.String() }),
    namespaceParams: t.Object({ namespace: t.String() }),
    listQuery: t.Object({
        search: t.Optional(t.String()),
        page: t.Numeric({ minimum: 1, default: 1 }),
        limit: t.Numeric({ minimum: 1, maximum: 60, default: 6 }),
    }),
    createBody: t.Object({
        name,
        description: t.Optional(description),
        namespace: t.Optional(namespace),
    }),
    importBody: t.Object({
        namespace,
        name: t.Optional(name),
        description: t.Optional(description),
    }),
    updateBody: t.Object({
        name: t.Optional(name),
        description: t.Optional(description),
    }),
    projectResponse: t.Object({ success: t.Boolean(), message: t.String(), data: project }),
    listResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Array(project),
        meta: t.Object({ page: t.Number(), limit: t.Number(), total: t.Number(), totalPages: t.Number() }),
    }),
    availableResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(availableNamespace) }),
    deleteResponse: t.Object({ success: t.Boolean(), message: t.String() }),
} as const;

export type ProjectModel = {
    [k in keyof typeof ProjectModel]: UnwrapSchema<(typeof ProjectModel)[k]>;
};
