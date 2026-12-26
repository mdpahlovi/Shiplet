import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { RegisteredRouter, ValidateLinkOptions } from '@tanstack/react-router'
import { Link, useCanGoBack, useRouter } from '@tanstack/react-router'
import * as React from 'react'
import { ArrowLeft } from 'reicon-react'

function BackButton({ back }: { back: ValidateLinkOptions }) {
    const router = useRouter()
    const canGoBack = useCanGoBack()

    if (canGoBack) {
        return (
            <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label="Go back"
                title="Go back"
                onClick={() => router.history.back()}
            >
                <ArrowLeft />
            </Button>
        )
    }

    return (
        <Button variant="secondary" size="icon" aria-label="Go back" title="Go back" nativeButton={false} render={<Link {...back} />}>
            <ArrowLeft />
        </Button>
    )
}

export interface PageHeaderProps<TRouter extends RegisteredRouter = RegisteredRouter, TOptions = unknown> {
    title: string
    subtitle?: string
    actions?: React.ReactNode
    back?: ValidateLinkOptions<TRouter, TOptions>
    className?: string
}

export function PageHeader<TRouter extends RegisteredRouter, TOptions>(props: PageHeaderProps<TRouter, TOptions>): React.ReactNode
export function PageHeader({ title, subtitle, actions, back, className }: PageHeaderProps): React.ReactNode {
    return (
        <div className={cn('flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center', className)}>
            <div className="flex items-center gap-4">
                {back ? <BackButton back={back} /> : null}
                <div>
                    <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
                    {subtitle && <p className="text-muted-foreground text-sm">{subtitle}</p>}
                </div>
            </div>
            {actions}
        </div>
    )
}
