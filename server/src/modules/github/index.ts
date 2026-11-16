import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { GithubModel } from "./model";
import { Github } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const github = new Elysia({ name: "github", prefix: "api/github" })
    .use(auth)
    .get("/manifest", (ctx) => Github.getManifest(getActor(ctx), ctx.request, ctx.query), {
        auth: true,
        query: GithubModel.manifestQuery,
        response: { 200: GithubModel.manifestResponse, 400: errorResponse },
        detail: {
            tags: ["GitHub"],
            summary: "Generate GitHub App manifest",
            description: "Generates a GitHub App manifest and signed state token to start the GitHub App registration flow.",
        },
    })
    .get(
        "/callback",
        async ({ query, redirect }) => {
            const url = await Github.handleCallback(query);
            return redirect(url, 302);
        },
        {
            query: GithubModel.callbackQuery,
            detail: {
                tags: ["GitHub"],
                summary: "GitHub App manifest callback",
                description: "Exchanges the temporary manifest code for GitHub App credentials and redirects to install the App.",
            },
        },
    )
    .get(
        "/setup",
        async ({ query, redirect }) => {
            const url = await Github.handleSetup(query);
            return redirect(url, 302);
        },
        {
            query: GithubModel.setupQuery,
            detail: {
                tags: ["GitHub"],
                summary: "GitHub App installation setup callback",
                description: "Records the GitHub App installation ID and redirects back to the client settings page.",
            },
        },
    )
    .get("/:id/install", (ctx) => Github.getInstallUrl(getActor(ctx), ctx.params.id), {
        auth: true,
        params: GithubModel.params,
        response: { 200: GithubModel.installResponse, 400: errorResponse, 403: errorResponse, 404: errorResponse },
        detail: {
            tags: ["GitHub"],
            summary: "Get GitHub App installation URL",
            description: "Returns a signed installation URL to install or reconfigure an existing GitHub App.",
        },
    })
    .post(
        "/webhook",
        async ({ request }) => {
            const rawBody = await request.text();
            return Github.handleWebhook(request.headers, rawBody);
        },
        {
            parse: "none",
            response: { 200: GithubModel.webhookResponse, 400: errorResponse, 401: errorResponse, 404: errorResponse },
            detail: {
                tags: ["GitHub"],
                summary: "Receive GitHub App webhooks",
                description: "Verifies X-Hub-Signature-256 and handles installation and push events.",
            },
        },
    );
