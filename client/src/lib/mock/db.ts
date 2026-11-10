import type {
    ActivityEvent,
    Application,
    Backup,
    Compose,
    Database,
    Deployment,
    Destination,
    GitProvider,
    NotificationChannel,
    Project,
    Registry,
    Server,
    Service,
    SshKey,
} from '@/lib/api/types'
import type { ScriptLine } from './simulate'
import { buildDeployScript } from './simulate'
import { daysAgo, hoursAgo, minutesAgo, randomSha, seeded } from './utils'

export type DeploymentRecord = Deployment & {
    durationMs: number
    outcome: 'success' | 'failed'
    script: ScriptLine[]
}

export type UserRecord = {
    id: string
    name: string
    email: string
    password: string
    image: string | null
    role: string
    banned: boolean
    emailVerified: boolean
    createdAt: string
    updatedAt: string
}

export type DB = {
    version: number
    users: UserRecord[]
    projects: Project[]
    services: Service[]
    deployments: DeploymentRecord[]
    backups: Backup[]
    servers: Server[]
    sshKeys: SshKey[]
    gitProviders: GitProvider[]
    registries: Registry[]
    destinations: Destination[]
    notifications: NotificationChannel[]
    activity: ActivityEvent[]
}

const STORAGE_KEY = 'shiplet:mock-db'
const DB_VERSION = 1

export const DEMO_EMAIL = 'admin@shiplet.dev'
export const DEMO_PASSWORD = 'Password123'

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const DEFAULT_RESOURCES = { cpuLimit: null, memoryLimit: null, replicas: 1 }

function seed(): DB {
    const servers: Server[] = [
        {
            id: 'srv_local',
            name: 'shiplet-main',
            description: 'The server Shiplet itself runs on',
            ip: '127.0.0.1',
            port: 22,
            username: 'root',
            sshKeyId: null,
            status: 'online',
            isLocal: true,
            os: 'Ubuntu 24.04 LTS',
            dockerVersion: '27.3.1',
            cpuCores: 4,
            memoryMb: 8192,
            diskGb: 160,
            metrics: { cpu: 32, memory: 58, disk: 41, networkIn: 420, networkOut: 260 },
            createdAt: daysAgo(64),
        },
        {
            id: 'srv_fsn1',
            name: 'hetzner-fsn1',
            description: 'Production workloads (Falkenstein)',
            ip: '49.12.88.201',
            port: 22,
            username: 'root',
            sshKeyId: 'key_deploy',
            status: 'online',
            isLocal: false,
            os: 'Debian 12',
            dockerVersion: '27.2.0',
            cpuCores: 8,
            memoryMb: 16384,
            diskGb: 320,
            metrics: { cpu: 47, memory: 71, disk: 63, networkIn: 1840, networkOut: 2210 },
            createdAt: daysAgo(40),
        },
        {
            id: 'srv_sgp1',
            name: 'do-sgp1-staging',
            description: 'Staging droplet (Singapore)',
            ip: '128.199.140.17',
            port: 22,
            username: 'deploy',
            sshKeyId: 'key_deploy',
            status: 'offline',
            isLocal: false,
            os: 'Ubuntu 22.04 LTS',
            dockerVersion: '26.1.4',
            cpuCores: 2,
            memoryMb: 4096,
            diskGb: 80,
            metrics: { cpu: 0, memory: 0, disk: 52, networkIn: 0, networkOut: 0 },
            createdAt: daysAgo(21),
        },
    ]

    const projects: Project[] = [
        {
            id: 'prj_acme',
            name: 'Acme Storefront',
            description: 'E-commerce storefront, API and data stores',
            env: 'NODE_ENV=production\nTZ=UTC',
            createdAt: daysAgo(38),
            updatedAt: hoursAgo(3),
        },
        {
            id: 'prj_tools',
            name: 'Internal Tools',
            description: 'Automation, analytics and uptime monitoring',
            env: '',
            createdAt: daysAgo(25),
            updatedAt: daysAgo(1),
        },
        {
            id: 'prj_blog',
            name: 'Personal Blog',
            description: 'Static Astro site',
            env: '',
            createdAt: daysAgo(12),
            updatedAt: daysAgo(2),
        },
    ]

    const web: Application = {
        id: 'svc_web',
        kind: 'application',
        projectId: 'prj_acme',
        serverId: 'srv_fsn1',
        name: 'Storefront Web',
        appName: 'acme-web',
        description: 'Next.js storefront',
        status: 'running',
        env: 'NEXT_PUBLIC_API_URL=https://api.acme.shop\nREVALIDATE_SECRET=s3cr3t-token\nSTRIPE_PUBLIC_KEY=pk_live_51Hx…',
        resources: { cpuLimit: 1, memoryLimit: 1024, replicas: 2 },
        createdAt: daysAgo(38),
        updatedAt: hoursAgo(3),
        lastDeployedAt: hoursAgo(3),
        source: { type: 'github', repository: 'acme/storefront', branch: 'main', buildPath: '/', image: '' },
        build: {
            type: 'nixpacks',
            dockerfilePath: 'Dockerfile',
            publishDirectory: '',
            buildCommand: 'npm run build',
            startCommand: 'npm start',
        },
        domains: [
            { id: 'dom_1', host: 'acme.shop', path: '/', port: 3000, https: true, certificate: 'letsencrypt' },
            { id: 'dom_2', host: 'www.acme.shop', path: '/', port: 3000, https: true, certificate: 'letsencrypt' },
        ],
        ports: [],
        autoDeploy: true,
        healthCheckPath: '/api/health',
    }

    const api: Application = {
        id: 'svc_api',
        kind: 'application',
        projectId: 'prj_acme',
        serverId: 'srv_fsn1',
        name: 'Storefront API',
        appName: 'acme-api',
        description: 'Bun + Hono REST API',
        status: 'failed',
        env: 'DATABASE_URL=postgresql://acme:••••@acme-db:5432/acme\nREDIS_URL=redis://acme-cache:6379\nJWT_SECRET=change-me',
        resources: { cpuLimit: 2, memoryLimit: 2048, replicas: 1 },
        createdAt: daysAgo(37),
        updatedAt: minutesAgo(42),
        lastDeployedAt: minutesAgo(42),
        source: { type: 'github', repository: 'acme/api', branch: 'main', buildPath: '/', image: '' },
        build: { type: 'dockerfile', dockerfilePath: 'Dockerfile', publishDirectory: '', buildCommand: '', startCommand: '' },
        domains: [{ id: 'dom_3', host: 'api.acme.shop', path: '/', port: 8080, https: true, certificate: 'letsencrypt' }],
        ports: [],
        autoDeploy: true,
        healthCheckPath: '/health',
    }

    const acmeDb: Database = {
        id: 'svc_acme_db',
        kind: 'database',
        projectId: 'prj_acme',
        serverId: 'srv_fsn1',
        name: 'Primary Database',
        appName: 'acme-db',
        description: 'Postgres for orders & catalog',
        status: 'running',
        env: '',
        resources: { cpuLimit: 2, memoryLimit: 4096, replicas: 1 },
        createdAt: daysAgo(38),
        updatedAt: daysAgo(4),
        lastDeployedAt: daysAgo(4),
        engine: 'postgres',
        version: '16',
        databaseName: 'acme',
        databaseUser: 'acme',
        databasePassword: 'hX9vR2mPq7LwT4zK8nB3cJ6d',
        internalPort: 5432,
        externalPort: null,
        backupSchedule: { enabled: true, cron: '0 3 * * *', retention: 14, destinationId: 'dst_r2' },
    }

    const cache: Database = {
        id: 'svc_acme_cache',
        kind: 'database',
        projectId: 'prj_acme',
        serverId: 'srv_fsn1',
        name: 'Cache',
        appName: 'acme-cache',
        description: 'Sessions & rate limiting',
        status: 'running',
        env: '',
        resources: DEFAULT_RESOURCES,
        createdAt: daysAgo(30),
        updatedAt: daysAgo(30),
        lastDeployedAt: daysAgo(30),
        engine: 'redis',
        version: '7.4',
        databaseName: '0',
        databaseUser: 'default',
        databasePassword: 'Rk4mN8pQ2sV6xZ9a',
        internalPort: 6379,
        externalPort: null,
        backupSchedule: { enabled: false, cron: '0 4 * * *', retention: 7, destinationId: null },
    }

    const n8n: Compose = {
        id: 'svc_n8n',
        kind: 'compose',
        projectId: 'prj_tools',
        serverId: 'srv_local',
        name: 'n8n',
        appName: 'tools-n8n',
        description: 'Workflow automation',
        status: 'running',
        env: 'N8N_HOST=n8n.acme.dev\nGENERIC_TIMEZONE=UTC',
        resources: DEFAULT_RESOURCES,
        createdAt: daysAgo(25),
        updatedAt: daysAgo(6),
        lastDeployedAt: daysAgo(6),
        source: { type: 'git', repository: '', branch: 'main', buildPath: '/', image: '' },
        composePath: 'docker-compose.yml',
        composeFile: `services:
  n8n:
    image: docker.n8n.io/n8nio/n8n:1.72.1
    restart: unless-stopped
    environment:
      - N8N_HOST=\${N8N_HOST}
      - GENERIC_TIMEZONE=\${GENERIC_TIMEZONE}
    volumes:
      - n8n_data:/home/node/.n8n

volumes:
  n8n_data:
`,
        domains: [{ id: 'dom_4', host: 'n8n.acme.dev', path: '/', port: 5678, https: true, certificate: 'letsencrypt' }],
        autoDeploy: false,
    }

    const plausible: Application = {
        id: 'svc_plausible',
        kind: 'application',
        projectId: 'prj_tools',
        serverId: 'srv_local',
        name: 'Uptime Kuma',
        appName: 'tools-uptime',
        description: 'Status page & uptime monitoring',
        status: 'stopped',
        env: '',
        resources: DEFAULT_RESOURCES,
        createdAt: daysAgo(20),
        updatedAt: daysAgo(3),
        lastDeployedAt: daysAgo(9),
        source: { type: 'docker', repository: '', branch: '', buildPath: '/', image: 'louislam/uptime-kuma:1' },
        build: { type: 'dockerfile', dockerfilePath: 'Dockerfile', publishDirectory: '', buildCommand: '', startCommand: '' },
        domains: [{ id: 'dom_5', host: 'status.acme.dev', path: '/', port: 3001, https: true, certificate: 'letsencrypt' }],
        ports: [],
        autoDeploy: false,
        healthCheckPath: '/',
    }

    const toolsDb: Database = {
        id: 'svc_tools_db',
        kind: 'database',
        projectId: 'prj_tools',
        serverId: 'srv_local',
        name: 'Tools MySQL',
        appName: 'tools-mysql',
        description: '',
        status: 'running',
        env: '',
        resources: DEFAULT_RESOURCES,
        createdAt: daysAgo(24),
        updatedAt: daysAgo(24),
        lastDeployedAt: daysAgo(24),
        engine: 'mysql',
        version: '8.4',
        databaseName: 'tools',
        databaseUser: 'tools',
        databasePassword: 'Mq3wE7rT1yU5iO9p',
        internalPort: 3306,
        externalPort: 33306,
        backupSchedule: { enabled: true, cron: '0 2 * * 0', retention: 4, destinationId: 'dst_r2' },
    }

    const blog: Application = {
        id: 'svc_blog',
        kind: 'application',
        projectId: 'prj_blog',
        serverId: 'srv_local',
        name: 'Blog',
        appName: 'blog',
        description: 'Astro static site',
        status: 'running',
        env: 'PUBLIC_SITE_URL=https://pahlovi.dev',
        resources: DEFAULT_RESOURCES,
        createdAt: daysAgo(12),
        updatedAt: daysAgo(2),
        lastDeployedAt: daysAgo(2),
        source: { type: 'github', repository: 'mdpahlovi/blog', branch: 'main', buildPath: '/', image: '' },
        build: { type: 'static', dockerfilePath: 'Dockerfile', publishDirectory: 'dist', buildCommand: 'bun run build', startCommand: '' },
        domains: [{ id: 'dom_6', host: 'pahlovi.dev', path: '/', port: 80, https: true, certificate: 'letsencrypt' }],
        ports: [],
        autoDeploy: true,
        healthCheckPath: '/',
    }

    const services: Service[] = [web, api, acmeDb, cache, n8n, plausible, toolsDb, blog]

    // Historical deployments over the last 14 days
    const deployments: DeploymentRecord[] = []
    const messages = [
        'feat: add product quick view',
        'fix: cart total rounding',
        'chore: bump dependencies',
        'perf: cache category pages',
        'feat: apple pay checkout',
        'fix: handle empty search results',
        'refactor: extract pricing module',
        'docs: update README',
    ]
    const authors = ['mdpahlovi', 'sarah', 'renovate[bot]']
    for (const svc of services) {
        const count = svc.kind === 'database' ? 1 : 4 + Math.floor(seeded(svc.id) * 8)
        for (let i = 0; i < count; i++) {
            const seedKey = `${svc.id}:${i}`
            const ageMinutes =
                i === 0 && svc.lastDeployedAt
                    ? (Date.now() - new Date(svc.lastDeployedAt).getTime()) / 60000
                    : Math.floor(seeded(seedKey) * 14 * 24 * 60)
            const outcome: 'success' | 'failed' =
                (i === 0 && svc.status === 'failed') || (i > 0 && seeded(seedKey + 'f') < 0.12) ? 'failed' : 'success'
            const sha = svc.kind === 'database' || (svc.kind === 'application' && svc.source.type === 'docker') ? null : randomSha()
            const { script, durationMs } = buildDeployScript(svc, sha, outcome)
            const createdAt = minutesAgo(ageMinutes)
            deployments.push({
                id: `dep_${svc.id}_${i}`,
                serviceId: svc.id,
                serviceName: svc.name,
                serviceKind: svc.kind,
                projectId: svc.projectId,
                status: outcome,
                title: sha
                    ? messages[(i + svc.id.length) % messages.length]
                    : svc.kind === 'database'
                      ? 'Database provisioned'
                      : 'Image redeploy',
                trigger: sha && svc.kind !== 'database' && seeded(seedKey + 't') > 0.3 ? 'webhook' : 'manual',
                commit: sha ? { sha, message: messages[(i + svc.id.length) % messages.length], author: authors[i % authors.length] } : null,
                createdAt,
                startedAt: createdAt,
                finishedAt: new Date(new Date(createdAt).getTime() + durationMs).toISOString(),
                durationMs,
                outcome,
                script,
            })
        }
    }
    deployments.sort((a, b) => b.createdAt.localeCompare(a.createdAt))

    const backups: Backup[] = Array.from({ length: 6 }, (_, i) => ({
        id: `bkp_${i}`,
        serviceId: 'svc_acme_db',
        status: i === 2 ? 'failed' : 'success',
        filename: `acme-db-${new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)}.sql.gz`,
        sizeBytes: i === 2 ? 0 : 48_000_000 + Math.floor(seeded(`b${i}`) * 9_000_000),
        destinationId: 'dst_r2',
        trigger: i === 0 ? 'manual' : 'scheduled',
        createdAt: daysAgo(i),
    }))

    return {
        version: DB_VERSION,
        users: [
            {
                id: 'usr_admin',
                name: 'Pahlovi Admin',
                email: DEMO_EMAIL,
                password: DEMO_PASSWORD,
                image: null,
                role: 'ADMIN',
                banned: false,
                emailVerified: true,
                createdAt: daysAgo(64),
                updatedAt: daysAgo(2),
            },
        ],
        projects,
        services,
        deployments,
        backups,
        servers,
        sshKeys: [
            {
                id: 'key_deploy',
                name: 'deploy@shiplet',
                publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGq3y8x0YbQm2wL7tT9k4cV1nP6sR8eF2hJ5uK3aZ0dX deploy@shiplet',
                fingerprint: 'SHA256:3uWk1dW7bH0y5pXc2vQe8LrN4sT6mZ9aK1gJ0fY2hBo',
                createdAt: daysAgo(40),
                lastUsedAt: hoursAgo(5),
            },
        ],
        gitProviders: [{ id: 'git_gh', type: 'github', name: 'GitHub App', account: 'mdpahlovi', createdAt: daysAgo(38) }],
        registries: [{ id: 'reg_ghcr', name: 'GitHub Container Registry', url: 'ghcr.io', username: 'mdpahlovi', createdAt: daysAgo(30) }],
        destinations: [
            {
                id: 'dst_r2',
                name: 'Cloudflare R2 backups',
                provider: 'r2',
                bucket: 'shiplet-backups',
                region: 'auto',
                endpoint: 'https://<account>.r2.cloudflarestorage.com',
                createdAt: daysAgo(30),
            },
        ],
        notifications: [
            {
                id: 'ntf_slack',
                type: 'slack',
                name: '#deploys',
                target: 'https://hooks.slack.com/services/T000/B000/XXXX',
                events: ['deploy.success', 'deploy.failed', 'server.down'],
                enabled: true,
                createdAt: daysAgo(28),
            },
        ],
        activity: [
            { id: 'act_1', type: 'deploy', message: 'Deployment of Storefront API failed', createdAt: minutesAgo(42) },
            { id: 'act_2', type: 'deploy', message: 'Storefront Web deployed successfully', createdAt: hoursAgo(3) },
            { id: 'act_3', type: 'server', message: 'Server do-sgp1-staging became unreachable', createdAt: hoursAgo(9) },
            { id: 'act_4', type: 'backup', message: 'Backup of Primary Database completed', createdAt: hoursAgo(16) },
            { id: 'act_5', type: 'create', message: 'Project Personal Blog created', createdAt: daysAgo(12) },
        ],
    }
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

function load(): DB {
    try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
        if (raw) {
            const parsed = JSON.parse(raw) as DB
            if (parsed.version === DB_VERSION) return parsed
        }
    } catch {
        // fall through to a fresh seed
    }
    return seed()
}

export let db: DB = load()

export function persist() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
    } catch {
        // storage full / unavailable — keep working in memory
    }
}

export function resetDb() {
    db = seed()
    persist()
}
