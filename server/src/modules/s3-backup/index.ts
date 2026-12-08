import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { S3BackupModel } from "./model";
import { S3Backup } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const s3Backup = new Elysia({ name: "s3-backup", prefix: "api/s3-backups" })
    .use(auth)
    .get("/", (ctx) => S3Backup.list(getActor(ctx)), {
        auth: true,
        response: { 200: S3BackupModel.listResponse },
        detail: {
            tags: ["S3 Backups"],
            summary: "List S3 backup destinations",
            description: "Lists S3 backup destinations in the active organization that are shared or owned by the current user.",
        },
    })
    .post("/", (ctx) => S3Backup.create(getActor(ctx), ctx.body), {
        auth: true,
        body: S3BackupModel.createBody,
        response: { 200: S3BackupModel.s3BackupResponse, 400: errorResponse },
        detail: {
            tags: ["S3 Backups"],
            summary: "Create an S3 backup destination",
            description: "Stores S3-compatible storage credentials. The secret access key is encrypted at rest and never returned.",
        },
    })
    .post("/test", ({ body }) => S3Backup.test(body), {
        auth: true,
        body: S3BackupModel.testBody,
        response: { 200: S3BackupModel.testResponse, 400: errorResponse },
        detail: {
            tags: ["S3 Backups"],
            summary: "Test unsaved S3 backup credentials",
            description: "Verifies unsaved S3 credentials and bucket access.",
        },
    })
    .get("/:id", (ctx) => S3Backup.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: S3BackupModel.params,
        response: { 200: S3BackupModel.s3BackupResponse, 404: errorResponse },
        detail: { tags: ["S3 Backups"], summary: "Get an S3 backup destination" },
    })
    .put("/:id", (ctx) => S3Backup.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: S3BackupModel.params,
        body: S3BackupModel.updateBody,
        response: { 200: S3BackupModel.s3BackupResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["S3 Backups"],
            summary: "Update an S3 backup destination",
            description: "Updates destination settings. Omit secretAccessKey (or send an empty string) to keep the stored one.",
        },
    })
    .delete("/:id", (ctx) => S3Backup.remove(getActor(ctx), ctx.params.id), {
        auth: true,
        params: S3BackupModel.params,
        response: { 200: S3BackupModel.deleteResponse, 403: errorResponse, 404: errorResponse },
        detail: { tags: ["S3 Backups"], summary: "Delete an S3 backup destination" },
    })
    .post("/:id/test", (ctx) => S3Backup.testSaved(getActor(ctx), ctx.params.id), {
        auth: true,
        params: S3BackupModel.params,
        response: { 200: S3BackupModel.testResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["S3 Backups"],
            summary: "Test saved S3 backup destination",
            description: "Verifies connectivity to a saved S3 bucket.",
        },
    });
