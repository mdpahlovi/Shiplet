import { Badge } from '@/components/ui/badge'
import type { ServiceDeploymentStatus } from '@/lib/api/application'
import { cn } from '@/lib/utils'

export type ServerStatus = 'online' | 'connecting' | 'offline'

const STATUS_BADGE_CLASSES = {
    green: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
    red: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20',
    blue: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/20',
    amber: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20',
    muted: 'bg-muted text-muted-foreground border-border',
} as const

const DEPLOYMENT_STATUS_CONFIG: Record<ServiceDeploymentStatus, { label: string; badgeClass: string }> = {
    running: { label: 'Building', badgeClass: STATUS_BADGE_CLASSES.blue },
    done: { label: 'Ready', badgeClass: STATUS_BADGE_CLASSES.green },
    error: { label: 'Failed', badgeClass: STATUS_BADGE_CLASSES.red },
    cancelled: { label: 'Cancelled', badgeClass: STATUS_BADGE_CLASSES.muted },
}

export function DeploymentStatusBadge({ status, className }: { status: ServiceDeploymentStatus; className?: string }) {
    const config = DEPLOYMENT_STATUS_CONFIG[status]
    return (
        <Badge variant="outline" className={cn(config.badgeClass, className)}>
            {config.label}
        </Badge>
    )
}

const SERVER_STATUS_CONFIG: Record<ServerStatus, { label: string; badgeClass: string }> = {
    online: { label: 'Online', badgeClass: STATUS_BADGE_CLASSES.green },
    connecting: { label: 'Connecting', badgeClass: STATUS_BADGE_CLASSES.amber },
    offline: { label: 'Offline', badgeClass: STATUS_BADGE_CLASSES.red },
}

export function ServerStatusBadge({ status, className }: { status: ServerStatus; className?: string }) {
    const config = SERVER_STATUS_CONFIG[status]
    return (
        <Badge variant="outline" className={cn(config.badgeClass, className)}>
            {config.label}
        </Badge>
    )
}
