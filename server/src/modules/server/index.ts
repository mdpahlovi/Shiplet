import { Elysia, sse, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { ServerModel } from "./model";
import { Server } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const server = new Elysia({ name: "server", prefix: "api/servers" })
    .use(auth)
    .get("/", (ctx) => Server.list(getActor(ctx), ctx.query), {
        auth: true,
        query: ServerModel.listQuery,
        response: { 200: ServerModel.listResponse },
        detail: {
            tags: ["Servers"],
            summary: "List servers",
            description:
                "Lists servers in the active organization that are shared or owned by the current user, with search and pagination.",
        },
    })
    .post("/", (ctx) => Server.create(getActor(ctx), ctx.body), {
        auth: true,
        body: ServerModel.createBody,
        response: { 200: ServerModel.serverResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Servers"],
            summary: "Add a server",
            description: "Creates a server record configured to connect over SSH using a saved SSH key or a password.",
        },
    })
    .post("/test", (ctx) => Server.test(getActor(ctx), ctx.body), {
        auth: true,
        body: ServerModel.testBody,
        response: { 200: ServerModel.testResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Servers"],
            summary: "Test unsaved server SSH connection",
            description: "Verifies SSH connectivity and authentication before saving the server.",
        },
    })
    .get("/:id", (ctx) => Server.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServerModel.params,
        response: { 200: ServerModel.serverResponse, 404: errorResponse },
        detail: { tags: ["Servers"], summary: "Get a server" },
    })
    .put("/:id", (ctx) => Server.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ServerModel.params,
        body: ServerModel.updateBody,
        response: { 200: ServerModel.serverResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Servers"],
            summary: "Update a server",
            description: "Updates server connection settings. Omit the password (or send an empty string) to keep the stored one.",
        },
    })
    .delete("/:id", (ctx) => Server.remove(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServerModel.params,
        response: { 200: ServerModel.deleteResponse, 403: errorResponse, 404: errorResponse },
        detail: { tags: ["Servers"], summary: "Delete a server" },
    })
    .post("/:id/test", (ctx) => Server.testSaved(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServerModel.params,
        response: { 200: ServerModel.testResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Servers"],
            summary: "Test saved server SSH connection",
            description: "Connects to the saved server over SSH to verify connectivity.",
        },
    })
    .post("/:id/exec", (ctx) => Server.exec(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ServerModel.params,
        body: ServerModel.execBody,
        response: { 200: ServerModel.execResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Servers"],
            summary: "Execute a command on a server",
            description: "Runs a shell command on the server over SSH and returns stdout, stderr, and exit code.",
        },
    })
    .get(
        "/:id/metrics",
        async (ctx) => {
            const { stream, close } = await Server.openMetricsStream(getActor(ctx), ctx.params.id, {
                intervalMs: ctx.query.interval,
                signal: ctx.request.signal,
            });

            ctx.set.headers["cache-control"] = "no-cache, no-transform";
            ctx.set.headers["x-accel-buffering"] = "no";

            async function* events() {
                try {
                    for await (const metrics of stream) {
                        yield sse({ event: "metrics", data: metrics });
                    }
                } catch (error) {
                    const message = error instanceof Error ? error.message : "Metrics stream failed";
                    yield sse({ event: "error", data: { message } });
                } finally {
                    close();
                }
            }

            return events();
        },
        {
            auth: true,
            params: ServerModel.params,
            query: ServerModel.metricsQuery,
            detail: {
                tags: ["Servers"],
                summary: "Stream server metrics (SSE)",
                description:
                    "Streams live host identifiers, CPU usage percentage, RAM used/total, root storage used/total, and network input/output rates over Server-Sent Events.",
            },
        },
    );
