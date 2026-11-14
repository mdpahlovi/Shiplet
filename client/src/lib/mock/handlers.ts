import type {
    ActivityEvent,
    Application,
    Backup,
    Compose,
    DashboardOverview,
    Database,
    DatabaseEngine,
    DeploymentDetail,
    Domain,
    MetricPoint,
    Project,
    ProjectSummary,
    Server,
    Service,
    ServiceSummary,
} from '@/lib/api/types'
import type { DeploymentRecord } from './db'
import { db, persist, resetDb } from './db'
import { HttpError, route } from './router'
import { buildDeployScript, QUEUE_DURATION, runtimeLogs } from './simulate'
import { templateCompose, TEMPLATES } from './templates'
import { daysAgo, hash, now, randomPassword, randomSha, seeded, slugify, uid } from './utils'

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function find<T extends { id: string }>(items: T[], id: string, label = 'Resource'): T {
    const item = items.find((i) => i.id === id)
    if (!item) throw new HttpError(404, `${label} not found`)
    return item
}

function required(value: unknown, field: string) {
    if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
        throw new HttpError(422, `${field} is required`)
    }
}

function logActivity(type: ActivityEvent['type'], message: string) {
    db.activity.unshift({ id: uid('act_'), type, message, createdAt: now() })
    db.activity = db.activity.slice(0, 50)
}

function summarize(s: Service): ServiceSummary {
    return {
        id: s.id,
        kind: s.kind,
        name: s.name,
        appName: s.appName,
        description: s.description,
        status: s.status,
        projectId: s.projectId,
        serverId: s.serverId,
        lastDeployedAt: s.lastDeployedAt,
        engine: s.kind === 'database' ? s.engine : undefined,
        sourceType: s.kind !== 'database' ? s.source.type : undefined,
        domain: s.kind !== 'database' ? s.domains[0]?.host : undefined,
    }
}

function projectSummary(p: Project): ProjectSummary {
    return { ...p, services: db.services.filter((s) => s.projectId === p.id).map(summarize) }
}

function publicDeployment({ script: _s, durationMs: _d, outcome: _o, ...rest }: DeploymentRecord) {
    return rest
}

function deepMerge<T extends object>(target: T, patch: Partial<T>): T {
    const out = { ...target } as Record<string, unknown>
    for (const [key, value] of Object.entries(patch)) {
        const current = out[key]
        if (
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            current &&
            typeof current === 'object' &&
            !Array.isArray(current)
        ) {
            out[key] = deepMerge(current, value)
        } else if (value !== undefined) {
            out[key] = value
        }
    }
    return out as T
}

/** Advance simulated deployments & backups based on wall-clock time. */
export function tick() {
    const t = Date.now()
    let changed = false
    for (const d of db.deployments) {
        if (d.status !== 'queued' && d.status !== 'building') continue
        const elapsed = t - new Date(d.createdAt).getTime()
        if (elapsed >= d.durationMs) {
            d.status = d.outcome
            d.finishedAt = new Date(new Date(d.createdAt).getTime() + d.durationMs).toISOString()
            const svc = db.services.find((s) => s.id === d.serviceId)
            if (svc) {
                svc.status = d.outcome === 'success' ? 'running' : 'failed'
                svc.lastDeployedAt = d.finishedAt
                logActivity('deploy', d.outcome === 'success' ? `${svc.name} deployed successfully` : `Deployment of ${svc.name} failed`)
            }
            changed = true
        } else if (d.status === 'queued' && elapsed >= QUEUE_DURATION) {
            d.status = 'building'
            d.startedAt = new Date(new Date(d.createdAt).getTime() + QUEUE_DURATION).toISOString()
            changed = true
        }
    }
    for (const b of db.backups) {
        if (b.status === 'running' && t - new Date(b.createdAt).getTime() > 4000) {
            b.status = 'success'
            b.sizeBytes = 20_000_000 + Math.floor(Math.random() * 40_000_000)
            const svc = db.services.find((s) => s.id === b.serviceId)
            logActivity('backup', `Backup of ${svc?.name ?? 'database'} completed`)
            changed = true
        }
    }
    if (changed) persist()
}

function startDeployment(svc: Service, trigger: DeploymentRecord['trigger'] = 'manual', title?: string) {
    const active = db.deployments.find((d) => d.serviceId === svc.id && (d.status === 'queued' || d.status === 'building'))
    if (active) throw new HttpError(409, 'A deployment is already in progress')

    const hasGit = svc.kind !== 'database' && svc.source.type !== 'docker'
    const sha = hasGit ? randomSha() : null
    // ~15% of deployments fail so the failure UI gets exercised
    const outcome: 'success' | 'failed' = Math.random() < 0.15 ? 'failed' : 'success'
    const { script, durationMs } = buildDeployScript(svc, sha, outcome)
    const message = title ?? (sha ? 'Manual deployment' : svc.kind === 'database' ? 'Database deployment' : 'Image redeploy')
    const record: DeploymentRecord = {
        id: uid('dep_'),
        serviceId: svc.id,
        serviceName: svc.name,
        serviceKind: svc.kind,
        projectId: svc.projectId,
        status: 'queued',
        title: message,
        trigger,
        commit: sha ? { sha, message, author: 'you' } : null,
        createdAt: now(),
        startedAt: null,
        finishedAt: null,
        durationMs,
        outcome,
        script,
    }
    db.deployments.unshift(record)
    svc.status = 'deploying'
    svc.updatedAt = now()
    logActivity('deploy', `Deployment of ${svc.name} started`)
    return record
}

function serverMetrics(server: Server, at = Date.now()) {
    if (server.status !== 'online') return { ...server.metrics, cpu: 0, memory: 0, networkIn: 0, networkOut: 0 }
    const t = at / 60_000
    const wobble = (base: number, key: string, amp: number) =>
        Math.max(
            1,
            Math.min(
                99,
                Math.round(
                    base + Math.sin(t / 7 + hash(server.id + key)) * amp + (seeded(`${server.id}${key}${Math.floor(t)}`) - 0.5) * amp,
                ),
            ),
        )
    return {
        cpu: wobble(server.metrics.cpu, 'cpu', 14),
        memory: wobble(server.metrics.memory, 'mem', 4),
        disk: server.metrics.disk,
        networkIn: Math.round(server.metrics.networkIn * (0.6 + seeded(`${server.id}in${Math.floor(t)}`) * 0.8)),
        networkOut: Math.round(server.metrics.networkOut * (0.6 + seeded(`${server.id}out${Math.floor(t)}`) * 0.8)),
    }
}

const withLiveMetrics = (s: Server): Server => ({ ...s, metrics: serverMetrics(s) })

const DB_DEFAULTS: Record<DatabaseEngine, { version: string; port: number; user: string }> = {
    postgres: { version: '16', port: 5432, user: 'postgres' },
    mysql: { version: '8.4', port: 3306, user: 'mysql' },
    mariadb: { version: '11.4', port: 3306, user: 'mariadb' },
    mongo: { version: '7', port: 27017, user: 'mongo' },
    redis: { version: '7.4', port: 6379, user: 'default' },
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

route('GET', '/dashboard', (): DashboardOverview => {
    const today = new Date().toISOString().slice(0, 10)
    const finished = db.deployments.filter((d) => d.status === 'success' || d.status === 'failed')
    const last30 = finished.filter((d) => Date.now() - new Date(d.createdAt).getTime() < 30 * 86_400_000)
    const days = Array.from({ length: 14 }, (_, i) => daysAgo(13 - i).slice(0, 10))
    return {
        counts: {
            projects: db.projects.length,
            applications: db.services.filter((s) => s.kind === 'application').length,
            databases: db.services.filter((s) => s.kind === 'database').length,
            compose: db.services.filter((s) => s.kind === 'compose').length,
            servers: db.servers.length,
            running: db.services.filter((s) => s.status === 'running').length,
            failed: db.services.filter((s) => s.status === 'failed').length,
        },
        deploymentsToday: db.deployments.filter((d) => d.createdAt.startsWith(today)).length,
        successRate: last30.length ? Math.round((last30.filter((d) => d.status === 'success').length / last30.length) * 100) : 100,
        deploymentsByDay: days.map((date) => ({
            date,
            success: finished.filter((d) => d.createdAt.startsWith(date) && d.status === 'success').length,
            failed: finished.filter((d) => d.createdAt.startsWith(date) && d.status === 'failed').length,
        })),
        recentDeployments: db.deployments.slice(0, 6).map(publicDeployment),
        servers: db.servers.map(withLiveMetrics),
        activity: db.activity.slice(0, 8),
    }
})

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

route('GET', '/projects', () => [...db.projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(projectSummary))

route('POST', '/projects', ({ body }) => {
    required(body?.name, 'Name')
    const project: Project = {
        id: uid('prj_'),
        name: body.name.trim(),
        description: body.description ?? '',
        env: '',
        createdAt: now(),
        updatedAt: now(),
    }
    db.projects.push(project)
    logActivity('create', `Project ${project.name} created`)
    persist()
    return projectSummary(project)
})

route('GET', '/projects/:id', ({ params }) => projectSummary(find(db.projects, params.id, 'Project')))

route('PATCH', '/projects/:id', ({ params, body }) => {
    const project = find(db.projects, params.id, 'Project')
    Object.assign(project, { ...body, id: project.id, updatedAt: now() })
    persist()
    return projectSummary(project)
})

route('DELETE', '/projects/:id', ({ params }) => {
    const project = find(db.projects, params.id, 'Project')
    const serviceIds = new Set(db.services.filter((s) => s.projectId === project.id).map((s) => s.id))
    db.services = db.services.filter((s) => !serviceIds.has(s.id))
    db.deployments = db.deployments.filter((d) => !serviceIds.has(d.serviceId))
    db.backups = db.backups.filter((b) => !serviceIds.has(b.serviceId))
    db.projects = db.projects.filter((p) => p.id !== project.id)
    logActivity('delete', `Project ${project.name} deleted`)
    persist()
    return null
})

route('POST', '/projects/:id/services', ({ params, body }) => {
    const project = find(db.projects, params.id, 'Project')
    required(body?.name, 'Name')
    required(body?.kind, 'Service type')
    const serverId = body.serverId ?? db.servers[0].id
    find(db.servers, serverId, 'Server')

    const appName = slugify(body.appName || `${project.name}-${body.name}`) + '-' + Math.random().toString(36).slice(2, 6)
    if (db.services.some((s) => s.appName === appName)) throw new HttpError(409, 'App name already in use')

    const base = {
        id: uid('svc_'),
        projectId: project.id,
        serverId,
        name: body.name.trim(),
        appName,
        description: body.description ?? '',
        status: 'idle' as const,
        env: '',
        resources: { cpuLimit: null, memoryLimit: null, replicas: 1 },
        createdAt: now(),
        updatedAt: now(),
        lastDeployedAt: null,
    }

    let service: Service
    if (body.kind === 'application') {
        const sourceType = body.sourceType ?? 'github'
        service = {
            ...base,
            kind: 'application',
            source: {
                type: sourceType,
                repository: body.repository ?? '',
                branch: body.branch || 'main',
                buildPath: '/',
                image: body.image ?? '',
            },
            build: {
                type: body.buildType ?? 'nixpacks',
                dockerfilePath: 'Dockerfile',
                publishDirectory: 'dist',
                buildCommand: '',
                startCommand: '',
            },
            domains: [],
            ports: [],
            autoDeploy: sourceType === 'github',
            healthCheckPath: '/',
        } satisfies Application
    } else if (body.kind === 'database') {
        const engine: DatabaseEngine = body.engine ?? 'postgres'
        const defaults = DB_DEFAULTS[engine]
        service = {
            ...base,
            kind: 'database',
            engine,
            version: body.version || defaults.version,
            databaseName: engine === 'redis' ? '0' : slugify(body.name).replace(/-/g, '_') || 'app',
            databaseUser: body.databaseUser || defaults.user,
            databasePassword: body.databasePassword || randomPassword(),
            internalPort: defaults.port,
            externalPort: null,
            backupSchedule: { enabled: false, cron: '0 3 * * *', retention: 7, destinationId: null },
        } satisfies Database
    } else {
        service = {
            ...base,
            kind: 'compose',
            source: { type: 'git', repository: body.repository ?? '', branch: body.branch || 'main', buildPath: '/', image: '' },
            composePath: 'docker-compose.yml',
            composeFile: body.composeFile || 'services:\n  app:\n    image: nginx:alpine\n    restart: unless-stopped\n',
            domains: [],
            autoDeploy: false,
        } satisfies Compose
    }

    db.services.push(service)
    project.updatedAt = now()
    logActivity(
        'create',
        `${service.kind === 'database' ? 'Database' : service.kind === 'compose' ? 'Compose stack' : 'Application'} ${service.name} created in ${project.name}`,
    )
    if (service.kind === 'database') startDeployment(service, 'manual', 'Database provisioned')
    persist()
    return service
})

/* ------------------------------------------------------------------ */
/* Services                                                            */
/* ------------------------------------------------------------------ */

route('GET', '/services', () => db.services.map(summarize))

route('GET', '/services/:id', ({ params }) => find(db.services, params.id, 'Service'))

route('PATCH', '/services/:id', ({ params, body }) => {
    const idx = db.services.findIndex((s) => s.id === params.id)
    if (idx === -1) throw new HttpError(404, 'Service not found')
    const { id: _id, kind: _kind, projectId: _p, ...patch } = body ?? {}
    if (patch.name !== undefined) required(patch.name, 'Name')
    db.services[idx] = { ...deepMerge(db.services[idx], patch), updatedAt: now() }
    persist()
    return db.services[idx]
})

route('DELETE', '/services/:id', ({ params }) => {
    const svc = find(db.services, params.id, 'Service')
    db.services = db.services.filter((s) => s.id !== svc.id)
    db.deployments = db.deployments.filter((d) => d.serviceId !== svc.id)
    db.backups = db.backups.filter((b) => b.serviceId !== svc.id)
    logActivity('delete', `${svc.name} deleted`)
    persist()
    return null
})

route('POST', '/services/:id/actions/:action', ({ params }) => {
    const svc = find(db.services, params.id, 'Service')
    const server = find(db.servers, svc.serverId, 'Server')
    if (server.status !== 'online') throw new HttpError(503, `Server ${server.name} is unreachable`)

    switch (params.action) {
        case 'deploy':
            if (svc.kind === 'application' && svc.source.type !== 'docker' && !svc.source.repository) {
                throw new HttpError(422, 'Configure a repository before deploying')
            }
            if (svc.kind === 'application' && svc.source.type === 'docker' && !svc.source.image) {
                throw new HttpError(422, 'Configure a Docker image before deploying')
            }
            persist()
            return publicDeployment(startDeployment(svc))
        case 'stop':
            svc.status = 'stopped'
            logActivity('deploy', `${svc.name} stopped`)
            break
        case 'start':
            if (!svc.lastDeployedAt) throw new HttpError(422, 'Deploy this service at least once before starting it')
            svc.status = 'running'
            logActivity('deploy', `${svc.name} started`)
            break
        case 'restart':
            if (svc.status === 'idle') throw new HttpError(422, 'Service has not been deployed yet')
            svc.status = 'running'
            logActivity('deploy', `${svc.name} restarted`)
            break
        default:
            throw new HttpError(400, `Unknown action ${params.action}`)
    }
    svc.updatedAt = now()
    persist()
    return svc
})

route('GET', '/services/:id/deployments', ({ params }) => {
    find(db.services, params.id, 'Service')
    return db.deployments.filter((d) => d.serviceId === params.id).map(publicDeployment)
})

route('GET', '/services/:id/logs', ({ params, query }) => {
    const svc = find(db.services, params.id, 'Service')
    return runtimeLogs(svc, Number(query.get('limit') ?? 150))
})

/* Domains */

function domainService(id: string) {
    const svc = find(db.services, id, 'Service')
    if (svc.kind === 'database') throw new HttpError(400, 'Databases do not support domains')
    return svc
}

function validateDomain(svc: Application | Compose, body: Partial<Domain>, ignoreId?: string) {
    required(body.host, 'Host')
    if (!/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(body.host!)) throw new HttpError(422, 'Enter a valid hostname')
    const taken = db.services.some(
        (s) =>
            s.kind !== 'database' &&
            s.domains.some((d) => d.host === body.host && (d.path ?? '/') === (body.path ?? '/') && d.id !== ignoreId),
    )
    if (taken) throw new HttpError(409, `${body.host} is already used by another service`)
    void svc
}

route('POST', '/services/:id/domains', ({ params, body }) => {
    const svc = domainService(params.id)
    validateDomain(svc, body)
    const domain: Domain = {
        id: uid('dom_'),
        host: body.host.toLowerCase(),
        path: body.path || '/',
        port: Number(body.port) || 3000,
        https: body.https ?? true,
        certificate: body.https === false ? 'none' : (body.certificate ?? 'letsencrypt'),
    }
    svc.domains.push(domain)
    persist()
    return domain
})

route('PATCH', '/services/:id/domains/:domainId', ({ params, body }) => {
    const svc = domainService(params.id)
    const domain = find(svc.domains, params.domainId, 'Domain')
    validateDomain(svc, { ...domain, ...body }, domain.id)
    Object.assign(domain, body, { id: domain.id, certificate: body.https === false ? 'none' : (body.certificate ?? domain.certificate) })
    persist()
    return domain
})

route('DELETE', '/services/:id/domains/:domainId', ({ params }) => {
    const svc = domainService(params.id)
    svc.domains = svc.domains.filter((d) => d.id !== params.domainId)
    persist()
    return null
})

/* Backups */

route('GET', '/services/:id/backups', ({ params }) =>
    db.backups.filter((b) => b.serviceId === params.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
)

route('POST', '/services/:id/backups', ({ params }) => {
    const svc = find(db.services, params.id, 'Service')
    if (svc.kind !== 'database') throw new HttpError(400, 'Only databases can be backed up')
    if (svc.status !== 'running') throw new HttpError(422, 'Database must be running to create a backup')
    const ext = svc.engine === 'mongo' ? 'archive.gz' : svc.engine === 'redis' ? 'rdb' : 'sql.gz'
    const backup: Backup = {
        id: uid('bkp_'),
        serviceId: svc.id,
        status: 'running',
        filename: `${svc.appName}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${ext}`,
        sizeBytes: 0,
        destinationId: svc.backupSchedule.destinationId,
        trigger: 'manual',
        createdAt: now(),
    }
    db.backups.unshift(backup)
    persist()
    return backup
})

route('DELETE', '/backups/:id', ({ params }) => {
    find(db.backups, params.id, 'Backup')
    db.backups = db.backups.filter((b) => b.id !== params.id)
    persist()
    return null
})

/* ------------------------------------------------------------------ */
/* Deployments                                                         */
/* ------------------------------------------------------------------ */

route('GET', '/deployments', ({ query }) => {
    const status = query.get('status')
    const serviceKind = query.get('kind')
    const limit = Number(query.get('limit') ?? 100)
    return db.deployments
        .filter((d) => (!status || d.status === status) && (!serviceKind || d.serviceKind === serviceKind))
        .slice(0, limit)
        .map(publicDeployment)
})

route('GET', '/deployments/:id', ({ params }): DeploymentDetail => {
    const d = find(db.deployments, params.id, 'Deployment')
    const elapsed = Date.now() - new Date(d.createdAt).getTime()
    const done = d.status !== 'queued' && d.status !== 'building'
    const lines = d.script.filter((l) => done || l.offset <= elapsed)
    const logs = (
        d.status === 'cancelled'
            ? lines.filter((l) => l.offset <= new Date(d.finishedAt!).getTime() - new Date(d.createdAt).getTime())
            : lines
    ).map((l) => ({
        ts: new Date(new Date(d.createdAt).getTime() + l.offset).toISOString(),
        level: l.level,
        message: l.message,
    }))
    if (d.status === 'cancelled') logs.push({ ts: d.finishedAt!, level: 'warn', message: 'Deployment cancelled by user' })
    return { ...publicDeployment(d), logs }
})

route('POST', '/deployments/:id/cancel', ({ params }) => {
    const d = find(db.deployments, params.id, 'Deployment')
    if (d.status !== 'queued' && d.status !== 'building') throw new HttpError(409, 'Deployment is not running')
    d.status = 'cancelled'
    d.finishedAt = now()
    const svc = db.services.find((s) => s.id === d.serviceId)
    if (svc) svc.status = svc.lastDeployedAt ? 'running' : 'idle'
    persist()
    return publicDeployment(d)
})

/* ------------------------------------------------------------------ */
/* Servers                                                             */
/* ------------------------------------------------------------------ */

route('GET', '/servers', () => db.servers.map(withLiveMetrics))

route('GET', '/servers/:id', ({ params }) => {
    const server = find(db.servers, params.id, 'Server')
    return { ...withLiveMetrics(server), services: db.services.filter((s) => s.serverId === server.id).map(summarize) }
})

route('POST', '/servers', ({ body }) => {
    required(body?.name, 'Name')
    required(body?.ip, 'IP address')
    if (!/^(\d{1,3}\.){3}\d{1,3}$|^[a-z0-9.-]+$/i.test(body.ip)) throw new HttpError(422, 'Enter a valid IP address or hostname')
    const server: Server = {
        id: uid('srv_'),
        name: body.name.trim(),
        description: body.description ?? '',
        ip: body.ip.trim(),
        port: Number(body.port) || 22,
        username: body.username || 'root',
        sshKeyId: body.sshKeyId ?? null,
        status: 'provisioning',
        isLocal: false,
        os: 'Ubuntu 24.04 LTS',
        dockerVersion: '27.3.1',
        cpuCores: 2,
        memoryMb: 4096,
        diskGb: 80,
        metrics: { cpu: 18, memory: 34, disk: 12, networkIn: 120, networkOut: 80 },
        createdAt: now(),
    }
    db.servers.push(server)
    logActivity('server', `Server ${server.name} added`)
    persist()
    // Provisioning finishes after a few seconds
    setTimeout(() => {
        const s = db.servers.find((x) => x.id === server.id)
        if (s && s.status === 'provisioning') {
            s.status = 'online'
            logActivity('server', `Server ${s.name} is ready`)
            persist()
        }
    }, 6000)
    return server
})

route('PATCH', '/servers/:id', ({ params, body }) => {
    const server = find(db.servers, params.id, 'Server')
    Object.assign(server, { ...body, id: server.id, isLocal: server.isLocal })
    persist()
    return server
})

route('DELETE', '/servers/:id', ({ params }) => {
    const server = find(db.servers, params.id, 'Server')
    if (server.isLocal) throw new HttpError(400, 'The local server cannot be removed')
    if (db.services.some((s) => s.serverId === server.id)) throw new HttpError(409, 'Move or delete the services on this server first')
    db.servers = db.servers.filter((s) => s.id !== server.id)
    logActivity('server', `Server ${server.name} removed`)
    persist()
    return null
})

route('POST', '/servers/:id/validate', ({ params }) => {
    const server = find(db.servers, params.id, 'Server')
    const ok = server.status !== 'offline'
    return {
        ok,
        checks: [
            { name: 'SSH connection', ok },
            { name: 'Docker installed', ok, detail: ok ? `v${server.dockerVersion}` : undefined },
            { name: 'Docker Swarm initialized', ok },
            { name: 'Traefik running', ok },
            { name: 'Ports 80/443 open', ok },
        ],
    }
})

route('GET', '/servers/:id/metrics', ({ params, query }): MetricPoint[] => {
    const server = find(db.servers, params.id, 'Server')
    const range = query.get('range') ?? '1h'
    const span = range === '24h' ? 86_400_000 : range === '7d' ? 7 * 86_400_000 : 3_600_000
    const points = 60
    return Array.from({ length: points }, (_, i) => {
        const at = Date.now() - span + (span / (points - 1)) * i
        return { ts: new Date(at).toISOString(), ...serverMetrics(server, at) }
    })
})

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

route('GET', '/templates', () => TEMPLATES)

route('POST', '/templates/:id/deploy', ({ params, body }) => {
    const template = find(TEMPLATES, params.id, 'Template')
    required(body?.projectId, 'Project')
    const project = find(db.projects, body.projectId, 'Project')
    const server = find(db.servers, body.serverId ?? db.servers[0].id, 'Server')
    const service: Compose = {
        id: uid('svc_'),
        kind: 'compose',
        projectId: project.id,
        serverId: server.id,
        name: body.name || template.name,
        appName: `${slugify(template.id)}-${Math.random().toString(36).slice(2, 6)}`,
        description: template.description,
        status: 'idle',
        env: '',
        resources: { cpuLimit: null, memoryLimit: null, replicas: 1 },
        createdAt: now(),
        updatedAt: now(),
        lastDeployedAt: null,
        source: { type: 'git', repository: '', branch: 'main', buildPath: '/', image: '' },
        composePath: 'docker-compose.yml',
        composeFile: templateCompose(template),
        domains: [],
        autoDeploy: false,
    }
    db.services.push(service)
    project.updatedAt = now()
    logActivity('create', `${template.name} deployed from template into ${project.name}`)
    if (server.status === 'online') startDeployment(service, 'template', `Deploy ${template.name} template`)
    persist()
    return service
})

/* ------------------------------------------------------------------ */
/* Settings collections                                                */
/* ------------------------------------------------------------------ */

type CollectionKey = 'sshKeys' | 'gitProviders' | 'destinations' | 'notifications'

function collection(
    path: string,
    key: CollectionKey,
    prefix: string,
    build: (body: Record<string, unknown>) => object,
    requiredFields: string[],
) {
    route('GET', path, () => db[key])
    route('POST', path, ({ body }) => {
        requiredFields.forEach((f) => required(body?.[f], f.charAt(0).toUpperCase() + f.slice(1)))
        const item = { id: uid(prefix), createdAt: now(), ...build(body) }
        ;(db[key] as unknown as object[]).push(item)
        logActivity('settings', `${String(body.name ?? 'Item')} added`)
        persist()
        return item
    })
    route('PATCH', `${path}/:id`, ({ params, body }) => {
        const item = find(db[key] as unknown as { id: string }[], params.id)
        Object.assign(item, body, { id: item.id })
        persist()
        return item
    })
    route('DELETE', `${path}/:id`, ({ params }) => {
        find(db[key] as unknown as { id: string }[], params.id)
        ;(db as unknown as Record<string, { id: string }[]>)[key] = (db[key] as unknown as { id: string }[]).filter(
            (i) => i.id !== params.id,
        )
        persist()
        return null
    })
}

collection(
    '/ssh-keys',
    'sshKeys',
    'key_',
    (b) => ({
        name: b.name,
        publicKey: b.publicKey || `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${randomPassword(43)} ${b.name}`,
        fingerprint: `SHA256:${randomPassword(43)}`,
        lastUsedAt: null,
    }),
    ['name'],
)
collection('/git-providers', 'gitProviders', 'git_', (b) => ({ type: b.type ?? 'github', name: b.name, account: b.account ?? '' }), [
    'name',
    'account',
])
collection(
    '/destinations',
    'destinations',
    'dst_',
    (b) => ({ name: b.name, provider: b.provider ?? 's3', bucket: b.bucket, region: b.region || 'us-east-1', endpoint: b.endpoint ?? '' }),
    ['name', 'bucket'],
)
collection(
    '/notifications',
    'notifications',
    'ntf_',
    (b) => ({ type: b.type ?? 'webhook', name: b.name, target: b.target, events: b.events ?? ['deploy.failed'], enabled: true }),
    ['name', 'target'],
)

route('POST', '/notifications/:id/test', ({ params }) => {
    const channel = find(db.notifications, params.id, 'Notification channel')
    return { delivered: true, channel: channel.name }
})

route('POST', '/destinations/:id/test', ({ params }) => {
    const dest = find(db.destinations, params.id, 'Destination')
    return { ok: true, bucket: dest.bucket }
})

/* ------------------------------------------------------------------ */
/* System                                                              */
/* ------------------------------------------------------------------ */

route('POST', '/system/reset', () => {
    resetDb()
    return null
})
