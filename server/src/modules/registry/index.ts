import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { RegistryModel } from "./model";
import { Registry } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const registry = new Elysia({ name: "registry", prefix: "api/registries" })
    .use(auth)
    .get("/", (ctx) => Registry.list(getActor(ctx)), {
        auth: true,
        response: { 200: RegistryModel.listResponse },
        detail: {
            tags: ["Registry"],
            summary: "List container registries",
            description: "Lists registries in the active organization that are shared or owned by the current user.",
        },
    })
    .post("/", (ctx) => Registry.create(getActor(ctx), ctx.body), {
        auth: true,
        body: RegistryModel.createBody,
        response: { 200: RegistryModel.registryResponse, 400: errorResponse },
        detail: {
            tags: ["Registry"],
            summary: "Create a container registry",
            description: "Stores registry credentials. The password is encrypted at rest and never returned.",
        },
    })
    .post("/test", ({ body }) => Registry.test(body), {
        auth: true,
        body: RegistryModel.testBody,
        response: { 200: RegistryModel.testResponse, 400: errorResponse },
        detail: {
            tags: ["Registry"],
            summary: "Test registry credentials",
            description: "Verifies unsaved credentials using the Docker Registry v2 authentication handshake.",
        },
    })
    .get("/:id", (ctx) => Registry.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: RegistryModel.params,
        response: { 200: RegistryModel.registryResponse, 404: errorResponse },
        detail: { tags: ["Registry"], summary: "Get a container registry" },
    })
    .put("/:id", (ctx) => Registry.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: RegistryModel.params,
        body: RegistryModel.updateBody,
        response: { 200: RegistryModel.registryResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Registry"],
            summary: "Update a container registry",
            description: "Updates registry settings. Omit the password (or send an empty string) to keep the stored one.",
        },
    })
    .delete("/:id", (ctx) => Registry.remove(getActor(ctx), ctx.params.id), {
        auth: true,
        params: RegistryModel.params,
        response: { 200: RegistryModel.deleteResponse, 403: errorResponse, 404: errorResponse },
        detail: { tags: ["Registry"], summary: "Delete a container registry" },
    })
    .post("/:id/test", (ctx) => Registry.testSaved(getActor(ctx), ctx.params.id), {
        auth: true,
        params: RegistryModel.params,
        response: { 200: RegistryModel.testResponse, 400: errorResponse, 404: errorResponse },
        detail: { tags: ["Registry"], summary: "Test saved registry credentials" },
    });
