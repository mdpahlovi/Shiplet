import { t, type UnwrapSchema } from "elysia";
import { ServiceModel } from "../service/model";

const connection = {
    engine: t.UnionEnum(["postgresql", "mysql", "mongodb", "redis"]),
    host: t.String(),
    readHost: t.Nullable(t.String()),
    port: t.Number(),
    replicaSet: t.Nullable(t.String()),
    database: t.Nullable(t.String()),
    username: t.Nullable(t.String()),
    password: t.String(),
    rootPassword: t.Nullable(t.String()),
};

const backup = {
    backupEnabled: t.Boolean(),
    backupCron: t.String({ default: "0 0 * * *" }),
    backupRetention: t.Integer({ minimum: 1, maximum: 365, default: 7 }),
    s3BackupId: t.Nullable(t.String()),
};

const backupSnapshot = t.Object({
    id: t.String(),
    filename: t.String(),
    status: t.UnionEnum(["running", "success", "failed"]),
    sizeBytes: t.Number(),
    createdAt: t.Date(),
});

const identifier = t.String({ minLength: 1, maxLength: 63, pattern: "^[A-Za-z_][A-Za-z0-9_]*$" });
const password = t.String({ minLength: 8, maxLength: 128 });

const dbCommon = {
    projectId: t.String({ minLength: 1 }),
    name: ServiceModel.name,
    description: t.Optional(ServiceModel.description),
    replica: t.Integer({ minimum: 0, maximum: 5, default: 1 }),
};

const sqlFields = {
    database: identifier,
    username: identifier,
    password,
    rootPassword: password,
};

export const DatabaseModel = {
    params: ServiceModel.params,
    backupParams: t.Object({
        id: t.String(),
        backupId: t.String({
            minLength: 1,
            maxLength: 255,
            pattern: "^[A-Za-z0-9_][A-Za-z0-9._-]*$",
            error: "Invalid backup snapshot filename",
        }),
    }),
    createBody: t.Union([
        t.Object({ ...dbCommon, engine: t.Literal("postgresql"), ...sqlFields }),
        t.Object({ ...dbCommon, engine: t.Literal("mysql"), ...sqlFields }),
        t.Object({ ...dbCommon, engine: t.Literal("mongodb"), ...sqlFields }),
        t.Object({ ...dbCommon, engine: t.Literal("redis"), password }),
    ]),
    backupBody: t.Object(backup),
    serviceResponse: ServiceModel.serviceResponse,
    databaseResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({ ...connection, ...backup }),
    }),
    deployResponse: t.Object({ success: t.Boolean(), message: t.String() }),
    backupSnapshotResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: backupSnapshot,
    }),
    backupSnapshotListResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Array(backupSnapshot),
    }),
    deleteResponse: ServiceModel.deleteResponse,
} as const;

export type DatabaseModel = {
    [k in keyof typeof DatabaseModel]: UnwrapSchema<(typeof DatabaseModel)[k]>;
};
