import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../../database";
import { application, gitProvider, github, project, service } from "../../database/schema";
import { assertCanManage, type Actor } from "../../lib/access";
import { decryptNullable, encryptNullable } from "../../lib/crypto";
import { BadRequest, NotFound, Unauthorized } from "../../lib/errors";
import { signState, verifyState } from "../../lib/state";
import { isLocalUrl, requestUrl } from "../../lib/url";
import { Deployment } from "../application/deployment";
import { getGitClient } from "../git-provider/client";
import { GitProvider } from "../git-provider/service";
import { githubApiBase, normalizeGithubUrl, verifyGithubWebhookSignature } from "./api";
import type { GithubModel } from "./model";

type ManifestState = {
    organizationId: string;
    userId: string;
    name: string;
    url: string;
    shared: boolean;
};

type InstallState = {
    providerId: string;
    organizationId: string;
    userId: string;
};

type ManifestConversionResponse = {
    id: number;
    slug: string;
    name: string;
    client_id: string;
    client_secret: string;
    pem: string;
    webhook_secret: string | null;
    html_url?: string;
};

export const settingsRedirect = (params: Record<string, string>) => {
    const search = new URLSearchParams({ tab: "git", ...params }).toString();
    return `/settings${search ? `?${search}` : ""}`;
};

export abstract class Github {
    static getManifest(actor: Actor, request: Request, query: GithubModel["manifestQuery"]) {
        const url = normalizeGithubUrl(query.url);
        const name = query.name.trim();
        const shared = Boolean(query.shared);

        const state = signState<ManifestState>({
            organizationId: actor.organizationId,
            userId: actor.userId,
            name,
            url,
            shared,
        });

        const srv = requestUrl(request);
        const manifest: Record<string, unknown> = {
            name: `shiplet-${nanoid(6).toLowerCase()}`,
            url: srv,
            redirect_url: `${srv}/api/github/callback`,
            setup_url: `${srv}/api/github/setup`,
            public: false,
            default_permissions: {
                contents: "read",
                metadata: "read",
                pull_requests: "write",
                statuses: "write",
            },
            default_events: ["push", "pull_request"],
        };

        if (!isLocalUrl(srv)) {
            manifest.hook_attributes = {
                url: `${srv}/api/github/webhook`,
                active: true,
            };
        }

        const orgSlug = query.organization?.trim();
        const actionPath = orgSlug ? `/organizations/${encodeURIComponent(orgSlug)}/settings/apps/new` : "/settings/apps/new";
        const actionUrl = `${url}${actionPath}?state=${encodeURIComponent(state)}`;

        return {
            success: true,
            message: "GitHub App manifest generated",
            data: {
                actionUrl,
                manifest: JSON.stringify(manifest),
                state,
            },
        };
    }

    static async handleCallback(query: GithubModel["callbackQuery"]): Promise<string> {
        if (!query.code || !query.state) {
            return settingsRedirect({ error: "Missing code or state from GitHub" });
        }

        let state: ManifestState;
        try {
            state = verifyState<ManifestState>(query.state);
        } catch {
            return settingsRedirect({ error: "Invalid or expired GitHub state" });
        }

        const apiBase = githubApiBase(state.url);
        let converted: ManifestConversionResponse;
        try {
            const res = await fetch(`${apiBase}/app-manifests/${encodeURIComponent(query.code)}/conversions`, {
                method: "POST",
                headers: {
                    Accept: "application/vnd.github+json",
                    "User-Agent": "Shiplet",
                },
            });
            if (!res.ok) {
                return settingsRedirect({ error: `GitHub manifest conversion failed (HTTP ${res.status})` });
            }
            converted = (await res.json()) as ManifestConversionResponse;
        } catch (error) {
            const message = error instanceof Error ? error.message : "Could not reach GitHub";
            return settingsRedirect({ error: message });
        }

        const [createdProvider] = await db
            .insert(gitProvider)
            .values({
                name: state.name,
                type: "github",
                shared: state.shared,
                organizationId: state.organizationId,
                userId: state.userId,
            })
            .returning();

        await db.insert(github).values({
            gitProviderId: createdProvider.id,
            appName: converted.name,
            appSlug: converted.slug,
            appId: converted.id,
            clientId: converted.client_id,
            clientSecret: encryptNullable(converted.client_secret),
            privateKey: encryptNullable(converted.pem),
            webhookSecret: encryptNullable(converted.webhook_secret),
            url: state.url,
        });

        const installState = signState<InstallState>({
            providerId: createdProvider.id,
            organizationId: state.organizationId,
            userId: state.userId,
        });

        return `${state.url}/apps/${encodeURIComponent(converted.slug)}/installations/new?state=${encodeURIComponent(installState)}`;
    }

    static async handleSetup(query: GithubModel["setupQuery"]): Promise<string> {
        if (!query.installation_id || !query.state) {
            return settingsRedirect({ error: "Missing installation_id or state from GitHub" });
        }

        let state: InstallState;
        try {
            state = verifyState<InstallState>(query.state);
        } catch {
            return settingsRedirect({ error: "Invalid or expired GitHub installation state" });
        }

        await db.update(github).set({ installationId: query.installation_id }).where(eq(github.gitProviderId, state.providerId));

        return settingsRedirect({ connected: "github" });
    }

    static async getInstallUrl(actor: Actor, providerId: string) {
        const existing = await GitProvider.find(actor, providerId);
        await assertCanManage(actor, existing.provider.userId);

        if (existing.provider.type !== "github" || !existing.github?.appSlug) {
            throw new BadRequest("This provider is not a GitHub App");
        }

        const state = signState<InstallState>({
            providerId: existing.provider.id,
            organizationId: actor.organizationId,
            userId: actor.userId,
        });

        return {
            success: true,
            message: "GitHub App installation URL generated",
            data: {
                installUrl: `${existing.github.url}/apps/${encodeURIComponent(existing.github.appSlug)}/installations/new?state=${encodeURIComponent(state)}`,
            },
        };
    }

    static async handleWebhook(headers: Headers, rawBody: string) {
        const event = headers.get("x-github-event") || "unknown";
        const signature = headers.get("x-hub-signature-256");
        const hookTargetId = headers.get("x-github-hook-installation-target-id");

        let payload;
        try {
            payload = JSON.parse(rawBody);
        } catch {
            throw new BadRequest("Malformed webhook payload");
        }

        let row: typeof github.$inferSelect | undefined;
        if (hookTargetId && /^\d+$/.test(hookTargetId)) {
            [row] = await db
                .select()
                .from(github)
                .where(eq(github.appId, Number(hookTargetId)))
                .limit(1);
        }
        if (!row && payload.installation?.id) {
            [row] = await db
                .select()
                .from(github)
                .where(eq(github.installationId, String(payload.installation.id)))
                .limit(1);
        }

        if (!row) throw new NotFound("Matching GitHub App not found");

        const secret = decryptNullable(row.webhookSecret);
        if (!secret || !verifyGithubWebhookSignature(rawBody, signature, secret)) {
            throw new Unauthorized("Invalid webhook signature");
        }

        if (event === "installation" && payload.installation?.id) {
            if (payload.action === "deleted") {
                await db.update(github).set({ installationId: null }).where(eq(github.id, row.id));
            } else if (payload.action === "created") {
                await db
                    .update(github)
                    .set({ installationId: String(payload.installation.id) })
                    .where(eq(github.id, row.id));
            }
        } else if (event === "push" && !payload.deleted && typeof payload.ref === "string" && payload.ref.startsWith("refs/heads/")) {
            const branch = payload.ref.slice("refs/heads/".length);
            const repository = payload.repository?.full_name;
            const sha = payload.after;
            const message =
                (typeof payload.head_commit?.message === "string" ? payload.head_commit.message.split("\n")[0] : "") ||
                "Webhook deployment";

            if (repository && sha && !/^0+$/.test(sha)) {
                const matches = await db
                    .select({
                        namespace: project.namespace,
                        release: service.releaseName,
                        application,
                    })
                    .from(application)
                    .innerJoin(service, eq(application.serviceId, service.id))
                    .innerJoin(project, eq(service.projectId, project.id))
                    .where(
                        and(
                            eq(application.gitProviderId, row.gitProviderId),
                            eq(application.repository, repository),
                            eq(application.branch, branch),
                            eq(application.autoDeploy, true),
                        ),
                    );

                for (const match of matches) {
                    void Deployment.trigger({
                        ...match,
                        gitClient: getGitClient("github"),
                        trigger: "webhook",
                        commit: { sha, message },
                    }).catch(() => {});
                }
            }
        }

        return {
            success: true,
            message: "Webhook processed",
            event,
        };
    }
}
