import { cors } from "@elysia/cors";
import { openapi } from "@elysia/openapi";
import { staticPlugin } from "@elysia/static";
import { Elysia } from "elysia";
import { OpenAPI } from "./lib/auth";
import { clientOrigins } from "./lib/url";
import { auth } from "./modules/auth";
import { gitProvider } from "./modules/git-provider";
import { github } from "./modules/github";
import { gitlab } from "./modules/gitlab";
import { registry } from "./modules/registry";
import { upload } from "./modules/upload";
import { errors } from "./plugins/errors";
import { logger } from "./plugins/logger";

const allowAll = clientOrigins.includes("*");

export const app = new Elysia()
    .use(
        cors({
            origin: allowAll ? true : clientOrigins,
            methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
            credentials: true,
            allowedHeaders: ["Content-Type", "Authorization"],
        }),
    )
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
    .use(gitlab);

export type App = typeof app;
