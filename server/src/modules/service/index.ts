import { Elysia, sse, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { ServiceModel } from "./model";
import { Service } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

const SSE_HEARTBEAT_MS = 20_000;

async function* streamLogChunks(stream: ReadableStream<Uint8Array>, signal: AbortSignal) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        let pendingRead = reader.read();

        while (!signal.aborted) {
            const next = await Promise.race([
                pendingRead.then((result) => ({ kind: "read" as const, result })),
                new Promise<{ kind: "ping" }>((resolve) => {
                    timer = setTimeout(() => resolve({ kind: "ping" }), SSE_HEARTBEAT_MS);
                }),
            ]);
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }

            if (signal.aborted) break;

            if (next.kind === "ping") {
                yield sse({ event: "ping", data: "" });
                continue;
            }

            if (next.result.done) break;

            const chunk = decoder.decode(next.result.value, { stream: true });
            if (chunk) {
                yield sse(chunk);
            }

            pendingRead = reader.read();
        }

        const remainder = decoder.decode();
        if (remainder && !signal.aborted) {
            yield sse(remainder);
        }
    } catch {
        if (!signal.aborted) {
            yield sse({ event: "error", data: "Log stream interrupted" });
        }
    } finally {
        if (timer) clearTimeout(timer);
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}

export const service = new Elysia({ name: "service", prefix: "api/services" })
    .use(auth)
    .get("/", (ctx) => Service.list(getActor(ctx), ctx.query), {
        auth: true,
        query: ServiceModel.listQuery,
        response: { 200: ServiceModel.listResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "List services",
            description: "Lists services in a project with filtering, search, and pagination.",
        },
    })
    .post("/application", (ctx) => Service.createApplication(getActor(ctx), ctx.body), {
        auth: true,
        body: ServiceModel.applicationBody,
        response: { 200: ServiceModel.serviceResponse, 400: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Create an application service",
            description: "Creates an application service in a project.",
        },
    })
    .post("/database", (ctx) => Service.createDatabase(getActor(ctx), ctx.body), {
        auth: true,
        body: ServiceModel.databaseBody,
        response: { 200: ServiceModel.serviceResponse, 400: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Create a database service",
            description: "Creates a database service in a project.",
        },
    })
    .get("/:id", (ctx) => Service.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.serviceResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Get a service",
            description: "Retrieves a service by ID.",
        },
    })
    .get("/:id/database", (ctx) => Service.getDatabase(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.databaseResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Get database configuration",
            description: "Retrieves connection details, credentials, and backup configuration for a database service.",
        },
    })
    .put("/:id/backup", (ctx) => Service.backupDatabase(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ServiceModel.params,
        body: ServiceModel.backupDatabaseBody,
        response: { 200: ServiceModel.databaseResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Update database backup configuration",
            description: "Configures S3 backup schedule, retention, and storage destination for a database service.",
        },
    })
    .get("/:id/backups", (ctx) => Service.listDatabaseBackups(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.backupSnapshotListResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "List database backup snapshots",
            description: "Lists stored S3 backup archives and active or failed backup jobs for a database service.",
        },
    })
    .post("/:id/backups", (ctx) => Service.triggerDatabaseBackup(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.backupSnapshotResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Trigger an immediate database backup",
            description: "Creates a Kubernetes Job from the backup CronJob template.",
        },
    })
    .delete("/:id/backups/:backupId", (ctx) => Service.deleteDatabaseBackup(getActor(ctx), ctx.params.id, ctx.params.backupId), {
        auth: true,
        params: ServiceModel.backupParams,
        response: { 200: ServiceModel.deleteResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Delete a database backup snapshot",
            description: "Deletes a stored database backup snapshot from S3.",
        },
    })
    .get("/:id/application", (ctx) => Service.getApplication(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.applicationResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Get application configuration",
            description: "Retrieves Git, build, port, and live Kubernetes replica details for an application service.",
        },
    })
    .put("/:id/application", (ctx) => Service.updateApplication(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ServiceModel.params,
        body: ServiceModel.updateApplicationBody,
        response: { 200: ServiceModel.applicationResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Update application configuration",
            description: "Updates build, repository, port, auto-deploy, or replica settings for an application service.",
        },
    })
    .get("/:id/env", (ctx) => Service.getEnv(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.envResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Get application environment variables",
            description: "Retrieves environment variables stored in the application ConfigMap.",
        },
    })
    .put("/:id/env", (ctx) => Service.updateEnv(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ServiceModel.params,
        body: ServiceModel.updateEnvBody,
        response: { 200: ServiceModel.envResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Update application environment variables",
            description: "Creates or updates the application ConfigMap and updates the Deployment to apply the changes.",
        },
    })
    .post("/:id/deploy", (ctx) => Service.deployApplication(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.deploymentResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Trigger application deployment",
            description: "Starts a new build and rollout for an application service.",
        },
    })
    .get("/:id/deployments", (ctx) => Service.listDeployments(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.deploymentListResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "List application deployments",
            description: "Lists build and deployment history for an application service.",
        },
    })
    .get("/:id/deployments/:deploymentId", (ctx) => Service.getDeployment(getActor(ctx), ctx.params.id, ctx.params.deploymentId), {
        auth: true,
        params: ServiceModel.deploymentParams,
        response: { 200: ServiceModel.deploymentResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Get a deployment",
            description: "Retrieves a single deployment record including persisted build logs.",
        },
    })
    .post(
        "/:id/deployments/:deploymentId/cancel",
        (ctx) => Service.cancelDeployment(getActor(ctx), ctx.params.id, ctx.params.deploymentId),
        {
            auth: true,
            params: ServiceModel.deploymentParams,
            response: { 200: ServiceModel.deploymentResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
            detail: {
                tags: ["Service"],
                summary: "Cancel a running deployment",
                description: "Stops an active build Job and marks the deployment as cancelled.",
            },
        },
    )
    .get(
        "/:id/deployments/:deploymentId/logs",
        async function* (ctx) {
            const { signal } = ctx.request;
            const stream = await Service.deploymentLogs(getActor(ctx), ctx.params.id, ctx.params.deploymentId, ctx.query, signal);

            if (signal.aborted) return;

            ctx.set.headers["x-accel-buffering"] = "no";

            if (!stream) {
                yield sse({ event: "done", data: "" });
                return;
            }

            yield sse({ event: "open", data: "" });
            yield* streamLogChunks(stream, signal);

            if (!signal.aborted) {
                yield sse({ event: "done", data: "" });
            }
        },
        {
            auth: true,
            params: ServiceModel.deploymentParams,
            query: ServiceModel.deploymentLogsQuery,
            detail: {
                tags: ["Service"],
                summary: "Stream deployment build logs",
                description:
                    "Streams live build logs for a running deployment or sends persisted logs for finished deployments over Server-Sent Events (SSE).",
            },
        },
    )
    .get("/:id/resource", (ctx) => Service.getResource(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.resourceResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Get service runtime resources",
            description: "Lists Kubernetes pods and containers running for a service.",
        },
    })
    .get(
        "/:id/logs",
        async function* (ctx) {
            const { signal } = ctx.request;
            const stream = await Service.logs(getActor(ctx), ctx.params.id, ctx.query, signal);

            if (signal.aborted) return;

            ctx.set.headers["x-accel-buffering"] = "no";

            if (!stream) {
                yield sse({ event: "done", data: "" });
                return;
            }

            yield sse({ event: "open", data: "" });
            yield* streamLogChunks(stream, signal);

            if (!signal.aborted) {
                yield sse({ event: "done", data: "" });
            }
        },
        {
            auth: true,
            params: ServiceModel.params,
            query: ServiceModel.logsQuery,
            detail: {
                tags: ["Service"],
                summary: "Stream pod logs",
                description: "Streams real-time container stdout/stderr logs for a service pod over Server-Sent Events (SSE).",
            },
        },
    )
    .put("/:id", (ctx) => Service.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ServiceModel.params,
        body: ServiceModel.updateBody,
        response: { 200: ServiceModel.serviceResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Update a service",
            description: "Updates the name and description of a service.",
        },
    })
    .delete("/:id", (ctx) => Service.remove(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.deleteResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Delete a service",
            description: "Deletes a service by ID.",
        },
    });
