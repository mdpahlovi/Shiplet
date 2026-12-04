import { BadRequest } from "../../lib/errors";
import type { GitProviderModel } from "./model";

export type GitProviderType = GitProviderModel["gitProviderType"];
export type RepositoryItem = GitProviderModel["repository"];
export type BranchItem = GitProviderModel["branch"];

export type CommitInfo = {
    sha: string;
    message: string;
};

export type CloneAuth = {
    cloneUrl: string;
    username: string;
    token: string;
};

export interface GitClient {
    listRepositories(providerId: string): Promise<RepositoryItem[]>;
    listBranches(providerId: string, repo: string): Promise<BranchItem[]>;
    getCommitInfo(providerId: string, repo: string, branch: string): Promise<CommitInfo>;
    getCloneAuth(providerId: string, repo: string): Promise<CloneAuth>;
}

const clients = new Map<GitProviderType, GitClient>();

export function registerGitClient(type: GitProviderType, client: GitClient) {
    clients.set(type, client);
}

export function getGitClient(type: GitProviderType): GitClient {
    const client = clients.get(type);
    if (!client) throw new BadRequest(`Git provider type "${type}" is not configured`);
    return client;
}
