import { t, type UnwrapSchema } from "elysia";

const kind = t.Union([t.Literal("application"), t.Literal("database"), t.Literal("template")]);
const origin = t.Union([t.Literal("created"), t.Literal("imported")]);
const buildTool = t.Union([t.Literal("dockerfile"), t.Literal("railpack")]);
const deploymentStatus = t.Union([t.Literal("running"), t.Literal("done"), t.Literal("error"), t.Literal("cancelled")]);
const deploymentTrigger = t.Union([t.Literal("manual"), t.Literal("webhook")]);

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

const application = t.Object({
    id: t.String(),
    serviceId: t.String(),
    gitProviderId: t.String(),
    repository: t.String(),
    branch: t.String(),
    buildPath: t.String(),
    buildTool,
    dockerfilePath: t.String(),
    port: t.Number(),
    autoDeploy: t.Boolean(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
});

const deployment = t.Object({
    id: t.String(),
    applicationId: t.String(),
    title: t.String(),
    repository: t.String(),
    branch: t.String(),
    commit: t.String(),
    jobName: t.Nullable(t.String()),
    logs: t.Nullable(t.String()),
    status: deploymentStatus,
    trigger: deploymentTrigger,
    startedAt: t.Date(),
    finishedAt: t.Nullable(t.Date()),
    createdAt: t.Date(),
});

const envVar = t.Object({
    key: t.String({
        minLength: 1,
        maxLength: 253,
        pattern: "^[A-Za-z_][A-Za-z0-9_]*$",
        error: "Invalid environment variable key",
    }),
    value: t.String(),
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
    buildTool,
    service,
    application,
    deployment,
    params: t.Object({ id: t.String() }),
    deploymentParams: t.Object({ id: t.String(), deploymentId: t.String() }),
    backupParams: t.Object({
        id: t.String(),
        backupId: t.String({
            minLength: 1,
            maxLength: 255,
            pattern: "^[A-Za-z0-9_][A-Za-z0-9._-]*$",
            error: "Invalid backup snapshot filename",
        }),
    }),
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
    deploymentLogsQuery: t.Object({
        tail: t.Optional(t.Numeric({ minimum: 1, maximum: 10000, default: 100 })),
    }),
    applicationBody: t.Object({
        projectId: t.String({ minLength: 1 }),
        name,
        description: t.Optional(description),
        gitProviderId: t.String({ minLength: 1 }),
        repository: t.String({ minLength: 1, maxLength: 300 }),
        branch: t.String({ minLength: 1, maxLength: 200, default: "main" }),
        buildPath: t.String({ minLength: 1, maxLength: 300, default: "/" }),
        buildTool: t.Optional(buildTool),
        dockerfilePath: t.Optional(t.String({ minLength: 1, maxLength: 300 })),
        port: t.Optional(t.Integer({ minimum: 1, maximum: 65535 })),
        autoDeploy: t.Optional(t.Boolean()),
        replica: t.Optional(t.Integer({ minimum: 1, maximum: 16 })),
    }),
    updateApplicationBody: t.Object({
        gitProviderId: t.Optional(t.String({ minLength: 1 })),
        repository: t.Optional(t.String({ minLength: 1, maxLength: 300 })),
        branch: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
        buildPath: t.Optional(t.String({ minLength: 1, maxLength: 300 })),
        buildTool: t.Optional(buildTool),
        dockerfilePath: t.Optional(t.String({ minLength: 1, maxLength: 300 })),
        autoDeploy: t.Optional(t.Boolean()),
    }),
    updateEnvBody: t.Object({
        values: t.Array(envVar),
    }),
    databaseBody: t.Union([
        t.Object({ ...dbCommon, engine: t.Literal("postgresql"), ...sqlFields }),
        t.Object({ ...dbCommon, engine: t.Literal("mysql"), ...sqlFields }),
        t.Object({ ...dbCommon, engine: t.Literal("mongodb"), ...sqlFields }),
        t.Object({ ...dbCommon, engine: t.Literal("redis"), password }),
    ]),
    backupDatabaseBody: t.Object(backup),
    updateBody: t.Object({
        name: t.Optional(name),
        description: t.Optional(description),
    }),
    serviceResponse: t.Object({ success: t.Boolean(), message: t.String(), data: service }),
    applicationResponse: t.Object({ success: t.Boolean(), message: t.String(), data: application }),
    envResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(envVar) }),
    deploymentResponse: t.Object({ success: t.Boolean(), message: t.String(), data: deployment }),
    deploymentListResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(deployment) }),
    databaseResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({ ...connection, ...backup }),
    }),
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
    resourceResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({ pods: t.Array(pods) }),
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
