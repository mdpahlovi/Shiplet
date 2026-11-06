import { PageHeader } from '@/components/layout/page-header'
import { LogViewer } from '@/components/services/log-viewer'
import { DeploymentStatusBadge } from '@/components/shared/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { toast } from '@/components/ui/toast'
import type { DeploymentStatus } from '@/lib/api'
import { api } from '@/lib/api'
import { formatDuration, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ArrowUpRight, CloseCircle, CpuBolt, Database, Layers, TerminalSquare } from 'reicon-react'

export const Route = createFileRoute('/__main/deployments')({
    component: GlobalDeploymentsPage,
})

const STATUS_FILTERS: { value: 'all' | DeploymentStatus; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'building', label: 'Building' },
    { value: 'success', label: 'Ready' },
    { value: 'failed', label: 'Failed' },
    { value: 'cancelled', label: 'Cancelled' },
]

function GlobalDeploymentsPage() {
    const queryClient = useQueryClient()
    const [statusFilter, setStatusFilter] = useState<'all' | DeploymentStatus>('all')
    const [selectedId, setSelectedId] = useState<string | null>(null)

    const { data: deployments = [] } = useQuery({
        queryKey: ['deployments', statusFilter],
        queryFn: () =>
            api.deployments.list({
                status: statusFilter === 'all' ? undefined : statusFilter,
                limit: 50,
            }),
        refetchInterval: 2000,
    })

    useEffect(() => {
        if (!selectedId && deployments.length > 0) {
            setSelectedId(deployments[0].id)
        }
    }, [deployments, selectedId])

    const activeId = selectedId ?? deployments[0]?.id ?? null

    const { data: detail } = useQuery({
        queryKey: ['deployment', activeId],
        queryFn: () => api.deployments.get(activeId!),
        enabled: Boolean(activeId),
        refetchInterval: (query) => {
            const st = query.state.data?.status
            return st === 'queued' || st === 'building' ? 800 : false
        },
    })

    const cancelMutation = useMutation({
        mutationFn: (id: string) => api.deployments.cancel(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['deployments'] })
            await queryClient.invalidateQueries({ queryKey: ['deployment', activeId] })
            toast.add({ type: 'info', title: 'Deployment cancelled' })
        },
    })

    return (
        <div className="flex flex-col gap-4">
            <PageHeader
                title="Deployments"
                subtitle="Real-time build queue, commit logs and container rollouts across every project."
            />

            <div className="bg-card flex w-max flex-wrap items-center gap-1 rounded-full p-1">
                {STATUS_FILTERS.map((f) => (
                    <button
                        key={f.value}
                        type="button"
                        onClick={() => setStatusFilter(f.value)}
                        className={cn(
                            'flex h-8 items-center rounded-full px-4 text-xs font-semibold transition-colors',
                            statusFilter === f.value
                                ? 'bg-primary text-primary-foreground shadow-xs'
                                : 'text-muted-foreground hover:text-foreground',
                        )}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            <div className="grid gap-4 lg:grid-cols-12">
                <Card className="lg:col-span-5">
                    <CardHeader>
                        <CardTitle className="text-base font-semibold">Build Queue & History</CardTitle>
                        <CardDescription>Click any deployment to inspect its build output</CardDescription>
                    </CardHeader>
                    <CardContent className="max-h-128 overflow-y-auto">
                        <div className="flex flex-col gap-2">
                            {deployments.map((dep) => {
                                const selected = dep.id === activeId
                                return (
                                    <button
                                        key={dep.id}
                                        type="button"
                                        onClick={() => setSelectedId(dep.id)}
                                        className={cn(
                                            'flex flex-col gap-2 rounded-xl border p-3 text-left transition-colors',
                                            selected
                                                ? 'border-primary bg-primary/5'
                                                : 'border-border bg-muted/30 hover:bg-muted/60',
                                        )}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex min-w-0 items-center gap-2.5">
                                                <div className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-lg">
                                                    {dep.serviceKind === 'database' ? (
                                                        <Database size={14} />
                                                    ) : dep.serviceKind === 'compose' ? (
                                                        <Layers size={14} />
                                                    ) : (
                                                        <CpuBolt size={14} />
                                                    )}
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-foreground truncate text-xs font-semibold">{dep.serviceName}</p>
                                                    <p className="text-muted-foreground truncate text-[11px]">{dep.title}</p>
                                                </div>
                                            </div>
                                            <DeploymentStatusBadge status={dep.status} />
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                            <div className="flex items-center gap-1.5">
                                                {dep.commit ? (
                                                    <code className="bg-muted rounded px-1.5 py-0.5 font-mono">
                                                        {dep.commit.sha.slice(0, 7)}
                                                    </code>
                                                ) : null}
                                                <Badge variant="outline" className="capitalize">
                                                    {dep.trigger}
                                                </Badge>
                                            </div>
                                            <span className="text-muted-foreground">
                                                {formatRelativeTime(dep.createdAt)} · {formatDuration(dep.startedAt, dep.finishedAt)}
                                            </span>
                                        </div>
                                    </button>
                                )
                            })}
                        </div>
                    </CardContent>
                </Card>

                <div className="flex flex-col gap-3 lg:col-span-7">
                    {detail ? (
                        <>
                            <Card size="sm">
                                <CardHeader>
                                    <div className="flex items-center gap-2.5">
                                        <TerminalSquare size={18} className="text-primary" />
                                        <div>
                                            <CardTitle className="text-sm font-semibold">
                                                {detail.serviceName} — {detail.title}
                                            </CardTitle>
                                            <CardDescription className="font-mono text-xs">
                                                {detail.id} · {formatDuration(detail.startedAt, detail.finishedAt)}
                                            </CardDescription>
                                        </div>
                                    </div>
                                    <CardAction>
                                        <div className="flex items-center gap-2">
                                            <DeploymentStatusBadge status={detail.status} />
                                            {detail.status === 'queued' || detail.status === 'building' ? (
                                                <Button
                                                    variant="destructive"
                                                    size="xs"
                                                    onClick={() => cancelMutation.mutate(detail.id)}
                                                >
                                                    <CloseCircle data-icon="inline-start" />
                                                    Cancel
                                                </Button>
                                            ) : null}
                                            <Button
                                                variant="outline"
                                                size="xs"
                                                render={
                                                    <Link
                                                        to="/projects/$projectId/services/$serviceId"
                                                        params={{ projectId: detail.projectId, serviceId: detail.serviceId }}
                                                    />
                                                }
                                            >
                                                Service
                                                <ArrowUpRight data-icon="inline-end" />
                                            </Button>
                                        </div>
                                    </CardAction>
                                </CardHeader>
                            </Card>

                            <LogViewer
                                title={`Deployment Log — ${detail.id}`}
                                lines={detail.logs}
                                isStreaming={detail.status === 'queued' || detail.status === 'building'}
                            />
                        </>
                    ) : (
                        <LogViewer title="Deployment Log" lines={[]} emptyMessage="Select a deployment on the left." />
                    )}
                </div>
            </div>
        </div>
    )
}
