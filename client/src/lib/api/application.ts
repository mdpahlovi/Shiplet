import axios from '@/lib/axios'
import type { AxiosResponse } from './base'
import { apiPrefix } from './base'
import type { Service } from './service'

export type ServiceBuildTool = 'dockerfile' | 'railpack'
export type ServiceDeploymentStatus = 'running' | 'done' | 'error' | 'cancelled'
export type ServiceDeploymentTrigger = 'manual' | 'webhook'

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
    autoDeploy?: boolean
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

export type ApplicationDomain = {
    id: string
    host: string
    path: string
    port: number
    https: boolean
    stripPath: boolean
    createdAt: string
}

export type ApplicationDomainPayload = {
    host: string
    path: string
    port: number
    https: boolean
    stripPath: boolean
}

export const applicationsApi = {
    create: (payload: CreateApplicationPayload) => axios.post<AxiosResponse<Service>>('/applications', payload),
    get: (id: string) => axios.get<AxiosResponse<ApplicationConfig>>(`/applications/${id}`),
    update: (id: string, payload: UpdateApplicationPayload) => axios.put<AxiosResponse<ApplicationConfig>>(`/applications/${id}`, payload),
    getEnv: (id: string) => axios.get<AxiosResponse<ServiceEnvVar[]>>(`/applications/${id}/env`),
    updateEnv: (id: string, payload: UpdateEnvPayload) => axios.put<AxiosResponse<ServiceEnvVar[]>>(`/applications/${id}/env`, payload),
    domains: (id: string) => axios.get<AxiosResponse<ApplicationDomain[]>>(`/applications/${id}/domains`),
    createDomain: (id: string, payload: ApplicationDomainPayload) =>
        axios.post<AxiosResponse<ApplicationDomain>>(`/applications/${id}/domains`, payload),
    updateDomain: (id: string, domainId: string, payload: ApplicationDomainPayload) =>
        axios.put<AxiosResponse<ApplicationDomain>>(`/applications/${id}/domains/${domainId}`, payload),
    deleteDomain: (id: string, domainId: string) => axios.delete<AxiosResponse<void>>(`/applications/${id}/domains/${domainId}`),
    deploy: (id: string) => axios.post<AxiosResponse<ServiceDeployment>>(`/applications/${id}/deploy`),
    deployments: (id: string) => axios.get<AxiosResponse<ServiceDeployment[]>>(`/applications/${id}/deployments`),
    deployment: (id: string, deploymentId: string) =>
        axios.get<AxiosResponse<ServiceDeployment>>(`/applications/${id}/deployments/${deploymentId}`),
    cancelDeployment: (id: string, deploymentId: string) =>
        axios.post<AxiosResponse<ServiceDeployment>>(`/applications/${id}/deployments/${deploymentId}/cancel`),
    deleteDeployment: (id: string, deploymentId: string) =>
        axios.delete<AxiosResponse<void>>(`/applications/${id}/deployments/${deploymentId}`),
    deploymentLogsStreamUrl: (id: string, deploymentId: string, params?: DeploymentLogsParams) => {
        const searchParams = new URLSearchParams()
        if (params?.tail !== undefined) searchParams.set('tail', String(params.tail))
        const qs = searchParams.toString()
        return `${apiPrefix}/applications/${encodeURIComponent(id)}/deployments/${encodeURIComponent(deploymentId)}/logs${qs ? `?${qs}` : ''}`
    },
}
