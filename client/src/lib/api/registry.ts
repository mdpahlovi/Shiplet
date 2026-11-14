import axios from '@/lib/axios'
import type { AxiosResponse } from './base'

export type RegistryType = 'dockerhub' | 'ghcr' | 'gitlab' | 'custom'

export type Registry = {
    id: string
    name: string
    type: RegistryType
    url: string
    username: string
    imagePrefix: string | null
    shared: boolean
    userId: string
    canManage: boolean
    createdAt: string
    updatedAt: string
}

export type CreateRegistryPayload = {
    name: string
    type: RegistryType
    url: string
    username: string
    password: string
    imagePrefix?: string | null
    shared?: boolean
}

export type UpdateRegistryPayload = {
    name?: string
    type?: RegistryType
    url?: string
    username?: string
    password?: string
    imagePrefix?: string | null
    shared?: boolean
}

export type TestRegistryPayload = {
    type: RegistryType
    url: string
    username: string
    password: string
}

export type TestRegistryResult = {
    ok: boolean
    message: string
}

export const REGISTRY_TYPE_OPTIONS: { label: string; value: RegistryType; defaultUrl: string }[] = [
    { label: 'Docker Hub', value: 'dockerhub', defaultUrl: 'docker.io' },
    { label: 'GitHub Container Registry (GHCR)', value: 'ghcr', defaultUrl: 'ghcr.io' },
    { label: 'GitLab Container Registry', value: 'gitlab', defaultUrl: 'registry.gitlab.com' },
    { label: 'Custom OCI Registry', value: 'custom', defaultUrl: '' },
]

export const REGISTRY_TYPE_LABELS: Record<RegistryType, string> = {
    dockerhub: 'Docker Hub',
    ghcr: 'GHCR',
    gitlab: 'GitLab',
    custom: 'Custom',
}

export const registriesApi = {
    list: async () => await axios.get<AxiosResponse<Registry[]>>('/registries'),
    get: async (id: string) => await axios.get<AxiosResponse<Registry>>(`/registries/${id}`),
    create: async (payload: CreateRegistryPayload) => await axios.post<AxiosResponse<Registry>>('/registries', payload),
    update: async (id: string, payload: UpdateRegistryPayload) => await axios.put<AxiosResponse<Registry>>(`/registries/${id}`, payload),
    remove: async (id: string) => await axios.delete(`/registries/${id}`),
    test: async (payload: TestRegistryPayload) => await axios.post<AxiosResponse<TestRegistryResult>>('/registries/test', payload),
    testSaved: async (id: string) => await axios.post<AxiosResponse<TestRegistryResult>>(`/registries/${id}/test`),
}
