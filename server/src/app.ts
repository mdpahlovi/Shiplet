import { openapi } from "@elysia/openapi";
import { staticPlugin } from "@elysia/static";
import { Elysia } from "elysia";
import { OpenAPI } from "./lib/auth";
import { application } from "./modules/application";
import { auth } from "./modules/auth";
import { database } from "./modules/database";
import { gitProvider } from "./modules/git-provider";
import { github } from "./modules/github";
import { gitlab } from "./modules/gitlab";
import { project } from "./modules/project";
import { registry } from "./modules/registry";
import { s3Backup } from "./modules/s3-backup";
import { server } from "./modules/server";
import { service } from "./modules/service";
import { sshKey } from "./modules/ssh-key";
import { upload } from "./modules/upload";
import { errors } from "./plugins/errors";
import { logger } from "./plugins/logger";

export const app = new Elysia()
    .use(
        openapi({
            documentation: {
                info: {
                    title: "Shiplet API",
                    description: "Endpoint for Shiplet application.",
                    version: "0.0.1",
                },
                components: await OpenAPI.components,
                paths: await OpenAPI.getPaths(),
            },
        }),
    )
    .use(staticPlugin())
    .use(logger)
    .use(errors)
    .use(auth)
    .use(upload)
    .use(registry)
    .use(gitProvider)
    .use(github)
    .use(gitlab)
    .use(project)
    .use(service)
    .use(application)
    .use(database)
    .use(sshKey)
    .use(server)
    .use(s3Backup);

export type App = typeof app;
