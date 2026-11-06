import { PageHeader } from '@/components/layout/page-header'
import { ServerStatusBadge, ServiceStatusBadge } from '@/components/shared/status-badge'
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
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { CheckCircle, CloseCircle, CpuBolt, Database, Layers, ShieldCheck, Trash } from 'reicon-react'

export const Route = createFileRoute('/__main/servers/$serverId')({
    component: ServerDetailPage,
})

function ServerDetailPage() {
    const { serverId } = Route.useParams()
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const [range, setRange] = useState<'1h' | '24h' | '7d'>('1h')
    const [deleteOpen, setDeleteOpen] = useState(false)

    const { data: server, isLoading } = useQuery({
        queryKey: ['server', serverId],
        queryFn: () => api.servers.get(serverId),
        refetchInterval: 3000,
    })

    const { data: metrics = [] } = useQuery({
        queryKey: ['server-metrics', serverId, range],
        queryFn: () => api.servers.metrics(serverId, range),
        refetchInterval: 5000,
    })

    const { data: validation, refetch: runValidation, isFetching: isValidating } = useQuery({
        queryKey: ['server-validate', serverId],
        queryFn: () => api.servers.validate(serverId),
    })

    const deleteMutation = useMutation({
        mutationFn: () => api.servers.remove(serverId),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['servers'] })
            toast.add({ type: 'info', title: 'Server removed' })
            await navigate({ to: '/servers' })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Cannot remove server' })
            setDeleteOpen(false)
        },
    })

    if (isLoading || !server) {
        return (
            <div className="flex flex-col gap-4">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-80 w-full rounded-lg" />
            </div>
        )
    }

    const sampled = metrics.filter((_, i) => i % 2 === 0)

    return (
        <div className="flex flex-col gap-4">
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink render={<Link to="/servers" />}>Servers</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage>{server.name}</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            <PageHeader
                title={server.name}
                subtitle={`${server.ip}:${server.port} · ${server.os} · Docker ${server.dockerVersion}`}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <ServerStatusBadge status={server.status} />
                        <Button variant="outline" size="sm" onClick={() => void runValidation()} disabled={isValidating}>
                            <ShieldCheck data-icon="inline-start" />
                            {isValidating ? 'Checking...' : 'Re-validate Node'}
                        </Button>
                        {!server.isLocal ? (
                            <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
                                <Trash data-icon="inline-start" />
                                Remove
                            </Button>
                        ) : null}
                    </div>
                }
            />

            {/* Resource gauges */}
            <div className="grid gap-4 sm:grid-cols-3">
                <Card>
                    <CardHeader>
                        <CardDescription>CPU Utilization ({server.cpuCores} vCPU)</CardDescription>
                        <CardTitle className="font-mono text-2xl font-bold">{server.metrics.cpu}%</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Progress value={server.metrics.cpu} />
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardDescription>Memory ({Math.round(server.memoryMb / 1024)} GB RAM)</CardDescription>
                        <CardTitle className="font-mono text-2xl font-bold">{server.metrics.memory}%</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Progress value={server.metrics.memory} />
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardDescription>Disk Storage ({server.diskGb} GB SSD)</CardDescription>
                        <CardTitle className="font-mono text-2xl font-bold">{server.metrics.disk}%</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Progress value={server.metrics.disk} />
                    </CardContent>
                </Card>
            </div>

            {/* Historical Telemetry + Node Diagnostics */}
            <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader>
                        <div>
                            <CardTitle className="text-base font-semibold">Telemetry History</CardTitle>
                            <CardDescription>CPU and Memory utilization over time</CardDescription>
                        </div>
                        <CardAction>
                            <div className="bg-muted flex rounded-full p-0.5">
                                {(['1h', '24h', '7d'] as const).map((r) => (
                                    <button
                                        key={r}
                                        type="button"
                                        onClick={() => setRange(r)}
                                        className={cn(
                                            'rounded-full px-3 py-1 font-mono text-xs font-semibold transition-colors',
                                            range === r ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground',
                                        )}
                                    >
                                        {r}
                                    </button>
                                ))}
                            </div>
                        </CardAction>
                    </CardHeader>
                    <CardContent className="gap-4">
                        <div>
                            <div className="mb-2 flex items-center justify-between text-xs">
                                <span className="text-muted-foreground font-medium">CPU %</span>
                                <span className="font-mono">{server.metrics.cpu}% current</span>
                            </div>
                            <div className="flex h-28 items-end gap-1 rounded-xl bg-muted/40 p-3">
                                {sampled.map((pt, idx) => (
                                    <div
                                        key={idx}
                                        style={{ height: `${Math.max(6, pt.cpu)}%` }}
                                        title={`${pt.ts.slice(11, 16)} — ${pt.cpu}% CPU`}
                                        className="bg-primary/80 hover:bg-primary flex-1 rounded-t-xs transition-all"
                                    />
                                ))}
                            </div>
                        </div>

                        <div>
                            <div className="mb-2 flex items-center justify-between text-xs">
                                <span className="text-muted-foreground font-medium">Memory %</span>
                                <span className="font-mono">{server.metrics.memory}% current</span>
                            </div>
                            <div className="flex h-28 items-end gap-1 rounded-xl bg-muted/40 p-3">
                                {sampled.map((pt, idx) => (
                                    <div
                                        key={idx}
                                        style={{ height: `${Math.max(6, pt.memory)}%` }}
                                        title={`${pt.ts.slice(11, 16)} — ${pt.memory}% RAM`}
                                        className="bg-sky-500/80 hover:bg-sky-500 flex-1 rounded-t-xs transition-all"
                                    />
                                ))}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base font-semibold">Node Diagnostics</CardTitle>
                        <CardDescription>SSH, Docker daemon & Traefik status</CardDescription>
                    </CardHeader>
                    <CardContent className="gap-2.5">
                        {(validation?.checks ?? []).map((chk) => (
                            <div
                                key={chk.name}
                                className="border-border bg-muted/40 flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs"
                            >
                                <span className="font-medium">{chk.name}</span>
                                {chk.ok ? (
                                    <span className="text-success inline-flex items-center gap-1 font-semibold">
                                        <CheckCircle size={14} /> OK
                                    </span>
                                ) : (
                                    <span className="text-destructive inline-flex items-center gap-1 font-semibold">
                                        <CloseCircle size={14} /> Error
                                    </span>
                                )}
                            </div>
                        ))}
                    </CardContent>
                </Card>
            </div>

            {/* Hosted services on this server */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-base font-semibold">Workloads on {server.name}</CardTitle>
                    <CardDescription>{server.services.length} services scheduled on this node</CardDescription>
                </CardHeader>
                <CardContent>
                    {server.services.length === 0 ? (
                        <p className="text-muted-foreground py-6 text-center text-xs">No services currently deployed to this server.</p>
                    ) : (
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {server.services.map((svc) => (
                                <Link
                                    key={svc.id}
                                    to="/projects/$projectId/services/$serviceId"
                                    params={{ projectId: svc.projectId, serviceId: svc.id }}
                                    className="border-border hover:border-primary/40 bg-muted/30 flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors"
                                >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        <div className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-lg">
                                            {svc.kind === 'database' ? (
                                                <Database size={15} />
                                            ) : svc.kind === 'compose' ? (
                                                <Layers size={15} />
                                            ) : (
                                                <CpuBolt size={15} />
                                            )}
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-foreground truncate text-xs font-semibold">{svc.name}</p>
                                            <p className="text-muted-foreground truncate font-mono text-[11px]">{svc.appName}</p>
                                        </div>
                                    </div>
                                    <ServiceStatusBadge status={svc.status} />
                                </Link>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>

            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove {server.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Disconnects this node from Shiplet. Services must be migrated or deleted before removing a server.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => deleteMutation.mutate()}>
                            Remove Server
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
