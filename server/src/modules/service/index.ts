import { Elysia, sse, t } from "elysia";
import { getActor } from "../../lib/access";
import { streamLogChunks } from "../../lib/sse";
import { auth } from "../auth";
import { ServiceModel } from "./model";
import { Service } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const service = new Elysia({ name: "service", prefix: "api/services" })
    .use(auth)
    .get("/", (ctx) => Service.list(getActor(ctx), ctx.query), {
        auth: true,
        query: ServiceModel.listQuery,
        response: { 200: ServiceModel.listResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "List services",
            description: "Lists services in the organization or a specific project with filtering, search, and pagination.",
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
    })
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
    .post("/:id/pods/:podName/restart", (ctx) => Service.restartPod(getActor(ctx), ctx.params.id, ctx.params.podName), {
        auth: true,
        params: ServiceModel.podParams,
        response: { 200: ServiceModel.deleteResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Restart a service pod",
            description: "Deletes a Kubernetes pod belonging to the service so Kubernetes can recreate it.",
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
    );
