import { PageHeader } from '@/components/layout/page-header'
import { DeploymentStatusBadge, ServerStatusBadge } from '@/components/shared/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import { formatDuration, formatRelativeTime } from '@/lib/format'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
    Activity,
    ArrowUpRight,
    CheckCircle,
    CpuBolt,
    Database,
    Folder2,
    Grid2,
    Layers,
    Plus,
    Rocket2,
    Server,
    ShieldCheck,
} from 'reicon-react'

export const Route = createFileRoute('/__main/')({
    component: DashboardPage,
})

function DashboardPage() {
    const { data, isLoading } = useQuery({
        queryKey: ['dashboard'],
        queryFn: () => api.dashboard.overview(),
        refetchInterval: 4000,
    })

    if (isLoading || !data) {
        return <DashboardSkeleton />
    }

    const totalServices = data.counts.applications + data.counts.databases + data.counts.compose
    const onlineServers = data.servers.filter((s) => s.status === 'online').length
    const maxDailyDeploys = Math.max(1, ...data.deploymentsByDay.map((d) => d.success + d.failed))

    return (
        <div className="flex flex-col gap-4">
            <PageHeader
                title="Dashboard"
                subtitle="Overview of your self-hosted infrastructure, services and deployments."
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" size="sm" render={<Link to="/templates" />}>
                            <Grid2 data-icon="inline-start" />
                            Browse Templates
                        </Button>
                        <Button variant="outline" size="sm" render={<Link to="/servers" />}>
                            <Server data-icon="inline-start" />
                            Manage Servers
                        </Button>
                        <Button size="sm" render={<Link to="/projects" />}>
                            <Plus data-icon="inline-start" />
                            New Project
                        </Button>
                    </div>
                }
            />

            {/* Top KPI row */}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Card>
                    <CardHeader>
                        <CardDescription>Projects & Services</CardDescription>
                        <CardTitle className="text-3xl font-bold tabular-nums">{totalServices}</CardTitle>
                        <CardAction>
                            <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-xl">
                                <Folder2 size={18} />
                            </div>
                        </CardAction>
                    </CardHeader>
                    <CardContent>
                        <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                            <Badge variant="secondary">{data.counts.projects} projects</Badge>
                            <span>·</span>
                            <span>{data.counts.applications} apps</span>
                            <span>·</span>
                            <span>{data.counts.databases} DBs</span>
                            <span>·</span>
                            <span>{data.counts.compose} compose</span>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardDescription>Service Health</CardDescription>
                        <CardTitle className="text-3xl font-bold tabular-nums">
                            {data.counts.running}
                            <span className="text-muted-foreground text-lg font-normal">/{totalServices}</span>
                        </CardTitle>
                        <CardAction>
                            <div className="bg-success/10 text-success flex size-10 items-center justify-center rounded-xl">
                                <CheckCircle size={18} />
                            </div>
                        </CardAction>
                    </CardHeader>
                    <CardContent>
                        <div className="flex items-center gap-2 text-xs">
                            {data.counts.failed > 0 ? (
                                <Badge variant="destructive">{data.counts.failed} failing</Badge>
                            ) : (
                                <Badge variant="secondary">All healthy</Badge>
                            )}
                            <span className="text-muted-foreground">across active projects</span>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardDescription>Deploy Success Rate (30d)</CardDescription>
                        <CardTitle className="text-3xl font-bold tabular-nums">{data.successRate}%</CardTitle>
                        <CardAction>
                            <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-xl">
                                <Rocket2 size={18} />
                            </div>
                        </CardAction>
                    </CardHeader>
                    <CardContent>
                        <div className="text-muted-foreground flex items-center gap-2 text-xs">
                            <Badge variant="outline">{data.deploymentsToday} today</Badge>
                            <span>· Automatic & manual builds</span>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardDescription>Server Fleet</CardDescription>
                        <CardTitle className="text-3xl font-bold tabular-nums">
                            {onlineServers}
                            <span className="text-muted-foreground text-lg font-normal">/{data.counts.servers}</span>
                        </CardTitle>
                        <CardAction>
                            <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-xl">
                                <Server size={18} />
                            </div>
                        </CardAction>
                    </CardHeader>
                    <CardContent>
                        <div className="text-muted-foreground flex items-center gap-2 text-xs">
                            <Badge variant={onlineServers === data.counts.servers ? 'secondary' : 'outline'}>
                                {onlineServers} online
                            </Badge>
                            <span>· Docker Engine + Traefik</span>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Middle row: Server nodes + 14-day deployment frequency */}
            <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader>
                        <div>
                            <CardTitle className="text-base font-semibold">Server Nodes & Resource Load</CardTitle>
                            <CardDescription>Live CPU, RAM and disk utilization across connected nodes</CardDescription>
                        </div>
                        <CardAction>
                            <Button variant="ghost" size="xs" render={<Link to="/servers" />}>
                                View all
                                <ArrowUpRight data-icon="inline-end" />
                            </Button>
                        </CardAction>
                    </CardHeader>
                    <CardContent className="grid gap-3 sm:grid-cols-2">
                        {data.servers.map((srv) => (
                            <Link
                                key={srv.id}
                                to="/servers"
                                className="border-border hover:border-primary/40 bg-muted/40 flex flex-col gap-3 rounded-xl border p-4 transition-colors"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <p className="text-foreground truncate font-semibold">{srv.name}</p>
                                            {srv.isLocal ? <Badge variant="outline">local</Badge> : null}
                                        </div>
                                        <p className="text-muted-foreground font-mono text-xs">
                                            {srv.ip} · {srv.cpuCores} vCPU · {Math.round(srv.memoryMb / 1024)} GB
                                        </p>
                                    </div>
                                    <ServerStatusBadge status={srv.status} />
                                </div>

                                <div className="flex flex-col gap-2">
                                    <div className="flex flex-col gap-1">
                                        <div className="flex justify-between text-xs">
                                            <span className="text-muted-foreground">CPU</span>
                                            <span className="text-foreground font-mono font-medium">{srv.metrics.cpu}%</span>
                                        </div>
                                        <Progress value={srv.metrics.cpu} />
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <div className="flex justify-between text-xs">
                                            <span className="text-muted-foreground">Memory</span>
                                            <span className="text-foreground font-mono font-medium">{srv.metrics.memory}%</span>
                                        </div>
                                        <Progress value={srv.metrics.memory} />
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <div className="flex justify-between text-xs">
                                            <span className="text-muted-foreground">Disk ({srv.diskGb} GB)</span>
                                            <span className="text-foreground font-mono font-medium">{srv.metrics.disk}%</span>
                                        </div>
                                        <Progress value={srv.metrics.disk} />
                                    </div>
                                </div>
                            </Link>
                        ))}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base font-semibold">Deployment Volume (14d)</CardTitle>
                        <CardDescription>Daily successful vs failed builds</CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col justify-between gap-4">
                        <TooltipProvider>
                            <div className="flex h-44 items-end gap-1.5 pt-4">
                                {data.deploymentsByDay.map((day) => {
                                    const total = day.success + day.failed
                                    const successPct = Math.round((day.success / maxDailyDeploys) * 100)
                                    const failedPct = Math.round((day.failed / maxDailyDeploys) * 100)
                                    return (
                                        <Tooltip key={day.date}>
                                            <TooltipTrigger className="flex h-full flex-1 flex-col items-center justify-end gap-1 outline-none">
                                                <div className="flex h-full w-full flex-col justify-end gap-0.5">
                                                    {day.failed > 0 ? (
                                                        <div
                                                            style={{ height: `${Math.max(8, failedPct)}%` }}
                                                            className="bg-destructive/80 w-full rounded-t-sm transition-all"
                                                        />
                                                    ) : null}
                                                    <div
                                                        style={{
                                                            height:
                                                                total === 0
                                                                    ? '4px'
                                                                    : `${Math.max(day.success > 0 ? 10 : 0, successPct)}%`,
                                                        }}
                                                        className={
                                                            total === 0
                                                                ? 'bg-muted w-full rounded-sm'
                                                                : 'bg-primary w-full rounded-t-sm transition-all'
                                                        }
                                                    />
                                                </div>
                                                <span className="text-muted-foreground font-mono text-[10px]">{day.date.slice(8)}</span>
                                            </TooltipTrigger>
                                            <TooltipContent>
                                                <p className="font-semibold">{day.date}</p>
                                                <p className="text-xs">
                                                    {day.success} ready · {day.failed} failed
                                                </p>
                                            </TooltipContent>
                                        </Tooltip>
                                    )
                                })}
                            </div>
                        </TooltipProvider>

                        <div className="border-border flex items-center justify-between border-t pt-3 text-xs">
                            <div className="flex items-center gap-3">
                                <span className="flex items-center gap-1.5">
                                    <span className="bg-primary size-2 rounded-full" />
                                    Ready
                                </span>
                                <span className="flex items-center gap-1.5">
                                    <span className="bg-destructive size-2 rounded-full" />
                                    Failed
                                </span>
                            </div>
                            <span className="text-muted-foreground">{data.successRate}% success</span>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Bottom row: Recent Deployments + Activity feed */}
            <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader>
                        <div>
                            <CardTitle className="text-base font-semibold">Recent Deployments</CardTitle>
                            <CardDescription>Latest builds across applications, databases and compose stacks</CardDescription>
                        </div>
                        <CardAction>
                            <Button variant="ghost" size="xs" render={<Link to="/deployments" />}>
                                All deployments
                                <ArrowUpRight data-icon="inline-end" />
                            </Button>
                        </CardAction>
                    </CardHeader>
                    <CardContent>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Service</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Commit / Trigger</TableHead>
                                    <TableHead>Duration</TableHead>
                                    <TableHead className="text-right">When</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {data.recentDeployments.map((dep) => (
                                    <TableRow key={dep.id}>
                                        <TableCell>
                                            <div className="flex items-center gap-2.5">
                                                <div className="bg-muted text-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
                                                    {dep.serviceKind === 'database' ? (
                                                        <Database size={14} />
                                                    ) : dep.serviceKind === 'compose' ? (
                                                        <Layers size={14} />
                                                    ) : (
                                                        <CpuBolt size={14} />
                                                    )}
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-foreground truncate font-medium">{dep.serviceName}</p>
                                                    <p className="text-muted-foreground truncate text-xs">{dep.title}</p>
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <DeploymentStatusBadge status={dep.status} />
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-1.5">
                                                {dep.commit ? (
                                                    <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-xs">
                                                        {dep.commit.sha.slice(0, 7)}
                                                    </code>
                                                ) : null}
                                                <Badge variant="outline" className="capitalize">
                                                    {dep.trigger}
                                                </Badge>
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-muted-foreground font-mono text-xs">
                                            {formatDuration(dep.startedAt, dep.finishedAt)}
                                        </TableCell>
                                        <TableCell className="text-muted-foreground text-right text-xs">
                                            {formatRelativeTime(dep.createdAt)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base font-semibold">Activity Stream</CardTitle>
                        <CardDescription>Audit log of platform events</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="flex flex-col gap-3">
                            {data.activity.map((ev) => (
                                <div key={ev.id} className="border-border flex items-start gap-3 border-b pb-3 last:border-b-0 last:pb-0">
                                    <div className="bg-muted text-muted-foreground mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full">
                                        {ev.type === 'deploy' ? (
                                            <Rocket2 size={13} />
                                        ) : ev.type === 'backup' ? (
                                            <ShieldCheck size={13} />
                                        ) : ev.type === 'server' ? (
                                            <Server size={13} />
                                        ) : (
                                            <Activity size={13} />
                                        )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-foreground text-xs leading-relaxed font-medium">{ev.message}</p>
                                        <p className="text-muted-foreground text-[11px]">{formatRelativeTime(ev.createdAt)}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    )
}

function DashboardSkeleton() {
    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-9 w-36" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-32 w-full rounded-lg" />
                ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
                <Skeleton className="h-72 w-full rounded-lg lg:col-span-2" />
                <Skeleton className="h-72 w-full rounded-lg" />
            </div>
        </div>
    )
}
