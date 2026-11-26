import axios from '@/lib/axios'
import type { AxiosResponse } from './base'

export type ServiceKind = 'application' | 'database' | 'template'
export type ServiceOrigin = 'created' | 'imported'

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

export type CreateServicePayload = {
    projectId: string
    name: string
    description?: string
    kind?: ServiceKind
    releaseName?: string
    chartSourceId?: string | null
}

export type UpdateServicePayload = {
    name?: string
    description?: string
}

export const servicesApi = {
    list: (params: ServiceListParams) => axios.get<AxiosResponse<Service[], 'meta'>>('/services', { params }),
    get: (id: string) => axios.get<AxiosResponse<Service>>(`/services/${id}`),
    create: (payload: CreateServicePayload) => axios.post<AxiosResponse<Service>>('/services', payload),
    update: (id: string, payload: UpdateServicePayload) => axios.put<AxiosResponse<Service>>(`/services/${id}`, payload),
    remove: (id: string) => axios.delete<{ success: boolean; message: string }>(`/services/${id}`),
}
