import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { SshKeyModel } from "./model";
import { SshKey } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const sshKey = new Elysia({ name: "ssh-key", prefix: "api/ssh-keys" })
    .use(auth)
    .get("/", (ctx) => SshKey.list(getActor(ctx)), {
        auth: true,
        response: { 200: SshKeyModel.listResponse },
        detail: {
            tags: ["SSH Keys"],
            summary: "List SSH keys",
            description: "Lists SSH keys in the active organization that are shared or owned by the current user.",
        },
    })
    .post("/", (ctx) => SshKey.create(getActor(ctx), ctx.body), {
        auth: true,
        body: SshKeyModel.createBody,
        response: { 200: SshKeyModel.sshKeyResponse, 400: errorResponse },
        detail: {
            tags: ["SSH Keys"],
            summary: "Create or generate an SSH key",
            description:
                "Imports an existing SSH keypair or auto-generates an Ed25519/RSA keypair when key material is omitted. Private keys are encrypted at rest and never returned.",
        },
    })
    .get("/:id", (ctx) => SshKey.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: SshKeyModel.params,
        response: { 200: SshKeyModel.sshKeyResponse, 404: errorResponse },
        detail: { tags: ["SSH Keys"], summary: "Get an SSH key" },
    })
    .put("/:id", (ctx) => SshKey.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: SshKeyModel.params,
        body: SshKeyModel.updateBody,
        response: { 200: SshKeyModel.sshKeyResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["SSH Keys"],
            summary: "Update an SSH key",
            description: "Updates SSH key metadata or rotates key material.",
        },
    })
    .delete("/:id", (ctx) => SshKey.remove(getActor(ctx), ctx.params.id), {
        auth: true,
        params: SshKeyModel.params,
        response: { 200: SshKeyModel.deleteResponse, 403: errorResponse, 404: errorResponse },
        detail: { tags: ["SSH Keys"], summary: "Delete an SSH key" },
    });
