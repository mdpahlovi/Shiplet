import { t, type UnwrapSchema } from "elysia";

const registryType = t.Union([t.Literal("dockerhub"), t.Literal("ghcr"), t.Literal("gitlab"), t.Literal("custom")]);

const registry = t.Object({
    id: t.String(),
    name: t.String(),
    type: registryType,
    url: t.String(),
    username: t.String(),
    imagePrefix: t.Nullable(t.String()),
    shared: t.Boolean(),
    userId: t.String(),
    canManage: t.Boolean(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
});

const credentials = {
    type: registryType,
    url: t.String({ minLength: 1, maxLength: 255 }),
    username: t.String({ minLength: 1, maxLength: 255 }),
    password: t.String({ minLength: 1 }),
};

export const RegistryModel = {
    registryType,
    registry,
    params: t.Object({ id: t.String() }),
    createBody: t.Object({
        name: t.String({ minLength: 1, maxLength: 100 }),
        ...credentials,
        imagePrefix: t.Optional(t.Nullable(t.String({ maxLength: 255 }))),
        shared: t.Optional(t.Boolean()),
    }),
    updateBody: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
        type: t.Optional(registryType),
        url: t.Optional(credentials.url),
        username: t.Optional(credentials.username),
        // Omit or send an empty string to keep the stored password
        password: t.Optional(t.String()),
        imagePrefix: t.Optional(t.Nullable(t.String({ maxLength: 255 }))),
        shared: t.Optional(t.Boolean()),
    }),
    testBody: t.Object(credentials),
    registryResponse: t.Object({ success: t.Boolean(), message: t.String(), data: registry }),
    listResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(registry) }),
    testResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Object({ ok: t.Boolean(), message: t.String() }) }),
    deleteResponse: t.Object({ success: t.Boolean(), message: t.String() }),
} as const;

export type RegistryModel = {
    [k in keyof typeof RegistryModel]: UnwrapSchema<(typeof RegistryModel)[k]>;
};
