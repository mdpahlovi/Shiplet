import axios from '@/lib/axios'
import type { AxiosResponse } from './base'
import type { ServiceKind } from './service'

export type ProjectService = {
    id: string
    name: string
    kind: ServiceKind
    releaseName: string
}

export type ProjectOrigin = 'created' | 'imported'

export type Project = {
    id: string
    name: string
    description: string
    namespace: string
    origin: ProjectOrigin
    status: string
    userId: string
    services: ProjectService[]
    canManage: boolean
    createdAt: string
    updatedAt: string
}

export type AvailableNamespace = {
    name: string
    status: string
    createdAt: string
}

export type ProjectListParams = {
    search?: string
    page?: number
    limit?: number
}

export type CreateProjectPayload = {
    name: string
    description?: string
    namespace?: string
}

export type ImportProjectPayload = {
    namespace: string
    name?: string
    description?: string
}

export type UpdateProjectPayload = {
    name?: string
    description?: string
}

export const projectsApi = {
    list: (params?: ProjectListParams) => axios.get<AxiosResponse<Project[], 'meta'>>('/projects', { params }),
    get: (namespace: string) => axios.get<AxiosResponse<Project>>(`/projects/${encodeURIComponent(namespace)}`),
    create: (payload: CreateProjectPayload) => axios.post<AxiosResponse<Project>>('/projects', payload),
    update: (id: string, payload: UpdateProjectPayload) => axios.put<AxiosResponse<Project>>(`/projects/${id}`, payload),
    remove: (id: string) => axios.delete<{ success: boolean; message: string }>(`/projects/${id}`),
    availableNamespaces: () => axios.get<AxiosResponse<AvailableNamespace[]>>('/projects/namespaces'),
    importNamespace: (payload: ImportProjectPayload) => axios.post<AxiosResponse<Project>>('/projects/import', payload),
}
