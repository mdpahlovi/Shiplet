import { t, type UnwrapSchema } from "elysia";

const serverAuthType = t.Union([t.Literal("ssh_key"), t.Literal("password")]);

const server = t.Object({
    id: t.String(),
    name: t.String(),
    description: t.Nullable(t.String()),
    host: t.String(),
    port: t.Number(),
    username: t.String(),
    authType: serverAuthType,
    sshKeyId: t.Nullable(t.String()),
    hasPassword: t.Boolean(),
    shared: t.Boolean(),
    userId: t.String(),
    canManage: t.Boolean(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
});

const host = t.Union(
    [
        t.String({ format: "hostname", minLength: 1, maxLength: 255 }),
        t.String({ format: "ipv4" }),
        t.String({ format: "ipv6" }),
    ],
    { error: "Invalid hostname, IPv4, or IPv6 address" },
);

const connectionFields = {
    host,
    port: t.Optional(t.Integer({ minimum: 1, maximum: 65535 })),
    username: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
    authType: t.Optional(serverAuthType),
    sshKeyId: t.Optional(t.Nullable(t.String({ minLength: 1 }))),
    password: t.Optional(t.Nullable(t.String())),
};

const testResult = t.Object({
    ok: t.Boolean(),
    message: t.String(),
    hostname: t.Nullable(t.String()),
    os: t.Nullable(t.String()),
    latencyMs: t.Number(),
});

const execResult = t.Object({
    stdout: t.String(),
    stderr: t.String(),
    exitCode: t.Nullable(t.Number()),
    signal: t.Nullable(t.String()),
});

export const ServerModel = {
    serverAuthType,
    server,
    params: t.Object({ id: t.String() }),
    listQuery: t.Object({
        search: t.Optional(t.String()),
        page: t.Numeric({ minimum: 1, default: 1 }),
        limit: t.Numeric({ minimum: 1, maximum: 60, default: 6 }),
    }),
    createBody: t.Object({
        name: t.String({ minLength: 1, maxLength: 100 }),
        description: t.Optional(t.Nullable(t.String({ maxLength: 500 }))),
        ...connectionFields,
        shared: t.Optional(t.Boolean()),
    }),
    updateBody: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
        description: t.Optional(t.Nullable(t.String({ maxLength: 500 }))),
        host: t.Optional(connectionFields.host),
        port: connectionFields.port,
        username: connectionFields.username,
        authType: connectionFields.authType,
        sshKeyId: connectionFields.sshKeyId,
        // Omit or send an empty string to keep the stored password
        password: connectionFields.password,
        shared: t.Optional(t.Boolean()),
    }),
    testBody: t.Object(connectionFields),
    execBody: t.Object({
        command: t.String({ minLength: 1 }),
        timeoutMs: t.Optional(t.Integer({ minimum: 1000, maximum: 300000 })),
    }),
    metricsQuery: t.Object({
        interval: t.Optional(t.Numeric({ minimum: 1000, maximum: 10000 })),
    }),
    serverResponse: t.Object({ success: t.Boolean(), message: t.String(), data: server }),
    listResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Array(server),
        meta: t.Object({ page: t.Number(), limit: t.Number(), total: t.Number(), totalPages: t.Number() }),
    }),
    testResponse: t.Object({ success: t.Boolean(), message: t.String(), data: testResult }),
    execResponse: t.Object({ success: t.Boolean(), message: t.String(), data: execResult }),
    deleteResponse: t.Object({ success: t.Boolean(), message: t.String() }),
} as const;

export type ServerModel = {
    [k in keyof typeof ServerModel]: UnwrapSchema<(typeof ServerModel)[k]>;
};
