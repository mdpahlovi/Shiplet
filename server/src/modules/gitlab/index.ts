import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { GitlabModel } from "./model";
import { Gitlab } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const gitlab = new Elysia({ name: "gitlab", prefix: "api/gitlab" })
    .use(auth)
    .post("/", (ctx) => Gitlab.create(getActor(ctx), ctx.request, ctx.body), {
        auth: true,
        body: GitlabModel.createBody,
        response: { 200: GitlabModel.createResponse, 400: errorResponse },
        detail: {
            tags: ["GitLab"],
            summary: "Create a GitLab OAuth provider",
            description: "Stores GitLab OAuth application credentials (encrypted at rest) and returns the OAuth authorization URL.",
        },
    })
    .put("/:id", (ctx) => Gitlab.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: GitlabModel.params,
        body: GitlabModel.updateBody,
        response: { 200: GitlabModel.updateResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["GitLab"],
            summary: "Update a GitLab OAuth provider",
            description: "Updates GitLab OAuth application settings. Omit secret (or send empty string) to keep the existing one.",
        },
    })
    .get("/:id/authorize", (ctx) => Gitlab.getAuthorizeUrl(getActor(ctx), ctx.request, ctx.params.id), {
        auth: true,
        params: GitlabModel.params,
        response: { 200: GitlabModel.authorizeResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["GitLab"],
            summary: "Get GitLab OAuth authorization URL",
            description: "Returns a signed OAuth authorization URL to authorize or reconnect a GitLab provider.",
        },
    })
    .get(
        "/callback",
        async ({ request, query, redirect }) => {
            const url = await Gitlab.handleCallback(request, query);
            return redirect(url, 302);
        },
        {
            query: GitlabModel.callbackQuery,
            detail: {
                tags: ["GitLab"],
                summary: "GitLab OAuth callback",
                description: "Exchanges the authorization code for access and refresh tokens and redirects back to settings.",
            },
        },
    );
