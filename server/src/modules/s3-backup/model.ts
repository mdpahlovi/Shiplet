import { t, type UnwrapSchema } from "elysia";

const s3BackupProvider = t.Union([t.Literal("s3"), t.Literal("r2"), t.Literal("b2"), t.Literal("minio"), t.Literal("custom")]);

const s3Backup = t.Object({
    id: t.String(),
    name: t.String(),
    description: t.Nullable(t.String()),
    provider: s3BackupProvider,
    bucket: t.String(),
    region: t.String(),
    endpoint: t.String(),
    accessKeyId: t.String(),
    shared: t.Boolean(),
    userId: t.String(),
    canManage: t.Boolean(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
});

const connectionFields = {
    provider: t.Optional(s3BackupProvider),
    bucket: t.String({ minLength: 1, maxLength: 255 }),
    region: t.Optional(t.String({ maxLength: 100 })),
    endpoint: t.Optional(t.String({ maxLength: 500 })),
    accessKeyId: t.String({ minLength: 1, maxLength: 255 }),
    secretAccessKey: t.String({ minLength: 1 }),
};

const testResult = t.Object({
    ok: t.Boolean(),
    message: t.String(),
    bucket: t.String(),
    region: t.String(),
    endpoint: t.String(),
    latencyMs: t.Number(),
});

export const S3BackupModel = {
    s3BackupProvider,
    s3Backup,
    params: t.Object({ id: t.String() }),
    createBody: t.Object({
        name: t.String({ minLength: 1, maxLength: 100 }),
        description: t.Optional(t.Nullable(t.String({ maxLength: 500 }))),
        ...connectionFields,
        shared: t.Optional(t.Boolean()),
    }),
    updateBody: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
        description: t.Optional(t.Nullable(t.String({ maxLength: 500 }))),
        provider: t.Optional(s3BackupProvider),
        bucket: t.Optional(connectionFields.bucket),
        region: connectionFields.region,
        endpoint: connectionFields.endpoint,
        accessKeyId: t.Optional(connectionFields.accessKeyId),
        // Omit or send an empty string to keep the stored secret access key
        secretAccessKey: t.Optional(t.String()),
        shared: t.Optional(t.Boolean()),
    }),
    testBody: t.Object(connectionFields),
    s3BackupResponse: t.Object({ success: t.Boolean(), message: t.String(), data: s3Backup }),
    listResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(s3Backup) }),
    testResponse: t.Object({ success: t.Boolean(), message: t.String(), data: testResult }),
    deleteResponse: t.Object({ success: t.Boolean(), message: t.String() }),
} as const;

export type S3BackupModel = {
    [k in keyof typeof S3BackupModel]: UnwrapSchema<(typeof S3BackupModel)[k]>;
};
