import { Elysia, t } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { GitProviderModel } from "./model";
import { GitProvider } from "./service";

const errorResponse = t.Object({ code: t.String(), message: t.String() });

export const gitProvider = new Elysia({ name: "git-provider", prefix: "api/git-providers" })
    .use(auth)
    .get("/", (ctx) => GitProvider.list(getActor(ctx)), {
        auth: true,
        response: { 200: GitProviderModel.listResponse },
        detail: {
            tags: ["Git Provider"],
            summary: "List connected Git providers",
            description: "Lists GitHub and GitLab connections in the active organization that are shared or owned by the current user.",
        },
    })
    .get("/:id", (ctx) => GitProvider.get(getActor(ctx), ctx.params.id), {
        auth: true,
        params: GitProviderModel.params,
        response: { 200: GitProviderModel.providerResponse, 404: errorResponse },
        detail: { tags: ["Git Provider"], summary: "Get a Git provider" },
    })
    .put("/:id", (ctx) => GitProvider.update(getActor(ctx), ctx.params.id, ctx.body), {
        auth: true,
        params: GitProviderModel.params,
        body: GitProviderModel.updateBody,
        response: { 200: GitProviderModel.providerResponse, 403: errorResponse, 404: errorResponse },
        detail: { tags: ["Git Provider"], summary: "Update a Git provider" },
    })
    .delete("/:id", (ctx) => GitProvider.remove(getActor(ctx), ctx.params.id), {
        auth: true,
        params: GitProviderModel.params,
        response: { 200: GitProviderModel.deleteResponse, 403: errorResponse, 404: errorResponse },
        detail: { tags: ["Git Provider"], summary: "Disconnect and delete a Git provider" },
    })
    .get("/:id/repositories", (ctx) => GitProvider.repositories(getActor(ctx), ctx.params.id), {
        auth: true,
        params: GitProviderModel.params,
        response: { 200: GitProviderModel.repositoriesResponse, 400: errorResponse, 404: errorResponse },
        detail: { tags: ["Git Provider"], summary: "List repositories accessible by a Git provider" },
    })
    .get("/:id/branches", (ctx) => GitProvider.branches(getActor(ctx), ctx.params.id, ctx.query.repo), {
        auth: true,
        params: GitProviderModel.params,
        query: GitProviderModel.branchesQuery,
        response: { 200: GitProviderModel.branchesResponse, 400: errorResponse, 404: errorResponse },
        detail: { tags: ["Git Provider"], summary: "List branches for a repository on a Git provider" },
    });
