import { openapi } from "@elysia/openapi";
import { staticPlugin } from "@elysia/static";
import { Elysia } from "elysia";
import { existsSync } from "node:fs";
import path from "node:path";
import { version } from "../package.json";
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
import { shiplet } from "./modules/shiplet";
import { sshKey } from "./modules/ssh-key";
import { template } from "./modules/template";
import { terminal } from "./modules/terminal";
import { upload } from "./modules/upload";
import { errors } from "./plugins/errors";
import { logger } from "./plugins/logger";

const clientDistDir = path.resolve(process.cwd(), "dist");
const clientIndexPath = path.join(clientDistDir, "index.html");

const isReservedPath = (pathname: string) =>
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname === "/openapi" ||
    pathname.startsWith("/openapi/") ||
    pathname === "/public" ||
    pathname.startsWith("/public/");

const client = existsSync(clientIndexPath)
    ? new Elysia({ name: "client" })
          .use(
              await staticPlugin({
                  assets: clientDistDir,
                  prefix: "/",
                  alwaysStatic: true,
                  indexHTML: true,
                  detail: { hide: true },
              }),
          )
          .onError({ as: "global" }, ({ code, request }) => {
              if (code !== "NOT_FOUND" || request.method !== "GET") return;
              const pathname = new URL(request.url).pathname;
              if (isReservedPath(pathname)) return;
              return new Response(Bun.file(clientIndexPath), { status: 200 });
          })
    : new Elysia({ name: "client" });

export const app = new Elysia()
    .use(
        openapi({
            documentation: {
                info: {
                    title: "Shiplet API",
                    description: "Endpoint for Shiplet application.",
                    version,
                },
                components: await OpenAPI.components,
                paths: await OpenAPI.getPaths(),
            },
        }),
    )
    .use(staticPlugin())
    .use(logger)
    .use(client)
    .use(errors)
    .use(shiplet)
    .use(auth)
    .use(upload)
    .use(registry)
    .use(gitProvider)
    .use(github)
    .use(gitlab)
    .use(project)
    .use(service)
    .use(terminal)
    .use(application)
    .use(database)
    .use(template)
    .use(sshKey)
    .use(server)
    .use(s3Backup);

export type App = typeof app;
