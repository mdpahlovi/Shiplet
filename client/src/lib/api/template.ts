import axios from '@/lib/axios'
import type { AxiosResponse } from './base'
import type { Service } from './service'

export type CreateTemplatePayload = {
    projectId: string
    name: string
    chart: string
    description?: string
}

export const templatesApi = {
    create: (payload: CreateTemplatePayload) => axios.post<AxiosResponse<Service>>('/templates', payload),
}
