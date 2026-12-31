import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { TemplateModel } from "./model";
import { Template } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const template = new Elysia({ name: "template", prefix: "api/templates" })
    .use(auth)
    .post("/", (ctx) => Template.create(getActor(ctx), ctx.body), {
        auth: true,
        body: TemplateModel.createBody,
        response: { 200: TemplateModel.serviceResponse, 400: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Template"],
            summary: "Create a template service",
            description: "Creates a template service in a project.",
        },
    })
    .post("/values", ({ body }) => Template.values(body), {
        auth: true,
        body: TemplateModel.valuesBody,
        response: { 200: TemplateModel.valuesResponse, 400: errorResponse },
        detail: {
            tags: ["Template"],
            summary: "Fetch chart values",
            description: "Downloads the Helm chart from an oci:// or https:// URL and returns its default values.yaml.",
        },
    })
    .get("/:id", (ctx) => Template.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: TemplateModel.params,
        response: { 200: TemplateModel.templateResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Template"],
            summary: "Get template configuration",
            description: "Retrieves the Helm chart URL and values for a template service.",
        },
    })
    .put("/:id", (ctx) => Template.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: TemplateModel.params,
        body: TemplateModel.updateBody,
        response: { 200: TemplateModel.templateResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Template"],
            summary: "Update template values",
            description: "Updates the values YAML for a template service.",
        },
    })
    .post("/:id/deploy", (ctx) => Template.deploy(getActor(ctx), ctx.params.id), {
        auth: true,
        params: TemplateModel.params,
        response: { 200: TemplateModel.deployResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Template"],
            summary: "Deploy a template service",
            description: "Creates or updates the HelmChart for a template service.",
        },
    });
