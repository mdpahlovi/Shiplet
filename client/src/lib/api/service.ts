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

export type DeploymentLogsParams = {
    tail?: number
}

export type ApplicationConfig = {
    id: string
    serviceId: string
    gitProviderId: string
    repository: string
    branch: string
    buildPath: string
    buildTool: ServiceBuildTool
    dockerfilePath: string
    port: number
    autoDeploy: boolean
    createdAt: string
    updatedAt: string
}

export type ServiceDeployment = {
    id: string
    applicationId: string
    title: string
    repository: string
    branch: string
    commit: string
    jobName: string | null
    logs: string | null
    status: ServiceDeploymentStatus
    trigger: ServiceDeploymentTrigger
    startedAt: string
    finishedAt: string | null
    createdAt: string
}

export type CreateApplicationPayload = {
    projectId: string
    name: string
    description?: string
    gitProviderId: string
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
    repository?: string
    branch?: string
    buildPath?: string
    buildTool?: ServiceBuildTool
    dockerfilePath?: string
    autoDeploy?: boolean
}

export type ServiceEnvVar = {
    key: string
    value: string
}

export type UpdateEnvPayload = {
    values: ServiceEnvVar[]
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

export type DatabaseConfig = {
    engine: ServiceDatabaseEngine
    host: string
    readHost: string | null
    port: number
    replicaSet: string | null
    database: string | null
    username: string | null
    password: string
    rootPassword: string | null
    backupEnabled: boolean
    backupCron: string
    backupRetention: number
    s3BackupId: string | null
}

export type UpdateDatabaseBackupPayload = {
    backupEnabled: boolean
    backupCron: string
    backupRetention: number
    s3BackupId: string | null
}

export type DatabaseBackupSnapshot = {
    id: string
    filename: string
    status: 'running' | 'success' | 'failed'
    sizeBytes: number
    createdAt: string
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
    getApplication: (id: string) => axios.get<AxiosResponse<ApplicationConfig>>(`/services/${id}/application`),
    updateApplication: (id: string, payload: UpdateApplicationPayload) =>
        axios.put<AxiosResponse<ApplicationConfig>>(`/services/${id}/application`, payload),
    getEnv: (id: string) => axios.get<AxiosResponse<ServiceEnvVar[]>>(`/services/${id}/env`),
    updateEnv: (id: string, payload: UpdateEnvPayload) => axios.put<AxiosResponse<ServiceEnvVar[]>>(`/services/${id}/env`, payload),
    deploy: (id: string) => axios.post<AxiosResponse<ServiceDeployment>>(`/services/${id}/deploy`),
    deployments: (id: string) => axios.get<AxiosResponse<ServiceDeployment[]>>(`/services/${id}/deployments`),
    deployment: (id: string, deploymentId: string) =>
        axios.get<AxiosResponse<ServiceDeployment>>(`/services/${id}/deployments/${deploymentId}`),
    cancelDeployment: (id: string, deploymentId: string) =>
        axios.post<AxiosResponse<ServiceDeployment>>(`/services/${id}/deployments/${deploymentId}/cancel`),
    deploymentLogsStreamUrl: (id: string, deploymentId: string, params?: DeploymentLogsParams) => {
        const searchParams = new URLSearchParams()
        if (params?.tail !== undefined) searchParams.set('tail', String(params.tail))
        const qs = searchParams.toString()
        return `${apiPrefix}/services/${encodeURIComponent(id)}/deployments/${encodeURIComponent(deploymentId)}/logs${qs ? `?${qs}` : ''}`
    },
    getDatabase: (id: string) => axios.get<AxiosResponse<DatabaseConfig>>(`/services/${id}/database`),
    updateBackup: (id: string, payload: UpdateDatabaseBackupPayload) =>
        axios.put<AxiosResponse<DatabaseConfig>>(`/services/${id}/backup`, payload),
    backups: (id: string) => axios.get<AxiosResponse<DatabaseBackupSnapshot[]>>(`/services/${id}/backups`),
    triggerBackup: (id: string) => axios.post<AxiosResponse<DatabaseBackupSnapshot>>(`/services/${id}/backups`),
    deleteBackup: (id: string, backupId: string) =>
        axios.delete<{ success: boolean; message: string }>(`/services/${id}/backups/${encodeURIComponent(backupId)}`),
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
