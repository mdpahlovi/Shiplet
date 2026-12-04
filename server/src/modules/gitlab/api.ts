import { eq } from "drizzle-orm";
import { db } from "../../database";
import { gitlab } from "../../database/schema";
import { decryptNullable, encryptNullable } from "../../lib/crypto";
import { BadRequest, NotFound } from "../../lib/errors";
import { requestUrl } from "../../lib/url";
import {
    registerGitClient,
    type BranchItem,
    type CloneAuth,
    type CommitInfo,
    type GitClient,
    type RepositoryItem,
} from "../git-provider/client";

type GitlabRow = typeof gitlab.$inferSelect;

const TIMEOUT_MS = 15_000;

export function normalizeGitlabUrl(rawUrl?: string | null): string {
    const trimmed = (rawUrl || "https://gitlab.com").trim().replace(/\/+$/, "");
    let parsed: URL;
    try {
        parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    } catch {
        throw new BadRequest("Invalid GitLab URL");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new BadRequest("Invalid GitLab URL protocol");
    }
    return `${parsed.protocol}//${parsed.host}`;
}

export function gitlabBase(row: Pick<GitlabRow, "url" | "internalUrl">): string {
    return normalizeGitlabUrl(row.internalUrl || row.url);
}

export const gitlabRedirectUri = (request: Request) => `${requestUrl(request)}/api/gitlab/callback`;

type GitlabTokenParams =
    | { grant_type: "authorization_code"; code: string; redirect_uri: string }
    | { grant_type: "refresh_token"; refresh_token: string };

type TokenPayload = {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    created_at?: number;
};

/** Exchanges an authorization code or refresh token against the GitLab OAuth token endpoint. */
export async function exchangeGitlabToken(
    row: Pick<GitlabRow, "url" | "internalUrl" | "applicationId" | "secret">,
    params: GitlabTokenParams,
): Promise<{ accessToken: string; refreshToken: string | null; expiresAt: number | null }> {
    const clientSecret = decryptNullable(row.secret);
    if (!row.applicationId || !clientSecret) {
        throw new BadRequest("GitLab application credentials are incomplete");
    }

    const base = gitlabBase(row);
    const body = new URLSearchParams({
        client_id: row.applicationId,
        client_secret: clientSecret,
        ...params,
    });

    const res = await fetch(`${base}/oauth/token`, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
        },
        body: body.toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!res.ok) {
        throw new BadRequest(`GitLab OAuth token exchange failed (HTTP ${res.status})`);
    }

    const data = (await res.json()) as TokenPayload;
    if (!data.access_token) {
        throw new BadRequest("GitLab did not return an access token");
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiresAt = data.expires_in ? (data.created_at ?? nowSeconds) + data.expires_in : null;

    return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? null,
        expiresAt,
    };
}

/** Returns a valid GitLab access token, automatically refreshing and persisting new tokens when expired. */
export async function getValidGitlabToken(row: GitlabRow): Promise<string> {
    const accessToken = decryptNullable(row.accessToken);
    if (!accessToken) {
        throw new BadRequest("GitLab account is not authorized yet");
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!row.expiresAt || row.expiresAt - 60 > nowSeconds) {
        return accessToken;
    }

    const refreshToken = decryptNullable(row.refreshToken);
    if (!refreshToken) {
        throw new BadRequest("GitLab access token has expired; please reconnect");
    }

    const refreshed = await exchangeGitlabToken(row, {
        grant_type: "refresh_token",
        refresh_token: refreshToken,
    });

    await db
        .update(gitlab)
        .set({
            accessToken: encryptNullable(refreshed.accessToken),
            refreshToken: encryptNullable(refreshed.refreshToken ?? refreshToken),
            expiresAt: refreshed.expiresAt,
        })
        .where(eq(gitlab.id, row.id));

    return refreshed.accessToken;
}

async function loadGitlabByProviderId(providerId: string): Promise<GitlabRow> {
    const [row] = await db.select().from(gitlab).where(eq(gitlab.gitProviderId, providerId)).limit(1);
    if (!row) throw new NotFound("GitLab configuration not found");
    return row;
}

type GitlabProjectPayload = {
    id: number;
    name: string;
    path_with_namespace: string;
    default_branch?: string | null;
    visibility?: string;
    web_url: string;
    http_url_to_repo: string;
};

type GitlabBranchPayload = {
    name: string;
    commit: { id: string };
    protected?: boolean;
};

export const gitlabClient: GitClient = {
    async listRepositories(providerId: string): Promise<RepositoryItem[]> {
        const row = await loadGitlabByProviderId(providerId);
        const token = await getValidGitlabToken(row);
        const apiBase = `${gitlabBase(row)}/api/v4`;

        const group = row.groupName?.trim().replace(/^\/+|\/+$/g, "");
        const endpoint = group
            ? `${apiBase}/groups/${encodeURIComponent(group)}/projects?include_subgroups=true&per_page=100&simple=true`
            : `${apiBase}/projects?membership=true&per_page=100&simple=true`;

        const res = await fetch(endpoint, {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        if (!res.ok) {
            throw new BadRequest(`GitLab API error while listing projects (HTTP ${res.status})`);
        }

        const projects = (await res.json()) as GitlabProjectPayload[];
        return projects.map((proj) => ({
            id: String(proj.id),
            name: proj.name,
            fullName: proj.path_with_namespace,
            defaultBranch: proj.default_branch || "main",
            private: proj.visibility !== "public",
            htmlUrl: proj.web_url,
            cloneUrl: proj.http_url_to_repo,
        }));
    },

    async listBranches(providerId: string, repo: string): Promise<BranchItem[]> {
        const cleaned = repo.trim().replace(/^\/+|\/+$/g, "");
        if (!cleaned) throw new BadRequest("Repository path or ID is required");

        const row = await loadGitlabByProviderId(providerId);
        const token = await getValidGitlabToken(row);
        const apiBase = `${gitlabBase(row)}/api/v4`;

        const res = await fetch(`${apiBase}/projects/${encodeURIComponent(cleaned)}/repository/branches?per_page=100`, {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        if (!res.ok) {
            throw new BadRequest(`GitLab API error while listing branches (HTTP ${res.status})`);
        }

        const branches = (await res.json()) as GitlabBranchPayload[];
        return branches.map((b) => ({
            name: b.name,
            commitSha: b.commit.id,
            protected: Boolean(b.protected),
        }));
    },

    async getCommitInfo(providerId: string, repo: string, branch: string): Promise<CommitInfo> {
        const cleaned = repo.trim().replace(/^\/+|\/+$/g, "");
        if (!cleaned) throw new BadRequest("Repository path or ID is required");

        const row = await loadGitlabByProviderId(providerId);
        const token = await getValidGitlabToken(row);
        const apiBase = `${gitlabBase(row)}/api/v4`;

        const res = await fetch(`${apiBase}/projects/${encodeURIComponent(cleaned)}/repository/branches/${encodeURIComponent(branch)}`, {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        if (!res.ok) {
            throw new BadRequest(`GitLab API error while fetching latest commit (HTTP ${res.status})`);
        }

        const data = await res.json();
        return {
            sha: data.commit.id,
            message: (data.commit.title || data.commit.message || "").split("\n")[0] || "Manual deployment",
        };
    },

    async getCloneAuth(providerId: string, repo: string): Promise<CloneAuth> {
        const cleaned = repo.trim().replace(/^\/+|\/+$/g, "");
        if (!cleaned) throw new BadRequest("Repository path or ID is required");

        const row = await loadGitlabByProviderId(providerId);
        const token = await getValidGitlabToken(row);

        return {
            cloneUrl: `${gitlabBase(row)}/${cleaned}.git`,
            username: "oauth2",
            token,
        };
    },
};

registerGitClient("gitlab", gitlabClient);
