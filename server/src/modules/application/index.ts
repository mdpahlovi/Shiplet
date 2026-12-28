import { Elysia, sse, t } from "elysia";
import { getActor } from "../../lib/access";
import { streamLogChunks } from "../../lib/sse";
import { auth } from "../auth";
import { ApplicationModel } from "./model";
import { Application } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const application = new Elysia({ name: "application", prefix: "api/applications" })
    .use(auth)
    .post("/", (ctx) => Application.create(getActor(ctx), ctx.body), {
        auth: true,
        body: ApplicationModel.createBody,
        response: { 200: ApplicationModel.serviceResponse, 400: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Create an application service",
            description: "Creates an application service in a project.",
        },
    })
    .get("/:id", (ctx) => Application.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ApplicationModel.params,
        response: { 200: ApplicationModel.applicationResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Get application configuration",
            description: "Retrieves Git and build details for an application service.",
        },
    })
    .put("/:id", (ctx) => Application.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ApplicationModel.params,
        body: ApplicationModel.updateBody,
        response: { 200: ApplicationModel.applicationResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Update application configuration",
            description: "Updates build, repository, or auto-deploy settings for an application service.",
        },
    })
    .get("/:id/env", (ctx) => Application.getEnv(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ApplicationModel.params,
        response: { 200: ApplicationModel.envResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Get application environment variables",
            description: "Retrieves environment variables stored in the application ConfigMap.",
        },
    })
    .put("/:id/env", (ctx) => Application.updateEnv(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ApplicationModel.params,
        body: ApplicationModel.updateEnvBody,
        response: { 200: ApplicationModel.envResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Update application environment variables",
            description: "Creates or updates the application ConfigMap and updates the Deployment to apply the changes.",
        },
    })
    .get("/:id/domains", (ctx) => Application.listDomains(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ApplicationModel.params,
        response: { 200: ApplicationModel.domainListResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "List application domains",
            description: "Lists custom domains configured via Kubernetes Ingresses for an application service.",
        },
    })
    .post("/:id/domains", (ctx) => Application.createDomain(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ApplicationModel.params,
        body: ApplicationModel.createDomainBody,
        response: { 200: ApplicationModel.domainResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Add an application domain",
            description: "Creates a Kubernetes Ingress and syncs the backing ClusterIP Service.",
        },
    })
    .put("/:id/domains/:domainId", (ctx) => Application.updateDomain(getActor(ctx), ctx.params.id, ctx.params.domainId, ctx.body), {
        auth: true,
        params: ApplicationModel.domainParams,
        body: ApplicationModel.updateDomainBody,
        response: { 200: ApplicationModel.domainResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Update an application domain",
            description: "Updates an application Ingress and syncs the backing ClusterIP Service.",
        },
    })
    .delete("/:id/domains/:domainId", (ctx) => Application.deleteDomain(getActor(ctx), ctx.params.id, ctx.params.domainId), {
        auth: true,
        params: ApplicationModel.domainParams,
        response: { 200: ApplicationModel.deleteResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Delete an application domain",
            description: "Deletes an application Ingress and re-syncs or removes the backing ClusterIP Service.",
        },
    })
    .post("/:id/deploy", (ctx) => Application.deploy(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ApplicationModel.params,
        response: { 200: ApplicationModel.deploymentResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Trigger application deployment",
            description: "Starts a new build and rollout for an application service.",
        },
    })
    .get("/:id/deployments", (ctx) => Application.listDeployments(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ApplicationModel.params,
        response: { 200: ApplicationModel.deploymentListResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "List application deployments",
            description: "Lists build and deployment history for an application service.",
        },
    })
    .get("/:id/deployments/:deploymentId", (ctx) => Application.getDeployment(getActor(ctx), ctx.params.id, ctx.params.deploymentId), {
        auth: true,
        params: ApplicationModel.deploymentParams,
        response: { 200: ApplicationModel.deploymentResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Application"],
            summary: "Get a deployment",
            description: "Retrieves a single deployment record including persisted build logs.",
        },
    })
    .post(
        "/:id/deployments/:deploymentId/cancel",
        (ctx) => Application.cancelDeployment(getActor(ctx), ctx.params.id, ctx.params.deploymentId),
        {
            auth: true,
            params: ApplicationModel.deploymentParams,
            response: { 200: ApplicationModel.deploymentResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
            detail: {
                tags: ["Application"],
                summary: "Cancel a running deployment",
                description: "Stops an active build Job and marks the deployment as cancelled.",
            },
        },
    )
    .delete(
        "/:id/deployments/:deploymentId",
        (ctx) => Application.deleteDeployment(getActor(ctx), ctx.params.id, ctx.params.deploymentId),
        {
            auth: true,
            params: ApplicationModel.deploymentParams,
            response: { 200: ApplicationModel.deleteResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
            detail: {
                tags: ["Application"],
                summary: "Delete a deployment",
                description: "Deletes a finished deployment record and its build Job.",
            },
        },
    )
    .get(
        "/:id/deployments/:deploymentId/logs",
        async function* (ctx) {
            const { signal } = ctx.request;
            const stream = await Application.deploymentLogs(getActor(ctx), ctx.params.id, ctx.params.deploymentId, ctx.query, signal);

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
            params: ApplicationModel.deploymentParams,
            query: ApplicationModel.deploymentLogsQuery,
            detail: {
                tags: ["Application"],
                summary: "Stream deployment build logs",
                description:
                    "Streams live build logs for a running deployment or sends persisted logs for finished deployments over Server-Sent Events (SSE).",
            },
        },
    );
