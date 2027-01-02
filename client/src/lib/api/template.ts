import axios from '@/lib/axios'
import type { AxiosResponse } from './base'
import type { Service } from './service'

export type CreateTemplatePayload = {
    projectId: string
    name: string
    chart: string
    values: string
    description?: string
}

export type ChartValues = {
    name: string
    values: string
    version: string
}

export type TemplateConfig = {
    id: string
    serviceId: string
    chart: string
    values: string
    defaultValues: string
    createdAt: string
    updatedAt: string
}

export type UpdateTemplatePayload = {
    values: string
}

export type TemplateDomain = {
    id: string
    host: string
    path: string
    service: string
    port: number
    https: boolean
    stripPath: boolean
    createdAt: string
}

export type TemplateDomainPayload = {
    host: string
    path: string
    service: string
    port: number
    https: boolean
    stripPath: boolean
}

export const templatesApi = {
    create: (payload: CreateTemplatePayload) => axios.post<AxiosResponse<Service>>('/templates', payload),
    values: (chart: string) => axios.post<AxiosResponse<ChartValues>>('/templates/values', { chart }),
    get: (id: string) => axios.get<AxiosResponse<TemplateConfig>>(`/templates/${id}`),
    update: (id: string, payload: UpdateTemplatePayload) => axios.put<AxiosResponse<TemplateConfig>>(`/templates/${id}`, payload),
    deploy: (id: string) => axios.post<{ success: boolean; message: string }>(`/templates/${id}/deploy`),
    domains: (id: string) => axios.get<AxiosResponse<TemplateDomain[]>>(`/templates/${id}/domains`),
    createDomain: (id: string, payload: TemplateDomainPayload) =>
        axios.post<AxiosResponse<TemplateDomain>>(`/templates/${id}/domains`, payload),
    updateDomain: (id: string, domainId: string, payload: TemplateDomainPayload) =>
        axios.put<AxiosResponse<TemplateDomain>>(`/templates/${id}/domains/${domainId}`, payload),
    deleteDomain: (id: string, domainId: string) => axios.delete<AxiosResponse<void>>(`/templates/${id}/domains/${domainId}`),
}
