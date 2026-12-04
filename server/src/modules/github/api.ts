import { eq } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../../database";
import { github } from "../../database/schema";
import { decryptNullable } from "../../lib/crypto";
import { BadRequest, NotFound } from "../../lib/errors";
import {
    registerGitClient,
    type BranchItem,
    type CloneAuth,
    type CommitInfo,
    type GitClient,
    type RepositoryItem,
} from "../git-provider/client";

type GithubRow = typeof github.$inferSelect;

const TIMEOUT_MS = 15_000;
const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

export function normalizeGithubUrl(rawUrl?: string | null): string {
    const trimmed = (rawUrl || "https://github.com").trim().replace(/\/+$/, "");
    let parsed: URL;
    try {
        parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    } catch {
        throw new BadRequest("Invalid GitHub URL");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new BadRequest("Invalid GitHub URL protocol");
    }
    return `${parsed.protocol}//${parsed.host}`;
}

export function githubApiBase(baseUrl: string): string {
    const normalized = normalizeGithubUrl(baseUrl);
    const host = new URL(normalized).hostname.toLowerCase();
    if (host === "github.com" || host === "www.github.com") {
        return "https://api.github.com";
    }
    return `${normalized}/api/v3`;
}

/** Signs a short-lived RS256 JWT for authenticating as a GitHub App. */
export function createGithubAppJwt(appId: number, privateKeyPem: string, nowSeconds = Math.floor(Date.now() / 1000)): string {
    const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const payload = b64url(
        JSON.stringify({
            iat: nowSeconds - 60,
            exp: nowSeconds + 9 * 60,
            iss: String(appId),
        }),
    );
    const signingInput = `${header}.${payload}`;
    const normalizedPem = privateKeyPem.replace(/\\n/g, "\n");
    const signature = crypto.sign("RSA-SHA256", Buffer.from(signingInput), normalizedPem).toString("base64url");
    return `${signingInput}.${signature}`;
}

/** Verifies GitHub's `X-Hub-Signature-256` (`sha256=<hex>`) header against the raw request body. */
export function verifyGithubWebhookSignature(rawBody: string, signatureHeader: string | null | undefined, secret: string): boolean {
    if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
    const expected = Buffer.from(`sha256=${crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`);
    const actual = Buffer.from(signatureHeader);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

const tokenCache = new Map<string, { token: string; expiresAtMs: number }>();

export function clearGithubTokenCache() {
    tokenCache.clear();
}

export async function getInstallationToken(row: GithubRow): Promise<string> {
    if (!row.appId || !row.privateKey || !row.installationId) {
        throw new BadRequest("GitHub App is not installed yet");
    }

    const cached = tokenCache.get(row.id);
    if (cached && cached.expiresAtMs - 60_000 > Date.now()) {
        return cached.token;
    }

    const privateKey = decryptNullable(row.privateKey);
    if (!privateKey) throw new BadRequest("GitHub App private key is missing");

    const jwt = createGithubAppJwt(row.appId, privateKey);
    const apiBase = githubApiBase(row.url);

    const res = await fetch(`${apiBase}/app/installations/${encodeURIComponent(row.installationId)}/access_tokens`, {
        method: "POST",
        headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${jwt}`,
            "User-Agent": "Shiplet",
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!res.ok) {
        throw new BadRequest(`Failed to obtain GitHub installation token (HTTP ${res.status})`);
    }

    const data = await res.json();
    tokenCache.set(row.id, {
        token: data.token,
        expiresAtMs: new Date(data.expires_at).getTime(),
    });

    return data.token;
}

async function loadGithubByProviderId(providerId: string): Promise<GithubRow> {
    const [row] = await db.select().from(github).where(eq(github.gitProviderId, providerId)).limit(1);
    if (!row) throw new NotFound("GitHub configuration not found");
    return row;
}

type GithubRepoPayload = {
    id: number;
    name: string;
    full_name: string;
    default_branch: string;
    private: boolean;
    html_url: string;
    clone_url: string;
};

type GithubBranchPayload = {
    name: string;
    commit: { sha: string };
    protected: boolean;
};

export const githubClient: GitClient = {
    async listRepositories(providerId: string): Promise<RepositoryItem[]> {
        const row = await loadGithubByProviderId(providerId);
        const token = await getInstallationToken(row);
        const apiBase = githubApiBase(row.url);

        const res = await fetch(`${apiBase}/installation/repositories?per_page=100`, {
            headers: {
                Accept: "application/vnd.github+json",
                Authorization: `Bearer ${token}`,
                "User-Agent": "Shiplet",
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        if (!res.ok) {
            throw new BadRequest(`GitHub API error while listing repositories (HTTP ${res.status})`);
        }

        const payload = (await res.json()) as { repositories?: GithubRepoPayload[] };
        return (payload.repositories ?? []).map((repo) => ({
            id: String(repo.id),
            name: repo.name,
            fullName: repo.full_name,
            defaultBranch: repo.default_branch || "main",
            private: repo.private,
            htmlUrl: repo.html_url,
            cloneUrl: repo.clone_url,
        }));
    },

    async listBranches(providerId: string, repo: string): Promise<BranchItem[]> {
        const cleaned = repo.trim().replace(/^\/+|\/+$/g, "");
        if (!/^[^/\s]+\/[^/\s]+$/.test(cleaned)) {
            throw new BadRequest("Repository must be in owner/repo format");
        }

        const row = await loadGithubByProviderId(providerId);
        const token = await getInstallationToken(row);
        const apiBase = githubApiBase(row.url);

        const res = await fetch(`${apiBase}/repos/${cleaned}/branches?per_page=100`, {
            headers: {
                Accept: "application/vnd.github+json",
                Authorization: `Bearer ${token}`,
                "User-Agent": "Shiplet",
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        if (!res.ok) {
            throw new BadRequest(`GitHub API error while listing branches (HTTP ${res.status})`);
        }

        const branches = (await res.json()) as GithubBranchPayload[];
        return branches.map((b) => ({
            name: b.name,
            commitSha: b.commit.sha,
            protected: Boolean(b.protected),
        }));
    },

    async getCommitInfo(providerId: string, repo: string, branch: string): Promise<CommitInfo> {
        const cleaned = repo.trim().replace(/^\/+|\/+$/g, "");
        if (!/^[^/\s]+\/[^/\s]+$/.test(cleaned)) {
            throw new BadRequest("Repository must be in owner/repo format");
        }

        const row = await loadGithubByProviderId(providerId);
        const token = await getInstallationToken(row);
        const apiBase = githubApiBase(row.url);

        const res = await fetch(`${apiBase}/repos/${cleaned}/commits/${encodeURIComponent(branch)}`, {
            headers: {
                Accept: "application/vnd.github+json",
                Authorization: `Bearer ${token}`,
                "User-Agent": "Shiplet",
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        if (!res.ok) {
            throw new BadRequest(`GitHub API error while fetching latest commit (HTTP ${res.status})`);
        }

        const data = await res.json();
        return {
            sha: data.sha,
            message: (data.commit?.message ?? "").split("\n")[0] || "Manual deployment",
        };
    },

    async getCloneAuth(providerId: string, repo: string): Promise<CloneAuth> {
        const cleaned = repo.trim().replace(/^\/+|\/+$/g, "");
        if (!/^[^/\s]+\/[^/\s]+$/.test(cleaned)) {
            throw new BadRequest("Repository must be in owner/repo format");
        }

        const row = await loadGithubByProviderId(providerId);
        const token = await getInstallationToken(row);
        const baseUrl = normalizeGithubUrl(row.url);

        return {
            cloneUrl: `${baseUrl}/${cleaned}.git`,
            username: "x-access-token",
            token,
        };
    },
};

registerGitClient("github", githubClient);
