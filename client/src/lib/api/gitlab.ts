import axios from '@/lib/axios'
import type { AxiosResponse } from './base'
import { apiPrefix } from './base'
import type { GitProvider } from './git-provider'

export type CreateGitlabPayload = {
    name: string
    url?: string
    internalUrl?: string | null
    applicationId: string
    secret: string
    groupName?: string | null
    shared?: boolean
}

export type UpdateGitlabPayload = {
    name?: string
    url?: string
    internalUrl?: string | null
    applicationId?: string
    secret?: string
    groupName?: string | null
    shared?: boolean
}

export const gitlabCallbackUri = `${window.location.origin}${apiPrefix}/gitlab/callback`

export const gitlabApi = {
    create: async (payload: CreateGitlabPayload) =>
        await axios.post<AxiosResponse<{ provider: GitProvider; authorizeUrl: string }>>('/gitlab', payload),
    update: async (id: string, payload: UpdateGitlabPayload) => await axios.put<AxiosResponse<GitProvider>>(`/gitlab/${id}`, payload),
    authorizeUrl: async (id: string) => await axios.get<AxiosResponse<{ authorizeUrl: string }>>(`/gitlab/${id}/authorize`),
}
