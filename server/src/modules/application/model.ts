import { t, type UnwrapSchema } from "elysia";
import { DIRECTORY_PATH_PATTERN, DOMAIN_PATTERN, FILE_PATH_PATTERN } from "../../lib/patterns";
import { ServiceModel } from "../service/model";

const buildTool = t.Union([t.Literal("dockerfile"), t.Literal("railpack")]);
const deploymentStatus = t.Union([t.Literal("running"), t.Literal("done"), t.Literal("error"), t.Literal("cancelled")]);
const deploymentTrigger = t.Union([t.Literal("manual"), t.Literal("webhook")]);

const application = t.Object({
    id: t.String(),
    serviceId: t.String(),
    gitProviderId: t.String(),
    repository: t.String(),
    branch: t.String(),
    buildPath: t.String(),
    buildTool,
    dockerfilePath: t.String(),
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

const domain = t.Object({
    id: t.String(),
    host: t.String(),
    path: t.String(),
    port: t.Number(),
    https: t.Boolean(),
    stripPath: t.Boolean(),
    createdAt: t.Date(),
});

const domainBody = t.Object({
    host: t.String({
        minLength: 1,
        maxLength: 253,
        pattern: DOMAIN_PATTERN.source,
        error: "Invalid domain, e.g. app.example.com",
    }),
    path: t.String({
        minLength: 1,
        maxLength: 255,
        pattern: DIRECTORY_PATH_PATTERN.source,
        default: "/",
        error: "Invalid path. Must start with '/'",
    }),
    port: t.Integer({ minimum: 1, maximum: 65535 }),
    https: t.Boolean({ default: true }),
    stripPath: t.Boolean({ default: false }),
});

export const ApplicationModel = {
    buildTool,
    application,
    deployment,
    params: ServiceModel.params,
    domainParams: t.Object({ id: t.String(), domainId: t.String() }),
    deploymentParams: t.Object({ id: t.String(), deploymentId: t.String() }),
    deploymentLogsQuery: t.Object({
        tail: t.Optional(t.Numeric({ minimum: 1, maximum: 10000, default: 100 })),
    }),
    createBody: t.Object({
        projectId: t.String({ minLength: 1 }),
        name: ServiceModel.name,
        description: t.Optional(ServiceModel.description),
        gitProviderId: t.String({ minLength: 1 }),
        repository: t.String({ minLength: 1, maxLength: 300 }),
        branch: t.String({ minLength: 1, maxLength: 255, default: "main" }),
        buildPath: t.String({
            minLength: 1,
            maxLength: 255,
            pattern: DIRECTORY_PATH_PATTERN.source,
            default: "/",
            error: "Invalid build path. Must start with '/'",
        }),
        buildTool: t.Optional(buildTool),
        dockerfilePath: t.String({
            minLength: 1,
            maxLength: 255,
            pattern: FILE_PATH_PATTERN.source,
            default: "/Dockerfile",
            error: "Invalid Dockerfile path. Must start with '/'",
        }),
        autoDeploy: t.Optional(t.Boolean()),
    }),
    updateBody: t.Object({
        gitProviderId: t.Optional(t.String({ minLength: 1 })),
        repository: t.Optional(t.String({ minLength: 1, maxLength: 300 })),
        branch: t.Optional(t.String({ minLength: 1, maxLength: 255 })),
        buildPath: t.Optional(
            t.String({
                minLength: 1,
                maxLength: 255,
                pattern: DIRECTORY_PATH_PATTERN.source,
                error: "Invalid build path. Must start with '/'",
            }),
        ),
        buildTool: t.Optional(buildTool),
        dockerfilePath: t.Optional(
            t.String({
                minLength: 1,
                maxLength: 255,
                pattern: FILE_PATH_PATTERN.source,
                error: "Invalid Dockerfile path. Must start with '/'",
            }),
        ),
        autoDeploy: t.Optional(t.Boolean()),
    }),
    updateEnvBody: t.Object({
        values: t.Array(envVar),
    }),
    createDomainBody: domainBody,
    updateDomainBody: domainBody,
    serviceResponse: ServiceModel.serviceResponse,
    applicationResponse: t.Object({ success: t.Boolean(), message: t.String(), data: application }),
    envResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(envVar) }),
    domainResponse: t.Object({ success: t.Boolean(), message: t.String(), data: domain }),
    domainListResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(domain) }),
    deleteResponse: ServiceModel.deleteResponse,
    deploymentResponse: t.Object({ success: t.Boolean(), message: t.String(), data: deployment }),
    deploymentListResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(deployment) }),
} as const;

export type ApplicationModel = {
    [k in keyof typeof ApplicationModel]: UnwrapSchema<(typeof ApplicationModel)[k]>;
};
