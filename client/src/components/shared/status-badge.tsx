import { Badge } from '@/components/ui/badge'
import type { ServiceDeploymentStatus } from '@/lib/api/application'
import type { DeploymentStatus, ServerStatus, ServiceStatus } from '@/lib/api/types'
import { cn } from '@/lib/utils'

const SERVICE_STATUS_CONFIG: Record<
    ServiceStatus,
    { label: string; dotClass: string; badgeVariant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
    running: { label: 'Running', dotClass: 'bg-success', badgeVariant: 'secondary' },
    deploying: { label: 'Deploying', dotClass: 'bg-primary animate-pulse', badgeVariant: 'default' },
    stopped: { label: 'Stopped', dotClass: 'bg-muted-foreground', badgeVariant: 'outline' },
    failed: { label: 'Failed', dotClass: 'bg-destructive', badgeVariant: 'destructive' },
    idle: { label: 'Idle', dotClass: 'bg-muted-foreground/60', badgeVariant: 'outline' },
}

export function ServiceStatusBadge({ status, className }: { status: ServiceStatus; className?: string }) {
    const cfg = SERVICE_STATUS_CONFIG[status]
    return (
        <Badge variant={cfg.badgeVariant} className={cn('gap-1.5', className)}>
            <span className={cn('size-1.5 rounded-full', cfg.dotClass)} />
            {cfg.label}
        </Badge>
    )
}

const DEPLOYMENT_STATUS_CONFIG: Record<
    DeploymentStatus | ServiceDeploymentStatus,
    { label: string; dotClass: string; badgeVariant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
    queued: { label: 'Queued', dotClass: 'bg-muted-foreground animate-pulse', badgeVariant: 'outline' },
    building: { label: 'Building', dotClass: 'bg-primary animate-pulse', badgeVariant: 'default' },
    running: { label: 'Building', dotClass: 'bg-primary animate-pulse', badgeVariant: 'default' },
    success: { label: 'Ready', dotClass: 'bg-success', badgeVariant: 'secondary' },
    done: { label: 'Ready', dotClass: 'bg-success', badgeVariant: 'secondary' },
    failed: { label: 'Failed', dotClass: 'bg-destructive', badgeVariant: 'destructive' },
    error: { label: 'Failed', dotClass: 'bg-destructive', badgeVariant: 'destructive' },
    cancelled: { label: 'Cancelled', dotClass: 'bg-muted-foreground', badgeVariant: 'outline' },
}

export function DeploymentStatusBadge({ status, className }: { status: DeploymentStatus | ServiceDeploymentStatus; className?: string }) {
    const cfg = DEPLOYMENT_STATUS_CONFIG[status]
    return (
        <Badge variant={cfg.badgeVariant} className={cn('gap-1.5', className)}>
            <span className={cn('size-1.5 rounded-full', cfg.dotClass)} />
            {cfg.label}
        </Badge>
    )
}

const SERVER_STATUS_CONFIG: Record<
    ServerStatus,
    { label: string; dotClass: string; badgeVariant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
    online: { label: 'Online', dotClass: 'bg-success', badgeVariant: 'secondary' },
    provisioning: { label: 'Provisioning', dotClass: 'bg-primary animate-pulse', badgeVariant: 'default' },
    offline: { label: 'Offline', dotClass: 'bg-destructive', badgeVariant: 'destructive' },
}

export function ServerStatusBadge({ status, className }: { status: ServerStatus; className?: string }) {
    const cfg = SERVER_STATUS_CONFIG[status]
    return (
        <Badge variant={cfg.badgeVariant} className={cn('gap-1.5', className)}>
            <span className={cn('size-1.5 rounded-full', cfg.dotClass)} />
            {cfg.label}
        </Badge>
    )
}
