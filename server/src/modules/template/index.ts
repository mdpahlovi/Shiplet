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
    })
    .get("/:id/domains", (ctx) => Template.listDomains(getActor(ctx), ctx.params.id), {
        auth: true,
        params: TemplateModel.params,
        response: { 200: TemplateModel.domainListResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Template"],
            summary: "List template domains",
            description: "Lists custom domains configured via Kubernetes Ingresses for a template service.",
        },
    })
    .post("/:id/domains", (ctx) => Template.createDomain(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: TemplateModel.params,
        body: TemplateModel.createDomainBody,
        response: { 200: TemplateModel.domainResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Template"],
            summary: "Add a template domain",
            description: "Creates a Kubernetes Ingress targeting a Service exposed by the template Helm release.",
        },
    })
    .put("/:id/domains/:domainId", (ctx) => Template.updateDomain(getActor(ctx), ctx.params.id, ctx.params.domainId, ctx.body), {
        auth: true,
        params: TemplateModel.domainParams,
        body: TemplateModel.updateDomainBody,
        response: { 200: TemplateModel.domainResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Template"],
            summary: "Update a template domain",
            description: "Updates a Kubernetes Ingress targeting a Service exposed by the template Helm release.",
        },
    })
    .delete("/:id/domains/:domainId", (ctx) => Template.deleteDomain(getActor(ctx), ctx.params.id, ctx.params.domainId), {
        auth: true,
        params: TemplateModel.domainParams,
        response: { 200: TemplateModel.deleteResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Template"],
            summary: "Delete a template domain",
            description: "Deletes a Kubernetes Ingress for a template service.",
        },
    });
