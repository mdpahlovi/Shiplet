// NOTE: This is only for static/mock data shown in the UI.

import type { AxiosResponse } from '@/lib/api'
import { apiPrefix } from '@/lib/api'
import { mockAdapter } from '@/lib/mock'
import axios from 'axios'
import type {
    Backup,
    BuildType,
    DashboardOverview,
    DatabaseEngine,
    Deployment,
    DeploymentDetail,
    Destination,
    Domain,
    LogLine,
    MetricPoint,
    MockProject,
    MockService,
    MockServiceKind,
    MockSshKey,
    NotificationChannel,
    ProjectSummary,
    MockServer,
    ServiceSummary,
    SourceType,
    Template,
} from './types'

const baseAxios = axios.create({
    baseURL: apiPrefix,
    withCredentials: true,
    adapter: mockAdapter,
})

baseAxios.interceptors.response.use(
    function (res) {
        return res
    },
    function (error) {
        const status = error?.response?.status || 500
        const message = error?.response?.data?.message || error?.message || 'Something went wrong...'

        return Promise.reject({ status, message })
    },
)

async function unwrap<T>(promise: Promise<{ data: AxiosResponse<T> }>): Promise<T> {
    const res = await promise
    return res.data.data
}

export type MockCreateServicePayload = {
    name: string
    appName?: string
    description?: string
    kind: MockServiceKind
    serverId?: string
    sourceType?: SourceType
    repository?: string
    branch?: string
    image?: string
    buildType?: BuildType
    engine?: DatabaseEngine
    version?: string
    databaseUser?: string
    databasePassword?: string
}

export const api = {
    dashboard: {
        overview: () => unwrap<DashboardOverview>(baseAxios.get('/dashboard')),
    },
    projects: {
        list: () => unwrap<ProjectSummary[]>(baseAxios.get('/projects')),
        get: (id: string) => unwrap<ProjectSummary>(baseAxios.get(`/projects/${id}`)),
        create: (payload: { name: string; description?: string }) => unwrap<ProjectSummary>(baseAxios.post('/projects', payload)),
        update: (id: string, payload: Partial<MockProject>) => unwrap<ProjectSummary>(baseAxios.patch(`/projects/${id}`, payload)),
        remove: (id: string) => unwrap<null>(baseAxios.delete(`/projects/${id}`)),
        createService: (projectId: string, payload: MockCreateServicePayload) =>
            unwrap<MockService>(baseAxios.post(`/projects/${projectId}/services`, payload)),
    },
    services: {
        list: () => unwrap<ServiceSummary[]>(baseAxios.get('/services')),
        get: (id: string) => unwrap<MockService>(baseAxios.get(`/services/${id}`)),
        update: (id: string, payload: Record<string, unknown>) => unwrap<MockService>(baseAxios.patch(`/services/${id}`, payload)),
        remove: (id: string) => unwrap<null>(baseAxios.delete(`/services/${id}`)),
        deploy: (id: string) => unwrap<Deployment>(baseAxios.post(`/services/${id}/actions/deploy`)),
        start: (id: string) => unwrap<MockService>(baseAxios.post(`/services/${id}/actions/start`)),
        stop: (id: string) => unwrap<MockService>(baseAxios.post(`/services/${id}/actions/stop`)),
        restart: (id: string) => unwrap<MockService>(baseAxios.post(`/services/${id}/actions/restart`)),
        deployments: (id: string) => unwrap<Deployment[]>(baseAxios.get(`/services/${id}/deployments`)),
        logs: (id: string, limit = 150) => unwrap<LogLine[]>(baseAxios.get(`/services/${id}/logs`, { params: { limit } })),
        addDomain: (id: string, payload: Partial<Domain>) => unwrap<Domain>(baseAxios.post(`/services/${id}/domains`, payload)),
        updateDomain: (id: string, domainId: string, payload: Partial<Domain>) =>
            unwrap<Domain>(baseAxios.patch(`/services/${id}/domains/${domainId}`, payload)),
        removeDomain: (id: string, domainId: string) => unwrap<null>(baseAxios.delete(`/services/${id}/domains/${domainId}`)),
        backups: (id: string) => unwrap<Backup[]>(baseAxios.get(`/services/${id}/backups`)),
        createBackup: (id: string) => unwrap<Backup>(baseAxios.post(`/services/${id}/backups`)),
        removeBackup: (backupId: string) => unwrap<null>(baseAxios.delete(`/backups/${backupId}`)),
    },
    deployments: {
        list: (params?: { status?: string; kind?: string; limit?: number }) =>
            unwrap<Deployment[]>(baseAxios.get('/deployments', { params })),
        get: (id: string) => unwrap<DeploymentDetail>(baseAxios.get(`/deployments/${id}`)),
        cancel: (id: string) => unwrap<Deployment>(baseAxios.post(`/deployments/${id}/cancel`)),
    },
    servers: {
        list: () => unwrap<MockServer[]>(baseAxios.get('/servers')),
        get: (id: string) => unwrap<MockServer & { services: ServiceSummary[] }>(baseAxios.get(`/servers/${id}`)),
        create: (payload: { name: string; description?: string; ip: string; port?: number; username?: string; sshKeyId?: string | null }) =>
            unwrap<MockServer>(baseAxios.post('/servers', payload)),
        update: (id: string, payload: Partial<MockServer>) => unwrap<MockServer>(baseAxios.patch(`/servers/${id}`, payload)),
        remove: (id: string) => unwrap<null>(baseAxios.delete(`/servers/${id}`)),
        validate: (id: string) =>
            unwrap<{ ok: boolean; checks: { name: string; ok: boolean; detail?: string }[] }>(baseAxios.post(`/servers/${id}/validate`)),
        metrics: (id: string, range: '1h' | '24h' | '7d' = '1h') =>
            unwrap<MetricPoint[]>(baseAxios.get(`/servers/${id}/metrics`, { params: { range } })),
    },
    templates: {
        list: () => unwrap<Template[]>(baseAxios.get('/templates')),
        deploy: (id: string, payload: { projectId: string; serverId?: string; name?: string }) =>
            unwrap<MockService>(baseAxios.post(`/templates/${id}/deploy`, payload)),
    },
    settings: {
        sshKeys: {
            list: () => unwrap<MockSshKey[]>(baseAxios.get('/ssh-keys')),
            create: (payload: { name: string; publicKey?: string }) => unwrap<MockSshKey>(baseAxios.post('/ssh-keys', payload)),
            remove: (id: string) => unwrap<null>(baseAxios.delete(`/ssh-keys/${id}`)),
        },
        destinations: {
            list: () => unwrap<Destination[]>(baseAxios.get('/destinations')),
            create: (payload: Omit<Destination, 'id' | 'createdAt'> & { accessKey?: string; secretKey?: string }) =>
                unwrap<Destination>(baseAxios.post('/destinations', payload)),
            remove: (id: string) => unwrap<null>(baseAxios.delete(`/destinations/${id}`)),
            test: (id: string) => unwrap<{ ok: boolean; bucket: string }>(baseAxios.post(`/destinations/${id}/test`)),
        },
        notifications: {
            list: () => unwrap<NotificationChannel[]>(baseAxios.get('/notifications')),
            create: (payload: Omit<NotificationChannel, 'id' | 'createdAt' | 'enabled'>) =>
                unwrap<NotificationChannel>(baseAxios.post('/notifications', payload)),
            update: (id: string, payload: Partial<NotificationChannel>) =>
                unwrap<NotificationChannel>(baseAxios.patch(`/notifications/${id}`, payload)),
            remove: (id: string) => unwrap<null>(baseAxios.delete(`/notifications/${id}`)),
            test: (id: string) => unwrap<{ delivered: boolean; channel: string }>(baseAxios.post(`/notifications/${id}/test`)),
        },
        resetDemoData: () => unwrap<null>(baseAxios.post('/system/reset')),
    },
}
