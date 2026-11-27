import axios from '@/lib/axios'
import type { AxiosResponse } from './base'

export type ServiceKind = 'application' | 'database' | 'template'
export type ServiceOrigin = 'created' | 'imported'
export type ServiceDatabaseEngine = 'postgresql' | 'mysql' | 'mongodb' | 'redis'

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

export const servicesApi = {
    list: (params: ServiceListParams) => axios.get<AxiosResponse<Service[], 'meta'>>('/services', { params }),
    get: (id: string) => axios.get<AxiosResponse<Service>>(`/services/${id}`),
    createDatabase: (payload: CreateDatabasePayload) => axios.post<AxiosResponse<Service>>('/services/database', payload),
    update: (id: string, payload: UpdateServicePayload) => axios.put<AxiosResponse<Service>>(`/services/${id}`, payload),
    remove: (id: string) => axios.delete<{ success: boolean; message: string }>(`/services/${id}`),
}
