import axios from '@/lib/axios'
import type { AxiosResponse } from './base'

export type SshKeyType = 'ed25519' | 'rsa'

export type SshKey = {
    id: string
    name: string
    description: string | null
    publicKey: string
    fingerprint: string
    hasPrivateKey: boolean
    shared: boolean
    userId: string
    canManage: boolean
    createdAt: string
    updatedAt: string
}

export type CreateSshKeyPayload = {
    name: string
    description?: string | null
    type?: SshKeyType
    publicKey?: string
    privateKey?: string
    shared?: boolean
}

export type UpdateSshKeyPayload = {
    name?: string
    description?: string | null
    publicKey?: string
    privateKey?: string
    shared?: boolean
}

export const SSH_KEY_TYPE_OPTIONS: { label: string; value: SshKeyType }[] = [
    { label: 'Ed25519 (Recommended)', value: 'ed25519' },
    { label: 'RSA 4096-bit', value: 'rsa' },
]

export const sshKeysApi = {
    list: async () => await axios.get<AxiosResponse<SshKey[]>>('/ssh-keys'),
    get: async (id: string) => await axios.get<AxiosResponse<SshKey>>(`/ssh-keys/${id}`),
    create: async (payload: CreateSshKeyPayload) => await axios.post<AxiosResponse<SshKey>>('/ssh-keys', payload),
    update: async (id: string, payload: UpdateSshKeyPayload) => await axios.put<AxiosResponse<SshKey>>(`/ssh-keys/${id}`, payload),
    remove: async (id: string) => await axios.delete(`/ssh-keys/${id}`),
}
