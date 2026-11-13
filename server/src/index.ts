import { cors } from "@elysia/cors";
import { openapi } from "@elysia/openapi";
import { staticPlugin } from "@elysia/static";
import { Elysia } from "elysia";
import { OpenAPI } from "./lib/auth";
import { auth } from "./modules/auth";
import { upload } from "./modules/upload";
import { errors } from "./plugins/errors";
import { logger } from "./plugins/logger";

const clientOrigins = (process.env.CLIENT ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
const allowAll = clientOrigins.includes("*");

const app = new Elysia()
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
    .listen(process.env.PORT ?? 4000);

console.log(`🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`);
console.log(`📚 OpenAPI is running at ${app.server?.hostname}:${app.server?.port}/openapi`);
