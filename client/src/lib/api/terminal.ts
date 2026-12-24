import { apiPrefix } from './base'

export type TerminalShell = 'auto' | '/bin/bash' | '/bin/sh'

export type PodTerminalTarget = {
    serviceId?: string
    podName: string
    container: string
    shell: TerminalShell
}

export type ServerTerminalTarget = {
    serverId: string
    shell: TerminalShell
}

export type TerminalClientMessage = { type: 'input'; data: string } | { type: 'resize'; cols: number; rows: number } | { type: 'ping' }

export type TerminalServerMessage = { type: 'ready' } | { type: 'exit'; message: string } | { type: 'error'; message: string }

function buildSocketUrl(path: string, params: URLSearchParams) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${proto}//${window.location.host}${apiPrefix}${path}?${params.toString()}`
}

export const terminalApi = {
    podSocketUrl: (target: PodTerminalTarget, size: { cols: number; rows: number }) => {
        const params = new URLSearchParams({
            podName: target.podName,
            container: target.container,
            shell: target.shell,
            cols: String(size.cols),
            rows: String(size.rows),
        })
        if (target.serviceId) {
            params.set('serviceId', target.serviceId)
        }
        return buildSocketUrl('/terminal/pod', params)
    },
    serverSocketUrl: (target: ServerTerminalTarget, size: { cols: number; rows: number }) => {
        const params = new URLSearchParams({
            serverId: target.serverId,
            shell: target.shell,
            cols: String(size.cols),
            rows: String(size.rows),
        })
        return buildSocketUrl('/terminal/server', params)
    },
}
