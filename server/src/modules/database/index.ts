import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { DatabaseModel } from "./model";
import { Database } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const database = new Elysia({ name: "database", prefix: "api/databases" })
    .use(auth)
    .post("/", (ctx) => Database.create(getActor(ctx), ctx.body), {
        auth: true,
        body: DatabaseModel.createBody,
        response: { 200: DatabaseModel.serviceResponse, 400: errorResponse, 404: errorResponse, 409: errorResponse },
        detail: {
            tags: ["Database"],
            summary: "Create a database service",
            description: "Creates a database service in a project.",
        },
    })
    .get("/:id", (ctx) => Database.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: DatabaseModel.params,
        response: { 200: DatabaseModel.databaseResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Database"],
            summary: "Get database configuration",
            description: "Retrieves connection details, credentials, and backup configuration for a database service.",
        },
    })
    .post("/:id/deploy", (ctx) => Database.deploy(getActor(ctx), ctx.params.id), {
        auth: true,
        params: DatabaseModel.params,
        response: { 200: DatabaseModel.deployResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Database"],
            summary: "Deploy a database service",
            description: "Creates the database Secret and HelmChart if they do not already exist.",
        },
    })
    .put("/:id/backup", (ctx) => Database.updateBackup(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: DatabaseModel.params,
        body: DatabaseModel.backupBody,
        response: { 200: DatabaseModel.databaseResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Database"],
            summary: "Update database backup configuration",
            description: "Configures S3 backup schedule, retention, and storage destination for a database service.",
        },
    })
    .get("/:id/backups", (ctx) => Database.listBackups(getActor(ctx), ctx.params.id), {
        auth: true,
        params: DatabaseModel.params,
        response: { 200: DatabaseModel.backupSnapshotListResponse, 400: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Database"],
            summary: "List database backup snapshots",
            description: "Lists stored S3 backup archives and active or failed backup jobs for a database service.",
        },
    })
    .post("/:id/backups", (ctx) => Database.triggerBackup(getActor(ctx), ctx.params.id), {
        auth: true,
        params: DatabaseModel.params,
        response: { 200: DatabaseModel.backupSnapshotResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Database"],
            summary: "Trigger an immediate database backup",
            description: "Creates a Kubernetes Job from the backup CronJob template.",
        },
    })
    .delete("/:id/backups/:backupId", (ctx) => Database.deleteBackup(getActor(ctx), ctx.params.id, ctx.params.backupId), {
        auth: true,
        params: DatabaseModel.backupParams,
        response: { 200: DatabaseModel.deleteResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["Database"],
            summary: "Delete a database backup snapshot",
            description: "Deletes a stored database backup snapshot from S3.",
        },
    });
