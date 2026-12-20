import { apiPrefix } from './base'

export type TerminalShell = 'auto' | '/bin/bash' | '/bin/sh'

export type TerminalTarget = {
    serviceId?: string
    podName: string
    container: string
    shell: TerminalShell
}

export type TerminalClientMessage = { type: 'input'; data: string } | { type: 'resize'; cols: number; rows: number } | { type: 'ping' }

export type TerminalServerMessage = { type: 'ready' } | { type: 'exit'; message: string } | { type: 'error'; message: string }

export const terminalApi = {
    socketUrl: (target: TerminalTarget, size: { cols: number; rows: number }) => {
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
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
        return `${proto}//${window.location.host}${apiPrefix}/terminal?${params.toString()}`
    },
}
