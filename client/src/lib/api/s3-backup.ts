import axios from '@/lib/axios'
import type { AxiosResponse } from './base'

export type S3BackupProvider = 's3' | 'r2' | 'b2' | 'minio' | 'custom'

export type S3Backup = {
    id: string
    name: string
    description: string | null
    provider: S3BackupProvider
    bucket: string
    region: string
    endpoint: string
    accessKeyId: string
    shared: boolean
    userId: string
    canManage: boolean
    createdAt: string
    updatedAt: string
}

export type CreateS3BackupPayload = {
    name: string
    description?: string | null
    provider?: S3BackupProvider
    bucket: string
    region?: string
    endpoint?: string
    accessKeyId: string
    secretAccessKey: string
    shared?: boolean
}

export type UpdateS3BackupPayload = {
    name?: string
    description?: string | null
    provider?: S3BackupProvider
    bucket?: string
    region?: string
    endpoint?: string
    accessKeyId?: string
    secretAccessKey?: string
    shared?: boolean
}

export type TestS3BackupPayload = {
    provider?: S3BackupProvider
    bucket: string
    region?: string
    endpoint?: string
    accessKeyId: string
    secretAccessKey: string
}

export type TestS3BackupResult = {
    ok: boolean
    message: string
    bucket: string
    region: string
    endpoint: string
    latencyMs: number
}

export const S3_BACKUP_PROVIDER_OPTIONS: { label: string; value: S3BackupProvider; defaultRegion: string }[] = [
    { label: 'Amazon S3', value: 's3', defaultRegion: 'us-east-1' },
    { label: 'Cloudflare R2', value: 'r2', defaultRegion: 'auto' },
    { label: 'Backblaze B2', value: 'b2', defaultRegion: 'us-west-004' },
    { label: 'MinIO', value: 'minio', defaultRegion: 'us-east-1' },
    { label: 'Custom S3-Compatible', value: 'custom', defaultRegion: 'us-east-1' },
]

export const S3_BACKUP_PROVIDER_LABELS: Record<S3BackupProvider, string> = {
    s3: 'Amazon S3',
    r2: 'Cloudflare R2',
    b2: 'Backblaze B2',
    minio: 'MinIO',
    custom: 'Custom',
}

export const s3BackupsApi = {
    list: async () => await axios.get<AxiosResponse<S3Backup[]>>('/s3-backups'),
    get: async (id: string) => await axios.get<AxiosResponse<S3Backup>>(`/s3-backups/${id}`),
    create: async (payload: CreateS3BackupPayload) => await axios.post<AxiosResponse<S3Backup>>('/s3-backups', payload),
    update: async (id: string, payload: UpdateS3BackupPayload) => await axios.put<AxiosResponse<S3Backup>>(`/s3-backups/${id}`, payload),
    remove: async (id: string) => await axios.delete(`/s3-backups/${id}`),
    test: async (payload: TestS3BackupPayload) => await axios.post<AxiosResponse<TestS3BackupResult>>('/s3-backups/test', payload),
    testSaved: async (id: string) => await axios.post<AxiosResponse<TestS3BackupResult>>(`/s3-backups/${id}/test`),
}
