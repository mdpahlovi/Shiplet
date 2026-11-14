import type { LogLine, Service } from '@/lib/api/types'
import { pick } from './utils'

export type ScriptLine = { offset: number; level: LogLine['level']; message: string }

const QUEUE_MS = 1500

/** Build the log "script" for a deployment. Each line becomes visible `offset` ms after the deployment starts. */
export function buildDeployScript(
    service: Service,
    sha: string | null,
    outcome: 'success' | 'failed',
): { script: ScriptLine[]; durationMs: number } {
    const lines: Array<[LogLine['level'], string]> = []
    const short = sha?.slice(0, 7)

    lines.push(['info', `Initializing deployment for ${service.appName}`])
    lines.push(['debug', `Target server: ${service.serverId}`])

    if (service.kind === 'application') {
        const { source, build } = service
        if (source.type === 'docker') {
            lines.push(['info', `Pulling image ${source.image}`])
            lines.push(['debug', `${source.image}: Pulling from library`])
            lines.push(['debug', 'Digest: sha256:4f1d0c7a2b9e…'])
            lines.push(['info', `Status: Downloaded newer image for ${source.image}`])
        } else {
            lines.push(['info', `Cloning ${source.repository} (branch: ${source.branch})`])
            lines.push(['debug', `Checked out commit ${short}`])
            if (build.type === 'nixpacks') {
                lines.push(['info', 'Detected build pack: Nixpacks'])
                lines.push(['debug', '╔════════ Nixpacks v1.29.0 ════════╗'])
                lines.push(['debug', '║ setup      │ nodejs_20, npm-9_x   ║'])
                lines.push(['debug', `║ install    │ npm ci              ║`])
                lines.push(['debug', `║ build      │ ${build.buildCommand || 'npm run build'}`])
                lines.push(['debug', `║ start      │ ${build.startCommand || 'npm start'}`])
                lines.push(['debug', '╚══════════════════════════════════╝'])
                lines.push(['info', 'Installing dependencies'])
                lines.push(['debug', 'added 1284 packages in 21s'])
                lines.push(['info', 'Running build command'])
                lines.push(['debug', '✓ Compiled successfully'])
                lines.push(['debug', '✓ Generating static pages (24/24)'])
            } else if (build.type === 'dockerfile') {
                lines.push(['info', `Building with Dockerfile at ${build.dockerfilePath}`])
                lines.push(['debug', '#1 [internal] load build definition from Dockerfile'])
                lines.push(['debug', '#2 [internal] load metadata for docker.io/library/node:20-alpine'])
                lines.push(['debug', '#5 [deps 2/3] COPY package.json bun.lock ./'])
                lines.push(['debug', '#6 [deps 3/3] RUN bun install --frozen-lockfile'])
                lines.push(['debug', '#9 [build 3/3] RUN bun run build'])
                lines.push(['debug', '#12 exporting to image'])
            } else if (build.type === 'static') {
                lines.push(['info', 'Building static site'])
                lines.push(['debug', `Running: ${build.buildCommand || 'npm run build'}`])
                lines.push(['debug', `Publishing directory ${build.publishDirectory}`])
                lines.push(['debug', 'Generating nginx configuration'])
            } else {
                lines.push(['info', 'Building with Cloud Native Buildpacks (heroku/builder:24)'])
                lines.push(['debug', '===> DETECTING'])
                lines.push(['debug', '===> BUILDING'])
                lines.push(['debug', '===> EXPORTING'])
            }
        }
    } else if (service.kind === 'compose') {
        lines.push(['info', `Reading compose file ${service.composePath}`])
        lines.push(['debug', 'Validating docker-compose.yml'])
        lines.push(['info', 'Pulling service images'])
        lines.push(['debug', 'Network shiplet-network  Created'])
    } else {
        lines.push(['info', `Pulling ${service.engine}:${service.version}`])
        lines.push(['debug', `Creating volume ${service.appName}-data`])
        lines.push(['info', 'Configuring credentials'])
    }

    if (outcome === 'failed') {
        lines.push(['warn', 'Process exited with non-zero status'])
        lines.push([
            'error',
            pick(
                [
                    'Error: Cannot find module "./dist/server.js"',
                    'ERROR: failed to solve: process "/bin/sh -c bun run build" did not complete successfully: exit code 1',
                    'Health check failed after 5 attempts (GET /health → 502)',
                ],
                service.id + (sha ?? ''),
            ),
        ])
        lines.push(['error', 'Deployment failed ✗'])
    } else {
        lines.push(['info', 'Pushing image to internal registry'])
        lines.push(['info', 'Starting container'])
        lines.push(['debug', `Container ${service.appName}-${Math.random().toString(16).slice(2, 8)} started`])
        if (service.kind !== 'database') lines.push(['info', 'Updating Traefik routes'])
        lines.push(['info', 'Health check passed'])
        lines.push(['info', 'Deployment successful ✓'])
    }

    const step = 600 + Math.floor(Math.random() * 500)
    const script = lines.map(([level, message], i) => ({ offset: QUEUE_MS + i * step, level, message }))
    return { script, durationMs: QUEUE_MS + lines.length * step }
}

export const QUEUE_DURATION = QUEUE_MS

/* ------------------------------------------------------------------ */
/* Runtime container logs                                              */
/* ------------------------------------------------------------------ */

const RUNTIME_MESSAGES: Record<string, Array<[LogLine['level'], string]>> = {
    application: [
        ['info', 'GET / 200 12ms'],
        ['info', 'GET /api/products 200 48ms'],
        ['info', 'POST /api/cart 201 31ms'],
        ['info', 'GET /_next/static/chunks/main.js 304 2ms'],
        ['debug', 'Cache hit: products:list'],
        ['warn', 'Slow query detected (412ms): SELECT * FROM orders WHERE …'],
        ['info', 'GET /health 200 1ms'],
        ['error', 'Unhandled rejection: ECONNRESET upstream payment gateway'],
        ['info', 'GET /api/session 200 9ms'],
    ],
    database: [
        ['info', 'checkpoint starting: time'],
        ['info', 'checkpoint complete: wrote 42 buffers (0.3%)'],
        ['debug', 'connection received: host=10.0.1.12 port=51234'],
        ['info', 'connection authorized: user=app database=app'],
        ['warn', 'too many connections for role "app" (limit 100)'],
        ['debug', 'autovacuum: processing table "public.events"'],
    ],
    compose: [
        ['info', 'worker | Processing job #8812 (send-email)'],
        ['info', 'web    | GET / 200 22ms'],
        ['debug', 'redis  | Background saving started'],
        ['info', 'worker | Job #8812 completed in 340ms'],
        ['warn', 'web    | Retrying webhook delivery (attempt 2)'],
    ],
}

/** Stable-but-moving runtime logs: a new line roughly every 2 seconds. */
export function runtimeLogs(service: Service, limit = 150): LogLine[] {
    if (service.status !== 'running') return []
    const messages = RUNTIME_MESSAGES[service.kind]
    const tick = Math.floor(Date.now() / 2000)
    const lines: LogLine[] = []
    for (let i = limit - 1; i >= 0; i--) {
        const t = tick - i
        const [level, message] = pick(messages, `${service.id}:${t}`)
        lines.push({ ts: new Date(t * 2000).toISOString(), level, message })
    }
    return lines
}
