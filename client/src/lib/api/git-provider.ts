import axios from '@/lib/axios'
import type { AxiosResponse } from './base'

export type GitProviderType = 'github' | 'gitlab'

export type GithubDetails = {
    id: string
    appName: string | null
    appSlug: string | null
    appId: number | null
    installationId: string | null
    url: string
    installed: boolean
}

export type GitlabDetails = {
    id: string
    url: string
    internalUrl: string | null
    applicationId: string | null
    groupName: string | null
    expiresAt: number | null
    connected: boolean
    expired: boolean
}

export type GitProvider = {
    id: string
    name: string
    type: GitProviderType
    shared: boolean
    userId: string
    canManage: boolean
    createdAt: string
    updatedAt: string
    github: GithubDetails | null
    gitlab: GitlabDetails | null
}

export type GitRepository = {
    id: string
    name: string
    fullName: string
    defaultBranch: string
    private: boolean
    htmlUrl: string
    cloneUrl: string
}

export type GitBranch = {
    name: string
    commitSha: string
    protected: boolean
}

export type UpdateGitProviderPayload = {
    name?: string
    shared?: boolean
}

export const GIT_PROVIDER_TYPE_LABELS: Record<GitProviderType, string> = {
    github: 'GitHub',
    gitlab: 'GitLab',
}

export const gitProvidersApi = {
    list: async () => await axios.get<AxiosResponse<GitProvider[]>>('/git-providers'),
    get: async (id: string) => await axios.get<AxiosResponse<GitProvider>>(`/git-providers/${id}`),
    update: async (id: string, payload: UpdateGitProviderPayload) =>
        await axios.put<AxiosResponse<GitProvider>>(`/git-providers/${id}`, payload),
    remove: async (id: string) => await axios.delete(`/git-providers/${id}`),
    repositories: async (id: string) => await axios.get<AxiosResponse<GitRepository[]>>(`/git-providers/${id}/repositories`),
    branches: async (id: string, repo: string) =>
        await axios.get<AxiosResponse<GitBranch[]>>(`/git-providers/${id}/branches`, { params: { repo } }),
}
