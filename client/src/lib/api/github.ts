import axios from '@/lib/axios'
import type { AxiosResponse } from './base'

export type GithubManifestParams = {
    name: string
    organization?: string
    url?: string
    shared?: boolean
}

export type GithubManifestData = {
    actionUrl: string
    manifest: string
    state: string
}

export const githubApi = {
    manifest: async (params: GithubManifestParams) => await axios.get<AxiosResponse<GithubManifestData>>('/github/manifest', { params }),
    installUrl: async (id: string) => await axios.get<AxiosResponse<{ installUrl: string }>>(`/github/${id}/install`),
}

/** Submits a hidden POST form to GitHub to initiate the GitHub App manifest registration flow. */
export function submitGithubManifestForm({ actionUrl, manifest }: { actionUrl: string; manifest: string }) {
    const form = document.createElement('form')
    form.method = 'POST'
    form.action = actionUrl
    form.style.display = 'none'

    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = 'manifest'
    input.value = manifest
    form.appendChild(input)

    document.body.appendChild(form)
    form.submit()
}
