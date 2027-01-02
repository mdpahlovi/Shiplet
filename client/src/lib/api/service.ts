import axios from '@/lib/axios'
import type { AxiosResponse } from './base'
import { apiPrefix } from './base'

export type ServiceKind = 'application' | 'database' | 'template'
export type ServiceOrigin = 'created' | 'imported'

export type Service = {
    id: string
    name: string
    description: string
    kind: ServiceKind
    origin: ServiceOrigin
    namespace: string
    releaseName: string
    projectId: string
    userId: string
    canManage: boolean
    createdAt: string
    updatedAt: string
}

export type ServiceListParams = {
    projectId?: string
    kind?: ServiceKind
    search?: string
    page?: number
    limit?: number
}

export type ServiceLogsParams = {
    podName: string
    container: string
    tail?: number
    sinceSeconds?: number
}

export type UpdateServicePayload = {
    name?: string
    description?: string
}

export type ServicePod = {
    name: string
    ready: {
        ready: number
        total: number
    }
    status: string
    restarts: number
    lastRestartAt: string | null
    createdAt: string | null
    ip: string | null
    node: string | null
    containers: string[]
    initContainers: string[]
}

export type ServicePort = {
    name: string | null
    port: number
    targetPort: number | string | null
    nodePort: number | null
    protocol: string
}

export type KubernetesService = {
    name: string
    type: string
    clusterIp: string | null
    externalIp: string | null
    ports: ServicePort[]
    createdAt: string | null
}

export type ServiceResource = {
    status: string
    pods: ServicePod[]
    services: KubernetesService[]
}

export const servicesApi = {
    list: (params?: ServiceListParams) => axios.get<AxiosResponse<Service[], 'meta'>>('/services', { params }),
    get: (namespace: string, release: string) =>
        axios.get<AxiosResponse<Service>>(`/projects/${encodeURIComponent(namespace)}/services/${encodeURIComponent(release)}`),
    update: (id: string, payload: UpdateServicePayload) => axios.put<AxiosResponse<Service>>(`/services/${id}`, payload),
    remove: (id: string) => axios.delete<{ success: boolean; message: string }>(`/services/${id}`),
    resource: (id: string) => axios.get<AxiosResponse<ServiceResource>>(`/services/${id}/resource`),
    restartPod: (id: string, podName: string) =>
        axios.post<AxiosResponse<undefined>>(`/services/${encodeURIComponent(id)}/pods/${encodeURIComponent(podName)}/restart`),
    logsStreamUrl: (id: string, params: ServiceLogsParams) => {
        const searchParams = new URLSearchParams({ podName: params.podName, container: params.container })
        if (params.tail !== undefined) searchParams.set('tail', String(params.tail))
        if (params.sinceSeconds !== undefined) searchParams.set('sinceSeconds', String(params.sinceSeconds))
        return `${apiPrefix}/services/${encodeURIComponent(id)}/logs?${searchParams.toString()}`
    },
}
