import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../database";
import { gitProvider, gitlab } from "../../database/schema";
import { assertCanManage, isOrganizationManager, type Actor } from "../../lib/access";
import { encrypt, encryptNullable } from "../../lib/crypto";
import { BadRequest, NotFound } from "../../lib/errors";
import { signState, verifyState } from "../../lib/state";
import { GitProvider, toPublicGitProvider } from "../git-provider/service";
import { settingsRedirect } from "../github/service";
import { exchangeGitlabToken, gitlabRedirectUri, normalizeGitlabUrl } from "./api";
import type { GitlabModel } from "./model";

type OAuthState = {
    providerId: string;
    organizationId: string;
    userId: string;
};

const emptyToNull = (val: string | null | undefined) => (val?.trim() ? val.trim() : null);

function buildAuthorizeUrl(url: string, applicationId: string, redirectUri: string, state: string): string {
    const target = new URL(`${url}/oauth/authorize`);
    target.searchParams.set("client_id", applicationId);
    target.searchParams.set("redirect_uri", redirectUri);
    target.searchParams.set("response_type", "code");
    target.searchParams.set("scope", "api read_user read_repository");
    target.searchParams.set("state", state);
    return target.toString();
}

export abstract class Gitlab {
    static async create(actor: Actor, request: Request, body: GitlabModel["createBody"]) {
        const url = normalizeGitlabUrl(body.url);
        const internalUrl = body.internalUrl?.trim() ? normalizeGitlabUrl(body.internalUrl) : null;
        const redirectUri = gitlabRedirectUri(request);
        const applicationId = body.applicationId.trim();

        const [createdProvider] = await db
            .insert(gitProvider)
            .values({
                name: body.name.trim(),
                type: "gitlab",
                shared: body.shared ?? false,
                organizationId: actor.organizationId,
                userId: actor.userId,
            })
            .returning();

        const [createdGitlab] = await db
            .insert(gitlab)
            .values({
                gitProviderId: createdProvider.id,
                url,
                internalUrl,
                applicationId,
                secret: encrypt(body.secret.trim()),
                webhookSecret: encrypt(crypto.randomBytes(24).toString("hex")),
                groupName: emptyToNull(body.groupName),
            })
            .returning();

        const state = signState<OAuthState>({
            providerId: createdProvider.id,
            organizationId: actor.organizationId,
            userId: actor.userId,
        });

        const isManager = await isOrganizationManager(actor);

        return {
            success: true,
            message: "GitLab provider created",
            data: {
                provider: toPublicGitProvider({ provider: createdProvider, github: null, gitlab: createdGitlab }, actor, isManager),
                authorizeUrl: buildAuthorizeUrl(url, applicationId, redirectUri, state),
            },
        };
    }

    static async update(actor: Actor, providerId: string, body: GitlabModel["updateBody"]) {
        const existing = await GitProvider.find(actor, providerId);
        await assertCanManage(actor, existing.provider.userId);

        if (existing.provider.type !== "gitlab" || !existing.gitlab) {
            throw new BadRequest("This provider is not a GitLab connection");
        }

        const [updatedProvider] = await db
            .update(gitProvider)
            .set({
                ...(body.name !== undefined && { name: body.name.trim() }),
                ...(body.shared !== undefined && { shared: body.shared }),
            })
            .where(eq(gitProvider.id, providerId))
            .returning();

        const [updatedGitlab] = await db
            .update(gitlab)
            .set({
                ...(body.url !== undefined && { url: normalizeGitlabUrl(body.url) }),
                ...(body.internalUrl !== undefined && {
                    internalUrl: body.internalUrl?.trim() ? normalizeGitlabUrl(body.internalUrl) : null,
                }),
                ...(body.applicationId !== undefined && { applicationId: body.applicationId.trim() }),
                ...(body.secret?.trim() && { secret: encrypt(body.secret.trim()) }),
                ...(body.groupName !== undefined && { groupName: emptyToNull(body.groupName) }),
            })
            .where(eq(gitlab.gitProviderId, providerId))
            .returning();

        return {
            success: true,
            message: "GitLab provider updated",
            data: toPublicGitProvider(
                { provider: updatedProvider, github: null, gitlab: updatedGitlab },
                actor,
                await isOrganizationManager(actor),
            ),
        };
    }

    static async getAuthorizeUrl(actor: Actor, request: Request, providerId: string) {
        const existing = await GitProvider.find(actor, providerId);
        await assertCanManage(actor, existing.provider.userId);

        if (existing.provider.type !== "gitlab" || !existing.gitlab?.applicationId) {
            throw new BadRequest("This provider is not a GitLab OAuth application");
        }

        const redirectUri = gitlabRedirectUri(request);
        const state = signState<OAuthState>({
            providerId: existing.provider.id,
            organizationId: actor.organizationId,
            userId: actor.userId,
        });

        return {
            success: true,
            message: "GitLab authorization URL generated",
            data: {
                authorizeUrl: buildAuthorizeUrl(existing.gitlab.url, existing.gitlab.applicationId, redirectUri, state),
            },
        };
    }

    static async handleCallback(request: Request, query: GitlabModel["callbackQuery"]): Promise<string> {
        if (query.error) {
            return settingsRedirect({ error: query.error_description || query.error });
        }

        if (!query.code || !query.state) {
            return settingsRedirect({ error: "Missing code or state from GitLab" });
        }

        let state: OAuthState;
        try {
            state = verifyState<OAuthState>(query.state);
        } catch {
            return settingsRedirect({ error: "Invalid or expired GitLab OAuth state" });
        }

        const [row] = await db.select().from(gitlab).where(eq(gitlab.gitProviderId, state.providerId)).limit(1);
        if (!row) {
            throw new NotFound("GitLab configuration not found");
        }

        try {
            const tokens = await exchangeGitlabToken(row, {
                grant_type: "authorization_code",
                code: query.code,
                redirect_uri: gitlabRedirectUri(request),
            });

            await db
                .update(gitlab)
                .set({
                    accessToken: encryptNullable(tokens.accessToken),
                    refreshToken: encryptNullable(tokens.refreshToken),
                    expiresAt: tokens.expiresAt,
                })
                .where(eq(gitlab.id, row.id));
        } catch (error) {
            const message = error instanceof Error ? error.message : "GitLab token exchange failed";
            return settingsRedirect({ error: message });
        }

        return settingsRedirect({ connected: "gitlab" });
    }
}
