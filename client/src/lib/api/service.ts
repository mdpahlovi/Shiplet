import axios from '@/lib/axios'
import type { AxiosResponse } from './base'
import { apiPrefix } from './base'

export type ServiceKind = 'application' | 'database' | 'template'
export type ServiceOrigin = 'created' | 'imported'
export type ServiceDatabaseEngine = 'postgresql' | 'mysql' | 'mongodb' | 'redis'
export type ServiceBuildTool = 'dockerfile' | 'railpack'
export type ServiceDeploymentStatus = 'running' | 'done' | 'error' | 'cancelled'
export type ServiceDeploymentTrigger = 'manual' | 'webhook'

export type Service = {
    id: string
    name: string
    description: string
    kind: ServiceKind
    origin: ServiceOrigin
    releaseName: string
    chartSourceId: string | null
    projectId: string
    userId: string
    canManage: boolean
    createdAt: string
    updatedAt: string
}

export type ServiceListParams = {
    projectId: string
    kind?: ServiceKind
    search?: string
    page?: number
    limit?: number
}

export type ServiceLogsParams = {
    pod: string
    container?: string
    tail?: number
    sinceSeconds?: number
}

export type CreateApplicationPayload = {
    projectId: string
    name: string
    description?: string
    gitProviderId: string
    registryId: string
    repository: string
    branch: string
    buildPath: string
    buildTool: ServiceBuildTool
    dockerfilePath?: string
    port?: number
    autoDeploy?: boolean
    replica: number
}

export type UpdateApplicationPayload = {
    gitProviderId?: string
    registryId?: string
    repository?: string
    branch?: string
    buildPath?: string
    buildTool?: ServiceBuildTool
    dockerfilePath?: string
    port?: number
    autoDeploy?: boolean
}

export type CreateDatabaseCommonPayload = {
    projectId: string
    name: string
    replica: number
    description?: string
}

export type CreateDatabasePayload =
    | (CreateDatabaseCommonPayload & {
          engine: 'postgresql' | 'mysql' | 'mongodb'
          database: string
          username: string
          password: string
          rootPassword: string
      })
    | (CreateDatabaseCommonPayload & {
          engine: 'redis'
          password: string
      })

export type UpdateServicePayload = {
    name?: string
    description?: string
}

export type DatabaseConnection = {
    engine: ServiceDatabaseEngine
    host: string
    readHost: string | null
    port: number
    replicaSet: string | null
    database: string | null
    username: string | null
    password: string
    rootPassword: string | null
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

export type ServiceResource = {
    pods: ServicePod[]
}

export const servicesApi = {
    list: (params: ServiceListParams) => axios.get<AxiosResponse<Service[], 'meta'>>('/services', { params }),
    get: (id: string) => axios.get<AxiosResponse<Service>>(`/services/${id}`),
    connection: (id: string) => axios.get<AxiosResponse<DatabaseConnection>>(`/services/${id}/connection`),
    resource: (id: string) => axios.get<AxiosResponse<ServiceResource>>(`/services/${id}/resource`),
    logsStreamUrl: (id: string, params: ServiceLogsParams) => {
        const searchParams = new URLSearchParams({ pod: params.pod })
        if (params.container) searchParams.set('container', params.container)
        if (params.tail !== undefined) searchParams.set('tail', String(params.tail))
        if (params.sinceSeconds !== undefined) searchParams.set('sinceSeconds', String(params.sinceSeconds))
        return `${apiPrefix}/services/${encodeURIComponent(id)}/logs?${searchParams.toString()}`
    },
    createApplication: (payload: CreateApplicationPayload) => axios.post<AxiosResponse<Service>>('/services/application', payload),
    createDatabase: (payload: CreateDatabasePayload) => axios.post<AxiosResponse<Service>>('/services/database', payload),
    update: (id: string, payload: UpdateServicePayload) => axios.put<AxiosResponse<Service>>(`/services/${id}`, payload),
    remove: (id: string) => axios.delete<{ success: boolean; message: string }>(`/services/${id}`),
}
