import { DeploymentStatusBadge } from '@/components/shared/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { formatDuration, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { CloseCircle, Rocket2, TerminalSquare } from 'reicon-react'
import { LogViewer } from './log-viewer'

export function DeploymentsPanel({
    serviceId,
    onDeploy,
    isDeploying,
}: {
    serviceId: string
    onDeploy: () => void
    isDeploying?: boolean
}) {
    const queryClient = useQueryClient()
    const [selectedId, setSelectedId] = useState<string | null>(null)

    const { data: deployments = [] } = useQuery({
        queryKey: ['service-deployments', serviceId],
        queryFn: () => api.services.deployments(serviceId),
        refetchInterval: 1500,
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
            await queryClient.invalidateQueries({ queryKey: ['service-deployments', serviceId] })
            await queryClient.invalidateQueries({ queryKey: ['deployment', activeId] })
            await queryClient.invalidateQueries({ queryKey: ['service', serviceId] })
            toast.add({ type: 'info', title: 'Deployment cancelled' })
        },
    })

    return (
        <div className="grid gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-5">
                <CardHeader>
                    <div>
                        <CardTitle className="text-base font-semibold">Deployment History</CardTitle>
                        <CardDescription>{deployments.length} total builds</CardDescription>
                    </div>
                    <CardAction>
                        <Button size="xs" onClick={onDeploy} disabled={isDeploying}>
                            <Rocket2 data-icon="inline-start" />
                            Deploy Now
                        </Button>
                    </CardAction>
                </CardHeader>

                <CardContent className="max-h-112 overflow-y-auto">
                    {deployments.length === 0 ? (
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Rocket2 />
                                </EmptyMedia>
                                <EmptyTitle>No deployments yet</EmptyTitle>
                                <EmptyDescription>Trigger your first deployment to build and start the container.</EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                <Button size="sm" onClick={onDeploy}>
                                    <Rocket2 data-icon="inline-start" />
                                    Trigger First Deploy
                                </Button>
                            </EmptyContent>
                        </Empty>
                    ) : (
                        <div className="flex flex-col gap-2">
                            {deployments.map((dep) => {
                                const isSelected = dep.id === activeId
                                return (
                                    <button
                                        key={dep.id}
                                        type="button"
                                        onClick={() => setSelectedId(dep.id)}
                                        className={cn(
                                            'flex flex-col gap-2 rounded-xl border p-3 text-left transition-colors',
                                            isSelected
                                                ? 'border-primary bg-primary/5'
                                                : 'border-border bg-muted/30 hover:bg-muted/60',
                                        )}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="text-foreground truncate text-xs font-semibold">{dep.title}</p>
                                                <p className="text-muted-foreground text-[11px]">
                                                    {formatRelativeTime(dep.createdAt)} · {formatDuration(dep.startedAt, dep.finishedAt)}
                                                </p>
                                            </div>
                                            <DeploymentStatusBadge status={dep.status} />
                                        </div>

                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {dep.commit ? (
                                                <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-[11px]">
                                                    {dep.commit.sha.slice(0, 7)}
                                                </code>
                                            ) : null}
                                            <Badge variant="outline" className="capitalize">
                                                {dep.trigger}
                                            </Badge>
                                        </div>
                                    </button>
                                )
                            })}
                        </div>
                    )}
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
                                        <CardTitle className="text-sm font-semibold">{detail.title}</CardTitle>
                                        <CardDescription className="font-mono text-xs">
                                            ID: {detail.id} ·Duration: {formatDuration(detail.startedAt, detail.finishedAt)}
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
                                                disabled={cancelMutation.isPending}
                                            >
                                                <CloseCircle data-icon="inline-start" />
                                                Cancel
                                            </Button>
                                        ) : null}
                                    </div>
                                </CardAction>
                            </CardHeader>
                        </Card>

                        <LogViewer
                            title={`Build Output — ${detail.id}`}
                            lines={detail.logs}
                            isStreaming={detail.status === 'queued' || detail.status === 'building'}
                            emptyMessage="Waiting for build output..."
                        />
                    </>
                ) : (
                    <LogViewer title="Build Output" lines={[]} emptyMessage="Select a deployment to inspect its build logs." />
                )}
            </div>
        </div>
    )
}
