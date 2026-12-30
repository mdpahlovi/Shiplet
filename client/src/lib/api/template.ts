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

export const templatesApi = {
    create: (payload: CreateTemplatePayload) => axios.post<AxiosResponse<Service>>('/templates', payload),
    values: (chart: string) => axios.post<AxiosResponse<ChartValues>>('/templates/values', { chart }),
}
