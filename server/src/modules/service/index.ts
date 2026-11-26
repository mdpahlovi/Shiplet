import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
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
            description: "Lists all services for a project.",
        },
    })
    .post("/", (ctx) => Service.create(getActor(ctx), ctx.body), {
        auth: true,
        body: ServiceModel.createBody,
        response: { 200: ServiceModel.serviceResponse, 400: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Create a service",
            description: "Creates a service in the database.",
        },
    })
    .get("/:id", (ctx) => Service.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.serviceResponse, 404: errorResponse },
        detail: { tags: ["Service"], summary: "Get a service" },
    })
    .put("/:id", (ctx) => Service.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ServiceModel.params,
        body: ServiceModel.updateBody,
        response: { 200: ServiceModel.serviceResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Update a service",
            description: "Updates service metadata in the database.",
        },
    })
    .delete("/:id", (ctx) => Service.remove(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.deleteResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Delete a service",
            description: "Deletes a service from the database.",
        },
    });
