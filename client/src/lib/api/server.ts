import axios from '@/lib/axios'
import type { AxiosResponse } from './base'
import { apiPrefix } from './base'

export type ServerAuthType = 'ssh_key' | 'password'

export type Server = {
    id: string
    name: string
    description: string | null
    host: string
    port: number
    username: string
    authType: ServerAuthType
    sshKeyId: string | null
    hasPassword: boolean
    shared: boolean
    userId: string
    canManage: boolean
    createdAt: string
    updatedAt: string
}

export type ServerTestResult = {
    ok: boolean
    message: string
    hostname: string | null
    os: string | null
    latencyMs: number
}

export type ServerExecResult = {
    stdout: string
    stderr: string
    exitCode: number | null
    signal: string | null
}

export type ServerMetrics = {
    timestamp: string
    bootId: string | null
    machineId: string | null
    cpu: {
        usagePercent: number
    }
    memory: {
        usedBytes: number
        totalBytes: number
        usagePercent: number
    }
    storage: {
        usedBytes: number
        totalBytes: number
        usagePercent: number
    }
    network: {
        rxBytesPerSec: number
        txBytesPerSec: number
        rxTotalBytes: number
        txTotalBytes: number
    }
}

export type CreateServerPayload = {
    name: string
    description?: string | null
    host: string
    port?: number
    username?: string
    authType?: ServerAuthType
    sshKeyId?: string | null
    password?: string | null
    shared?: boolean
}

export type UpdateServerPayload = {
    name?: string
    description?: string | null
    host?: string
    port?: number
    username?: string
    authType?: ServerAuthType
    sshKeyId?: string | null
    password?: string | null
    shared?: boolean
}

export type TestServerPayload = {
    host: string
    port?: number
    username?: string
    authType?: ServerAuthType
    sshKeyId?: string | null
    password?: string | null
}

export type ServerListParams = {
    search?: string
    page?: number
    limit?: number
}

export const SERVER_AUTH_TYPE_OPTIONS: { label: string; value: ServerAuthType }[] = [
    { label: 'SSH Key', value: 'ssh_key' },
    { label: 'Password', value: 'password' },
]

export const serversApi = {
    list: (params?: ServerListParams) => axios.get<AxiosResponse<Server[], 'meta'>>('/servers', { params }),
    get: (id: string) => axios.get<AxiosResponse<Server>>(`/servers/${id}`),
    create: (payload: CreateServerPayload) => axios.post<AxiosResponse<Server>>('/servers', payload),
    update: (id: string, payload: UpdateServerPayload) => axios.put<AxiosResponse<Server>>(`/servers/${id}`, payload),
    remove: (id: string) => axios.delete<{ success: boolean; message: string }>(`/servers/${id}`),
    test: (payload: TestServerPayload) => axios.post<AxiosResponse<ServerTestResult>>('/servers/test', payload),
    testSaved: (id: string) => axios.post<AxiosResponse<ServerTestResult>>(`/servers/${id}/test`),
    exec: (id: string, payload: { command: string; timeoutMs?: number }) =>
        axios.post<AxiosResponse<ServerExecResult>>(`/servers/${id}/exec`, payload),
    metricsStreamUrl: (id: string, params?: { interval?: number }) => {
        const search = new URLSearchParams()
        if (params?.interval !== undefined) {
            search.set('interval', String(params.interval))
        }
        const query = search.toString()
        return `${apiPrefix}/servers/${id}/metrics${query ? `?${query}` : ''}`
    },
}
