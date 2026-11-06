/**
 * Domain types shared by the API layer, the mock backend and the UI.
 * These mirror the REST contract exposed under `/api/v1`.
 */

export type ID = string
export type ISODate = string

/* ------------------------------------------------------------------ */
/* Services                                                            */
/* ------------------------------------------------------------------ */

export type ServiceKind = 'application' | 'database' | 'compose'
export type ServiceStatus = 'running' | 'deploying' | 'stopped' | 'failed' | 'idle'

export type SourceType = 'github' | 'git' | 'docker'
export type BuildType = 'nixpacks' | 'dockerfile' | 'buildpacks' | 'static'
export type DatabaseEngine = 'postgres' | 'mysql' | 'mariadb' | 'mongo' | 'redis'

export type Domain = {
    id: ID
    host: string
    path: string
    port: number
    https: boolean
    certificate: 'letsencrypt' | 'custom' | 'none'
}

export type Resources = {
    cpuLimit: number | null // cores
    memoryLimit: number | null // MB
    replicas: number
}

type ServiceBase = {
    id: ID
    projectId: ID
    serverId: ID
    name: string
    appName: string
    description: string
    status: ServiceStatus
    env: string
    resources: Resources
    createdAt: ISODate
    updatedAt: ISODate
    lastDeployedAt: ISODate | null
}

export type ApplicationSource = {
    type: SourceType
    repository: string
    branch: string
    buildPath: string
    image: string
}

export type ApplicationBuild = {
    type: BuildType
    dockerfilePath: string
    publishDirectory: string
    buildCommand: string
    startCommand: string
}

export type PortMapping = { id: ID; published: number; target: number; protocol: 'tcp' | 'udp' }

export type Application = ServiceBase & {
    kind: 'application'
    source: ApplicationSource
    build: ApplicationBuild
    domains: Domain[]
    ports: PortMapping[]
    autoDeploy: boolean
    healthCheckPath: string
}

export type BackupSchedule = {
    enabled: boolean
    cron: string
    retention: number
    destinationId: ID | null
}

export type Database = ServiceBase & {
    kind: 'database'
    engine: DatabaseEngine
    version: string
    databaseName: string
    databaseUser: string
    databasePassword: string
    internalPort: number
    externalPort: number | null
    backupSchedule: BackupSchedule
}

export type Compose = ServiceBase & {
    kind: 'compose'
    source: ApplicationSource
    composePath: string
    composeFile: string
    domains: Domain[]
    autoDeploy: boolean
}

export type Service = Application | Database | Compose

export type ServiceSummary = Pick<Service, 'id' | 'kind' | 'name' | 'appName' | 'description' | 'status' | 'projectId' | 'serverId'> & {
    engine?: DatabaseEngine
    sourceType?: SourceType
    domain?: string
    lastDeployedAt: ISODate | null
}

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

export type Project = {
    id: ID
    name: string
    description: string
    env: string
    createdAt: ISODate
    updatedAt: ISODate
}

export type ProjectSummary = Project & {
    services: ServiceSummary[]
}

/* ------------------------------------------------------------------ */
/* Deployments & logs                                                  */
/* ------------------------------------------------------------------ */

export type DeploymentStatus = 'queued' | 'building' | 'success' | 'failed' | 'cancelled'
export type DeploymentTrigger = 'manual' | 'webhook' | 'api' | 'template'

export type Deployment = {
    id: ID
    serviceId: ID
    serviceName: string
    serviceKind: ServiceKind
    projectId: ID
    status: DeploymentStatus
    title: string
    trigger: DeploymentTrigger
    commit: { sha: string; message: string; author: string } | null
    createdAt: ISODate
    startedAt: ISODate | null
    finishedAt: ISODate | null
}

export type LogLine = {
    ts: ISODate
    level: 'info' | 'warn' | 'error' | 'debug'
    message: string
}

export type DeploymentDetail = Deployment & { logs: LogLine[] }

/* ------------------------------------------------------------------ */
/* Backups                                                             */
/* ------------------------------------------------------------------ */

export type Backup = {
    id: ID
    serviceId: ID
    status: 'running' | 'success' | 'failed'
    filename: string
    sizeBytes: number
    destinationId: ID | null
    trigger: 'manual' | 'scheduled'
    createdAt: ISODate
}

/* ------------------------------------------------------------------ */
/* Servers                                                             */
/* ------------------------------------------------------------------ */

export type ServerStatus = 'online' | 'offline' | 'provisioning'

export type ServerMetrics = {
    cpu: number // percent
    memory: number // percent
    disk: number // percent
    networkIn: number // KB/s
    networkOut: number // KB/s
}

export type Server = {
    id: ID
    name: string
    description: string
    ip: string
    port: number
    username: string
    sshKeyId: ID | null
    status: ServerStatus
    isLocal: boolean
    os: string
    dockerVersion: string
    cpuCores: number
    memoryMb: number
    diskGb: number
    metrics: ServerMetrics
    createdAt: ISODate
}

export type MetricPoint = ServerMetrics & { ts: ISODate }

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

export type TemplateCategory = 'cms' | 'analytics' | 'devtools' | 'database' | 'automation' | 'monitoring' | 'storage' | 'ai'

export type Template = {
    id: ID
    name: string
    description: string
    category: TemplateCategory
    tags: string[]
    version: string
    website: string
    initials: string
    accent: string
}

/* ------------------------------------------------------------------ */
/* Settings resources                                                  */
/* ------------------------------------------------------------------ */

export type SshKey = { id: ID; name: string; publicKey: string; fingerprint: string; createdAt: ISODate; lastUsedAt: ISODate | null }

export type GitProvider = {
    id: ID
    type: 'github' | 'gitlab' | 'bitbucket' | 'gitea'
    name: string
    account: string
    createdAt: ISODate
}

export type Registry = { id: ID; name: string; url: string; username: string; createdAt: ISODate }

export type Destination = {
    id: ID
    name: string
    provider: 's3' | 'r2' | 'b2' | 'minio'
    bucket: string
    region: string
    endpoint: string
    createdAt: ISODate
}

export type NotificationChannel = {
    id: ID
    type: 'slack' | 'discord' | 'telegram' | 'email' | 'webhook'
    name: string
    target: string
    events: NotificationEvent[]
    enabled: boolean
    createdAt: ISODate
}

export type NotificationEvent = 'deploy.success' | 'deploy.failed' | 'backup.success' | 'backup.failed' | 'server.down'

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

export type ActivityEvent = {
    id: ID
    type: 'deploy' | 'create' | 'delete' | 'backup' | 'server' | 'settings'
    message: string
    createdAt: ISODate
}

export type DashboardOverview = {
    counts: {
        projects: number
        applications: number
        databases: number
        compose: number
        servers: number
        running: number
        failed: number
    }
    deploymentsToday: number
    successRate: number
    deploymentsByDay: { date: string; success: number; failed: number }[]
    recentDeployments: Deployment[]
    servers: Server[]
    activity: ActivityEvent[]
}
