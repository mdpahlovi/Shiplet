import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, Service, ServiceKind, ServicePod } from '@/lib/api'
import { servicesApi } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { cn, podStatusBadgeClass } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, RotateCw, Server } from 'lucide-react'
import { useState } from 'react'

const INSTANCE_COPY: Record<ServiceKind, { error: string; empty: string }> = {
    application: {
        error: 'Unable to load pods for this application.',
        empty: 'No running or pending pods were found. Wait for an active rollout or trigger a deployment.',
    },
    database: {
        error: 'Unable to load pods for this database.',
        empty: 'No running or pending pods were found for this database.',
    },
    template: {
        error: 'Unable to load pods for this template.',
        empty: 'No running or pending pods were found for this template.',
    },
}

export function InstancePanel({ service }: { service: Service }) {
    const queryClient = useQueryClient()
    const [restartTarget, setRestartTarget] = useState<ServicePod | null>(null)

    const {
        data: resourceData,
        isLoading,
        isFetching,
        isError,
        refetch,
    } = useQuery({
        queryKey: ['service-resource', service.id],
        queryFn: () => servicesApi.resource(service.id),
        refetchInterval: 5000,
    })
    const pods = resourceData?.data.data.pods ?? []
    const copy = INSTANCE_COPY[service.kind]

    const restartMutation = useMutation({
        mutationFn: (podName: string) => servicesApi.restartPod(service.id, podName),
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['service-resource', service.id] })
            setRestartTarget(null)
            toast.add({ type: 'success', title: 'Pod restarting', description: response.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to restart pod', description: error.message })
        },
    })

    return (
        <>
            <Card>
                <CardHeader>
                    <CardTitle>Pods</CardTitle>
                    <CardDescription>
                        Active Kubernetes pods backing <code className="font-mono">{service.releaseName}</code>.
                    </CardDescription>
                    <CardAction>
                        <Button variant="ghost" size="xs" onClick={() => void refetch()} disabled={isFetching} title="Refresh pods">
                            <RefreshCw data-icon="inline-start" className={cn('size-3.5', isFetching && 'animate-spin')} />
                            Refresh
                        </Button>
                    </CardAction>
                </CardHeader>
                <CardContent>
                    {isLoading ? (
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-10 w-full rounded-lg" />
                            <Skeleton className="h-10 w-full rounded-lg" />
                        </div>
                    ) : isError ? (
                        <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                            <p className="text-muted-foreground text-sm">{copy.error}</p>
                            <Button variant="outline" size="xs" onClick={() => void refetch()}>
                                Retry
                            </Button>
                        </div>
                    ) : pods.length === 0 ? (
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Server />
                                </EmptyMedia>
                                <EmptyTitle>No pods found</EmptyTitle>
                                <EmptyDescription>{copy.empty}</EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Name</TableHead>
                                    <TableHead>Ready</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Restarts</TableHead>
                                    <TableHead>IP</TableHead>
                                    <TableHead>Node</TableHead>
                                    <TableHead>Created</TableHead>
                                    {service.canManage ? <TableHead className="text-right">Actions</TableHead> : null}
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {pods.map((pod) => {
                                    const isRestarting = restartMutation.isPending && restartMutation.variables === pod.name
                                    return (
                                        <TableRow key={pod.name}>
                                            <TableCell>{pod.name}</TableCell>
                                            <TableCell>
                                                {pod.ready.ready}/{pod.ready.total}
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant="outline" className={podStatusBadgeClass(pod.status)}>
                                                    {pod.status}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>
                                                {pod.restarts} {pod.lastRestartAt ? `(${formatRelativeTime(pod.lastRestartAt)})` : ''}
                                            </TableCell>
                                            <TableCell>{pod.ip ?? '—'}</TableCell>
                                            <TableCell>{pod.node ?? '—'}</TableCell>
                                            <TableCell>{pod.createdAt ? formatRelativeTime(pod.createdAt) : '—'}</TableCell>
                                            {service.canManage ? (
                                                <TableCell className="text-right">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-xs"
                                                        title="Restart pod"
                                                        aria-label={`Restart ${pod.name}`}
                                                        className="text-muted-foreground hover:text-foreground"
                                                        disabled={pod.status === 'Terminating' || restartMutation.isPending}
                                                        onClick={() => setRestartTarget(pod)}
                                                    >
                                                        <RotateCw className={cn(isRestarting && 'animate-spin')} />
                                                    </Button>
                                                </TableCell>
                                            ) : null}
                                        </TableRow>
                                    )
                                })}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>
            </Card>

            <AlertDialog open={Boolean(restartTarget)} onOpenChange={(open) => !open && setRestartTarget(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Restart pod?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will terminate <code className="font-mono">{restartTarget?.name}</code> so Kubernetes can recreate it.
                            Active connections to this pod will be interrupted.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={restartMutation.isPending || !restartTarget}
                            onClick={() => restartTarget && restartMutation.mutate(restartTarget.name)}
                        >
                            {restartMutation.isPending ? 'Restarting...' : 'Restart Pod'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
