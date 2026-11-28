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
    .get("/:id/connection", (ctx) => Service.getConnection(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ServiceModel.params,
        response: { 200: ServiceModel.connectionResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Get database connection details",
            description: "Retrieves host, port, database, username, password, and rootPassword for a database service.",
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
    });
