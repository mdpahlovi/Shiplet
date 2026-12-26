import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { ServiceModel } from "../service/model";
import { Service } from "../service/service";
import { ProjectModel } from "./model";
import { Project } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const project = new Elysia({ name: "project", prefix: "api/projects" })
    .use(auth)
    .get("/", (ctx) => Project.list(getActor(ctx), ctx.query), {
        auth: true,
        query: ProjectModel.listQuery,
        response: { 200: ProjectModel.listResponse },
        detail: {
            tags: ["Project"],
            summary: "List projects",
            description: "Lists projects in the organization with namespace state, search, and pagination.",
        },
    })
    .post("/", (ctx) => Project.create(getActor(ctx), ctx.body), {
        auth: true,
        body: ProjectModel.createBody,
        response: { 200: ProjectModel.projectResponse, 400: errorResponse, 409: errorResponse, 502: errorResponse },
        detail: {
            tags: ["Project"],
            summary: "Create a project",
            description: "Creates a Kubernetes namespace and the project that owns it.",
        },
    })
    .get("/namespaces", (ctx) => Project.availableNamespaces(getActor(ctx)), {
        auth: true,
        response: { 200: ProjectModel.availableResponse, 403: errorResponse, 502: errorResponse },
        detail: {
            tags: ["Project"],
            summary: "List importable namespaces",
            description: "Lists cluster namespaces that are not yet attached to a project.",
        },
    })
    .post("/import", (ctx) => Project.import(getActor(ctx), ctx.body), {
        auth: true,
        body: ProjectModel.importBody,
        response: {
            200: ProjectModel.projectResponse,
            400: errorResponse,
            403: errorResponse,
            404: errorResponse,
            409: errorResponse,
            502: errorResponse,
        },
        detail: {
            tags: ["Project"],
            summary: "Import an existing namespace",
            description: "Adopts an existing namespace as a project.",
        },
    })
    .get("/:namespace", (ctx) => Project.get(getActor(ctx), ctx.params.namespace), {
        auth: true,
        params: ProjectModel.namespaceParams,
        response: { 200: ProjectModel.projectResponse, 404: errorResponse },
        detail: { tags: ["Project"], summary: "Get a project" },
    })
    .get("/:namespace/services/:release", (ctx) => Service.get(getActor(ctx), ctx.params.namespace, ctx.params.release), {
        auth: true,
        params: ServiceModel.releaseParams,
        response: { 200: ServiceModel.serviceResponse, 404: errorResponse },
        detail: {
            tags: ["Service"],
            summary: "Get a service",
            description: "Retrieves a service by project namespace and release name.",
        },
    })
    .put("/:id", (ctx) => Project.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: ProjectModel.params,
        body: ProjectModel.updateBody,
        response: { 200: ProjectModel.projectResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Project"],
            summary: "Update a project",
            description: "Updates the name and description.",
        },
    })
    .delete("/:id", (ctx) => Project.remove(getActor(ctx), ctx.params.id), {
        auth: true,
        params: ProjectModel.params,
        response: { 200: ProjectModel.deleteResponse, 403: errorResponse, 404: errorResponse, 502: errorResponse },
        detail: {
            tags: ["Project"],
            summary: "Delete a project",
            description: "Deletes the project and its Kubernetes namespace.",
        },
    });
