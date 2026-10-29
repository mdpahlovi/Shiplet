import { cn } from '@/lib/utils'
import * as React from 'react'

export function PageHeader({
    title,
    subtitle,
    actions,
    className,
}: {
    title: string
    subtitle?: string
    actions?: React.ReactNode
    className?: string
}) {
    return (
        <div className={cn('flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center', className)}>
            <div>
                <h1 className="text-foreground text-2xl font-semibold tracking-tight">{title}</h1>
                {subtitle && <p className="text-muted-foreground text-sm">{subtitle}</p>}
            </div>
            {actions}
        </div>
    )
}
