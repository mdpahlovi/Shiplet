import type { Server, ServicePod } from './api'

export { cn } from 'cn'

export function resolvePodSelection(currentPod: string | undefined, pods: readonly ServicePod[] | undefined): string | undefined {
    if (!pods || pods.length === 0) return undefined
    if (currentPod && pods.some((pod) => pod.name === currentPod)) {
        return currentPod
    }
    return pods[0]?.name
}

export function resolveContainerSelection(currentContainer: string | undefined, pod: ServicePod | undefined): string | undefined {
    if (!pod) return undefined
    const allContainers = [...pod.containers, ...pod.initContainers]
    if (allContainers.length === 0) return undefined
    if (currentContainer && allContainers.includes(currentContainer)) {
        return currentContainer
    }
    return pod.containers[0] ?? pod.initContainers[0]
}

export function podStatusBadgeClass(status: string): string {
    const green = 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
    const red = 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20'
    const blue = 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/20'
    const amber = 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20'

    if (status === 'Running') return green
    if (status === 'Completed' || status === 'Succeeded') return 'bg-muted text-muted-foreground border-border'

    if (status.startsWith('Init:')) {
        return /^Init:\d+\/\d+$/.test(status) ? blue : red
    }
    if (status === 'PodInitializing') return blue

    if (status === 'Pending' || status === 'ContainerCreating' || status === 'SchedulingGated' || status === 'NotReady') {
        return amber
    }

    if (status === 'Unknown' || status === '') return 'bg-muted text-muted-foreground border-border'
    return red
}

export function namespaceStatusBadgeClass(status: string): string {
    const green = 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
    const amber = 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20'
    const red = 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20'
    const muted = 'bg-muted text-muted-foreground border-border'

    if (status === 'Active') return green
    if (status === 'Terminating') return amber
    if (status === 'Missing') return red
    return muted
}

export function workloadStatusBadgeClass(status: string): string {
    const green = 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
    const blue = 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/20'
    const amber = 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20'
    const red = 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20'
    const muted = 'bg-muted text-muted-foreground border-border'

    if (status === 'Healthy') return green
    if (status === 'Progressing') return blue
    if (status === 'Terminating') return amber
    if (status === 'Failed' || status === 'Missing') return red
    return muted
}

export function nodeRoleBadgeClass(role: string): string {
    const blue = 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/20'
    const muted = 'bg-muted text-muted-foreground border-border'

    if (role === 'Control Plane') return blue
    return muted
}

export function resolveServerSelection(currentServer: string | undefined, servers: readonly Server[] | undefined): string | undefined {
    if (!servers || servers.length === 0) return undefined
    if (currentServer && servers.some((server) => server.id === currentServer)) {
        return currentServer
    }
    return servers[0]?.id
}
