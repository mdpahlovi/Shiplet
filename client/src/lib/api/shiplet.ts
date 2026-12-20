import axios from '@/lib/axios'
import type { AxiosResponse } from './base'

export type ShipletPod = {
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

export type ShipletResource = {
    pods: ShipletPod[]
}

export const shipletApi = {
    resource: () => axios.get<AxiosResponse<ShipletResource>>(`/shiplet/resources`),
}
