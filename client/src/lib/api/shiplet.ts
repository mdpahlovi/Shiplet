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

export type ShipletNode = {
    name: string
    role: string
    bootId: string | null
    machineId: string | null
}

export type ShipletDomain = {
    host: string
    https: boolean
    createdAt: string
}

export type UpdateShipletDomainPayload = {
    host: string
    https: boolean
}

export const shipletApi = {
    resource: () => axios.get<AxiosResponse<ShipletResource>>(`/shiplet/resources`),
    nodes: () => axios.get<AxiosResponse<ShipletNode[]>>(`/shiplet/nodes`),
    domain: () => axios.get<AxiosResponse<ShipletDomain | null>>(`/shiplet/domain`),
    updateDomain: (payload: UpdateShipletDomainPayload) => axios.put<AxiosResponse<ShipletDomain>>(`/shiplet/domain`, payload),
    deleteDomain: () => axios.delete<AxiosResponse<void>>(`/shiplet/domain`),
}
