import axios from '@/lib/axios'
import type { AxiosResponse } from './base'
import type { Service } from './service'

export type ServiceDatabaseEngine = 'postgresql' | 'mysql' | 'mongodb' | 'redis'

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

export type DatabaseConfig = {
    engine: ServiceDatabaseEngine
    host: string
    readHost: string | null
    port: number
    replicaSet: string | null
    database: string | null
    username: string | null
    password: string
    rootPassword: string | null
    backupEnabled: boolean
    backupCron: string
    backupRetention: number
    s3BackupId: string | null
}

export type UpdateDatabaseBackupPayload = {
    backupEnabled: boolean
    backupCron: string
    backupRetention: number
    s3BackupId: string | null
}

export type DatabaseBackupSnapshot = {
    id: string
    filename: string
    status: 'running' | 'success' | 'failed'
    sizeBytes: number
    createdAt: string
}

export const databasesApi = {
    create: (payload: CreateDatabasePayload) => axios.post<AxiosResponse<Service>>('/databases', payload),
    get: (id: string) => axios.get<AxiosResponse<DatabaseConfig>>(`/databases/${id}`),
    updateBackup: (id: string, payload: UpdateDatabaseBackupPayload) =>
        axios.put<AxiosResponse<DatabaseConfig>>(`/databases/${id}/backup`, payload),
    backups: (id: string) => axios.get<AxiosResponse<DatabaseBackupSnapshot[]>>(`/databases/${id}/backups`),
    triggerBackup: (id: string) => axios.post<AxiosResponse<DatabaseBackupSnapshot>>(`/databases/${id}/backups`),
    deleteBackup: (id: string, backupId: string) =>
        axios.delete<{ success: boolean; message: string }>(`/databases/${id}/backups/${encodeURIComponent(backupId)}`),
}
