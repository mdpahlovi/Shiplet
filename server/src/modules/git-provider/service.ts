import { and, desc, eq } from "drizzle-orm";
import { db } from "../../database";
import { gitProvider, github, gitlab } from "../../database/schema";
import { assertCanManage, isOrganizationManager, visibleTo, type Actor } from "../../lib/access";
import { NotFound } from "../../lib/errors";
import { getGitClient } from "./client";
import type { GitProviderModel } from "./model";

type GitProviderRow = typeof gitProvider.$inferSelect;
type GithubRow = typeof github.$inferSelect;
type GitlabRow = typeof gitlab.$inferSelect;

export type JoinedGitProvider = {
    provider: GitProviderRow;
    github: GithubRow | null;
    gitlab: GitlabRow | null;
};

/** Converts joined DB rows into a public, secret-free response object. */
export function toPublicGitProvider(
    row: JoinedGitProvider,
    actor: Actor,
    isManager: boolean,
): GitProviderModel["gitProvider"] {
    const { provider, github: gh, gitlab: gl } = row;
    const nowSeconds = Math.floor(Date.now() / 1000);

    return {
        id: provider.id,
        name: provider.name,
        type: provider.type,
        shared: provider.shared,
        userId: provider.userId,
        canManage: isManager || provider.userId === actor.userId,
        createdAt: provider.createdAt,
        updatedAt: provider.updatedAt,
        github: gh
            ? {
                  id: gh.id,
                  appName: gh.appName,
                  appSlug: gh.appSlug,
                  appId: gh.appId,
                  installationId: gh.installationId,
                  url: gh.url,
                  installed: Boolean(gh.installationId && gh.appId && gh.privateKey),
              }
            : null,
        gitlab: gl
            ? {
                  id: gl.id,
                  url: gl.url,
                  internalUrl: gl.internalUrl,
                  applicationId: gl.applicationId,
                  redirectUri: gl.redirectUri,
                  groupName: gl.groupName,
                  expiresAt: gl.expiresAt,
                  connected: Boolean(gl.accessToken),
                  expired: Boolean(gl.accessToken && gl.expiresAt && gl.expiresAt <= nowSeconds && !gl.refreshToken),
              }
            : null,
    };
}

export abstract class GitProvider {
    static async find(actor: Actor, id: string): Promise<JoinedGitProvider> {
        const [row] = await db
            .select({
                provider: gitProvider,
                github,
                gitlab,
            })
            .from(gitProvider)
            .leftJoin(github, eq(github.gitProviderId, gitProvider.id))
            .leftJoin(gitlab, eq(gitlab.gitProviderId, gitProvider.id))
            .where(and(eq(gitProvider.id, id), visibleTo(gitProvider, actor)))
            .limit(1);

        if (!row) throw new NotFound("Git provider not found");
        return row;
    }

    static async list(actor: Actor) {
        const [rows, isManager] = await Promise.all([
            db
                .select({
                    provider: gitProvider,
                    github,
                    gitlab,
                })
                .from(gitProvider)
                .leftJoin(github, eq(github.gitProviderId, gitProvider.id))
                .leftJoin(gitlab, eq(gitlab.gitProviderId, gitProvider.id))
                .where(visibleTo(gitProvider, actor))
                .orderBy(desc(gitProvider.createdAt)),
            isOrganizationManager(actor),
        ]);

        return {
            success: true,
            message: "Git providers retrieved successfully",
            data: rows.map((row) => toPublicGitProvider(row, actor, isManager)),
        };
    }

    static async get(actor: Actor, id: string) {
        const [row, isManager] = await Promise.all([GitProvider.find(actor, id), isOrganizationManager(actor)]);
        return {
            success: true,
            message: "Git provider retrieved successfully",
            data: toPublicGitProvider(row, actor, isManager),
        };
    }

    static async update(actor: Actor, id: string, body: GitProviderModel["updateBody"]) {
        const existing = await GitProvider.find(actor, id);
        await assertCanManage(actor, existing.provider.userId);

        const [updated] = await db
            .update(gitProvider)
            .set({
                ...(body.name !== undefined && { name: body.name.trim() }),
                ...(body.shared !== undefined && { shared: body.shared }),
            })
            .where(eq(gitProvider.id, id))
            .returning();

        return {
            success: true,
            message: "Git provider updated successfully",
            data: toPublicGitProvider(
                { provider: updated, github: existing.github, gitlab: existing.gitlab },
                actor,
                await isOrganizationManager(actor),
            ),
        };
    }

    static async remove(actor: Actor, id: string) {
        const existing = await GitProvider.find(actor, id);
        await assertCanManage(actor, existing.provider.userId);

        await db.delete(gitProvider).where(eq(gitProvider.id, id));

        return {
            success: true,
            message: "Git provider deleted successfully",
        };
    }

    static async repositories(actor: Actor, id: string) {
        const existing = await GitProvider.find(actor, id);
        const client = getGitClient(existing.provider.type);
        const data = await client.listRepositories(existing.provider.id);

        return {
            success: true,
            message: "Repositories retrieved successfully",
            data,
        };
    }

    static async branches(actor: Actor, id: string, repo: string) {
        const existing = await GitProvider.find(actor, id);
        const client = getGitClient(existing.provider.type);
        const data = await client.listBranches(existing.provider.id, repo);

        return {
            success: true,
            message: "Branches retrieved successfully",
            data,
        };
    }
}
