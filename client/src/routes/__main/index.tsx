import { useAppForm } from '@/components/form/form-context'
import { PageHeader } from '@/components/layout/page-header'
import { DeploymentStatusBadge, ServerStatusBadge } from '@/components/shared/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, GitProvider, Project, Server, ServerMetrics, ServiceDeployment, ServiceKind, ServicePod } from '@/lib/api'
import { applicationsApi, gitProvidersApi, projectsApi, registriesApi, s3BackupsApi, serversApi, servicesApi, sshKeysApi } from '@/lib/api'
import { SessionQuery } from '@/lib/auth'
import { formatBytes, formatDuration, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { GitBranch, Terminal } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
    ArrowUpRight,
    Box,
    CheckCircle,
    CloudStorage,
    Code2,
    CpuBolt,
    Database,
    Folder2,
    FolderAdd,
    Grid2,
    Key,
    Plus,
    Rocket2,
    Server as ServerIcon,
} from 'reicon-react'
import { z } from 'zod'

export const Route = createFileRoute('/__main/')({
    component: DashboardPage,
})

const MAX_DASHBOARD_PROJECTS = 6
const MAX_DASHBOARD_SERVERS = 4
const MAX_RESOURCE_CHECKS = 24
const MAX_DEPLOYMENT_APPS = 20
const MAX_RECENT_DEPLOYMENTS = 6

type ServiceHealthState = 'running' | 'starting' | 'degraded' | 'idle'

type DashboardServiceItem = {
    id: string
    name: string
    kind: ServiceKind
    projectId: string
    projectName: string
    namespace: string
}

type EnrichedDeployment = ServiceDeployment & {
    serviceId: string
    serviceName: string
    projectId: string
    projectName: string
}

const emptyToUndefined = (value: string) => value || undefined

const createProjectSchema = z.object({
    name: z.string().trim().min(1, 'Project name is required').max(100),
    namespace: z
        .string()
        .trim()
        .max(63)
        .refine((value) => !value || /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(value), {
            message: 'Use lowercase letters, numbers and dashes',
        })
        .transform(emptyToUndefined),
    description: z.string().trim().max(500).transform(emptyToUndefined),
})

function classifyPodsHealth(pods: ServicePod[] | undefined): ServiceHealthState {
    if (!pods || pods.length === 0) return 'idle'

    let hasStarting = false
    let hasDegraded = false

    for (const pod of pods) {
        const status = pod.status
        if (status === 'Completed' || status === 'Succeeded') {
            continue
        }
        if (status === 'Running') {
            if (pod.ready.total > 0 && pod.ready.ready < pod.ready.total) {
                hasStarting = true
            }
            continue
        }
        if (
            status === 'Pending' ||
            status === 'ContainerCreating' ||
            status === 'PodInitializing' ||
            status === 'SchedulingGated' ||
            status === 'NotReady' ||
            /^Init:\d+\/\d+$/.test(status)
        ) {
            hasStarting = true
            continue
        }
        hasDegraded = true
    }

    if (hasDegraded) return 'degraded'
    if (hasStarting) return 'starting'
    return 'running'
}

function isGitProviderReady(provider: GitProvider): boolean {
    if (provider.type === 'github') return Boolean(provider.github?.installed)
    return Boolean(provider.gitlab?.connected && !provider.gitlab.expired)
}

function ServiceKindGlyph({ kind, size = 13 }: { kind: ServiceKind; size?: number }) {
    if (kind === 'database') return <Database size={size} className="text-primary shrink-0" />
    if (kind === 'template') return <Grid2 size={size} className="text-primary shrink-0" />
    return <CpuBolt size={size} className="text-primary shrink-0" />
}

function QuickCreateProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const navigate = useNavigate()
    const queryClient = useQueryClient()

    const createMutation = useMutation({
        mutationFn: projectsApi.create,
        onSuccess: async (response) => {
            const created = response.data.data
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: 'Project created',
                description: `${created.name} is ready for applications and databases.`,
            })
            await navigate({ to: '/projects/$projectId', params: { projectId: created.id } })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to create project', description: error.message })
        },
    })

    const form = useAppForm({
        defaultValues: { name: '', namespace: '', description: '' },
        validators: { onSubmit: createProjectSchema },
        onSubmit: async ({ value }) => {
            await createMutation.mutateAsync(createProjectSchema.parse(value))
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Create Project</DialogTitle>
                    <DialogDescription>Group related applications and managed databases in an isolated namespace.</DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <form.AppField name="name">
                        {(field) => <field.FormInput label="Project Name" placeholder="e.g. Acme Production" />}
                    </form.AppField>
                    <form.AppField name="namespace">
                        {(field) => <field.FormInput label="Namespace (optional)" placeholder="Generated from project name if blank" />}
                    </form.AppField>
                    <form.AppField name="description">
                        {(field) => <field.FormTextarea label="Description" placeholder="Short summary of what this project runs" />}
                    </form.AppField>
                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label="Create Project" />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

function DashboardServerTile({ server }: { server: Server }) {
    const [metrics, setMetrics] = useState<ServerMetrics | null>(null)
    const [connectionState, setConnectionState] = useState<'connecting' | 'online' | 'offline'>('connecting')

    useEffect(() => {
        let active = true
        let eventSource: EventSource | null = null

        const connect = () => {
            if (!active || document.hidden) return
            eventSource?.close()
            setConnectionState((prev) => (prev === 'online' ? 'online' : 'connecting'))

            const streamUrl = serversApi.metricsStreamUrl(server.id, { interval: 5000 })
            const source = new EventSource(streamUrl, { withCredentials: true })
            eventSource = source

            source.addEventListener('metrics', (event: MessageEvent<string>) => {
                if (!active) return
                try {
                    const parsed = JSON.parse(event.data) as ServerMetrics
                    setMetrics(parsed)
                    setConnectionState('online')
                } catch {
                    // ignore malformed SSE frame
                }
            })

            const handleError = () => {
                if (!active) return
                source.close()
                setConnectionState('offline')
            }

            source.addEventListener('error', handleError)
            source.onerror = handleError
        }

        const handleVisibility = () => {
            if (document.hidden) {
                eventSource?.close()
                eventSource = null
            } else {
                connect()
            }
        }

        connect()
        document.addEventListener('visibilitychange', handleVisibility)

        return () => {
            active = false
            document.removeEventListener('visibilitychange', handleVisibility)
            eventSource?.close()
        }
    }, [server.id, server.updatedAt])

    const cpu = metrics?.cpu.usagePercent ?? 0
    const mem = metrics?.memory.usagePercent ?? 0
    const disk = metrics?.storage.usagePercent ?? 0

    return (
        <div className="bg-muted/50 flex flex-col gap-2 rounded-xl border p-3">
            <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-1">
                    <p className="text-foreground truncate text-sm font-medium">{server.name}</p>
                    <p className="text-muted-foreground truncate font-mono text-xs">
                        {server.username}@{server.host}:{server.port}
                    </p>
                </div>
                <ServerStatusBadge status={connectionState} className="shrink-0" />
            </div>

            <div className="flex flex-col gap-2">
                <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="text-muted-foreground">CPU</span>
                        <span className="text-foreground font-medium">{metrics ? `${cpu.toFixed(0)}%` : '—'}</span>
                    </div>
                    <Progress value={cpu} />
                </div>

                <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                        <span className="text-muted-foreground">Memory</span>
                        <span className="text-foreground truncate font-medium">
                            {metrics
                                ? `${formatBytes(metrics.memory.usedBytes)} / ${formatBytes(metrics.memory.totalBytes)} (${mem.toFixed(0)}%)`
                                : '—'}
                        </span>
                    </div>
                    <Progress value={mem} />
                </div>

                <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                        <span className="text-muted-foreground">Disk</span>
                        <span className="text-foreground font-medium">{metrics ? `${disk.toFixed(0)}%` : '—'}</span>
                    </div>
                    <Progress value={disk} />
                </div>
            </div>
        </div>
    )
}

function QuickStartBanner({
    hasGit,
    hasRegistry,
    onCreateProject,
}: {
    hasGit: boolean
    hasRegistry: boolean
    onCreateProject: () => void
}) {
    const integrationsReady = hasGit && hasRegistry

    return (
        <Card className="border-primary/25 bg-card border">
            <CardHeader>
                <CardTitle>Get started with Shiplet</CardTitle>
                <CardDescription>Complete these steps to deploy your first Git application or managed database.</CardDescription>
            </CardHeader>
            <CardContent className="grid md:grid-cols-3">
                <div className="bg-muted/50 flex flex-col justify-between gap-2 rounded-xl border p-3">
                    <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground text-xs font-medium">Step 1</span>
                            {integrationsReady ? (
                                <Badge variant="secondary" className="gap-1">
                                    <CheckCircle size={12} className="text-success" />
                                    Ready
                                </Badge>
                            ) : (
                                <Badge variant="outline">Recommended</Badge>
                            )}
                        </div>
                        <p className="text-foreground text-sm font-medium">Connect Git & Registry</p>
                        <p className="text-muted-foreground text-xs">
                            Link GitHub or GitLab and an OCI registry to build and push application images.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                            variant={hasGit ? 'ghost' : 'outline'}
                            size="xs"
                            nativeButton={false}
                            render={<Link to="/settings" search={{ tab: 'git' }} />}
                        >
                            {hasGit ? 'Git connected' : 'Connect Git'}
                        </Button>
                        <Button
                            variant={hasRegistry ? 'ghost' : 'outline'}
                            size="xs"
                            nativeButton={false}
                            render={<Link to="/settings" search={{ tab: 'registries' }} />}
                        >
                            {hasRegistry ? 'Registry ready' : 'Add Registry'}
                        </Button>
                    </div>
                </div>

                <div className="border-primary/30 bg-primary/5 flex flex-col justify-between gap-2 rounded-xl border p-3">
                    <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-primary text-xs font-medium">Step 2</span>
                            <Badge variant="default">Next up</Badge>
                        </div>
                        <p className="text-foreground text-sm font-medium">Create a Project</p>
                        <p className="text-muted-foreground text-xs">
                            Provision a dedicated Kubernetes namespace to organize your services.
                        </p>
                    </div>
                    <div>
                        <Button size="xs" onClick={onCreateProject}>
                            <Plus data-icon="inline-start" />
                            Create Project
                        </Button>
                    </div>
                </div>

                <div className="bg-muted/50 flex flex-col justify-between gap-2 rounded-xl border p-3">
                    <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground text-xs font-medium">Step 3</span>
                            <Badge variant="outline">Deploy</Badge>
                        </div>
                        <p className="text-foreground text-sm font-medium">Ship Workloads</p>
                        <p className="text-muted-foreground text-xs">
                            Launch Dockerfile or Railpack apps with custom domains, or spin up PostgreSQL, MySQL, MongoDB, and Redis.
                        </p>
                    </div>
                    <div>
                        <Button variant="ghost" size="xs" nativeButton={false} render={<Link to="/projects" />}>
                            Explore projects
                            <ArrowUpRight data-icon="inline-end" />
                        </Button>
                    </div>
                </div>
            </CardContent>
        </Card>
    )
}

function DashboardPage() {
    const [createProjectOpen, setCreateProjectOpen] = useState(false)

    const { data: session } = useQuery(SessionQuery())

    const { data: projectsData, isLoading: projectsLoading } = useQuery({
        queryKey: ['projects', '', 1],
        queryFn: () => projectsApi.list(),
    })

    const { data: serversData, isLoading: serversLoading } = useQuery({
        queryKey: ['servers', '', 1],
        queryFn: () => serversApi.list(),
    })

    const { data: gitProvidersData } = useQuery({
        queryKey: ['git-providers'],
        queryFn: gitProvidersApi.list,
    })

    const { data: registriesData } = useQuery({
        queryKey: ['registries'],
        queryFn: registriesApi.list,
    })

    const { data: sshKeysData } = useQuery({
        queryKey: ['ssh-keys'],
        queryFn: sshKeysApi.list,
    })

    const { data: s3BackupsData } = useQuery({
        queryKey: ['s3-backups'],
        queryFn: s3BackupsApi.list,
    })

    const projects = useMemo(() => projectsData?.data.data ?? [], [projectsData])
    const totalProjects = projectsData?.data.meta.total ?? projects.length

    const servers = useMemo(() => serversData?.data.data ?? [], [serversData])

    const gitProviders = gitProvidersData?.data.data ?? []
    const registries = registriesData?.data.data ?? []
    const sshKeys = sshKeysData?.data.data ?? []
    const s3Backups = s3BackupsData?.data.data ?? []

    const sortedProjects = useMemo(
        () => [...projects].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
        [projects],
    )

    const allServices = useMemo<DashboardServiceItem[]>(
        () =>
            sortedProjects.flatMap((project) =>
                project.services.map((svc) => ({
                    id: svc.id,
                    name: svc.name,
                    kind: svc.kind,
                    projectId: project.id,
                    projectName: project.name,
                    namespace: project.namespace,
                })),
            ),
        [sortedProjects],
    )

    const appServices = useMemo(() => allServices.filter((s) => s.kind === 'application'), [allServices])
    const dbServices = useMemo(() => allServices.filter((s) => s.kind === 'database'), [allServices])
    const templateServices = useMemo(() => allServices.filter((s) => s.kind === 'template'), [allServices])

    const trackedServices = useMemo(() => allServices.slice(0, MAX_RESOURCE_CHECKS), [allServices])
    const resourceQueries = useQueries({
        queries: trackedServices.map((svc) => ({
            queryKey: ['service-resource', svc.id],
            queryFn: () => servicesApi.resource(svc.id),
            staleTime: 15_000,
            refetchInterval: 30_000,
        })),
    })

    const { healthByServiceId, healthCounts, resourcesSettled } = useMemo(() => {
        const map = new Map<string, ServiceHealthState>()
        const counts: Record<ServiceHealthState, number> = {
            running: 0,
            starting: 0,
            degraded: 0,
            idle: 0,
        }
        let settled = true

        trackedServices.forEach((svc, idx) => {
            const q = resourceQueries[idx]
            if (q?.isLoading) {
                settled = false
                return
            }
            const state = classifyPodsHealth(q?.data?.data.data.pods)
            map.set(svc.id, state)
            counts[state] += 1
        })

        return { healthByServiceId: map, healthCounts: counts, resourcesSettled: settled }
    }, [trackedServices, resourceQueries])

    const trackedApps = useMemo(() => appServices.slice(0, MAX_DEPLOYMENT_APPS), [appServices])
    const deploymentQueries = useQueries({
        queries: trackedApps.map((app) => ({
            queryKey: ['service-deployments', app.id],
            queryFn: () => applicationsApi.deployments(app.id),
            staleTime: 15_000,
            refetchInterval: 30_000,
        })),
    })

    const { activeDeployments, recentDeployments, deployStats, deploymentsLoading } = useMemo(() => {
        const merged: EnrichedDeployment[] = []
        let anyLoading = false

        trackedApps.forEach((app, idx) => {
            const q = deploymentQueries[idx]
            if (q?.isLoading) {
                anyLoading = true
                return
            }
            const list = q?.data?.data.data ?? []
            for (const dep of list) {
                merged.push({
                    ...dep,
                    serviceId: app.id,
                    serviceName: app.name,
                    projectId: app.projectId,
                    projectName: app.projectName,
                })
            }
        })

        merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

        const active = merged.filter((d) => d.status === 'running')
        const finished = merged.filter((d) => d.status !== 'running').slice(0, MAX_RECENT_DEPLOYMENTS)

        const now = Date.now()
        const weekMs = 7 * 24 * 60 * 60 * 1000
        const lastStart = now - weekMs
        const prevStart = now - 2 * weekMs

        let last7d = 0
        let prev7d = 0
        let last7dDone = 0
        let last7dFinished = 0

        for (const dep of merged) {
            const ts = new Date(dep.createdAt).getTime()
            if (ts >= lastStart) {
                last7d += 1
                if (dep.status === 'done' || dep.status === 'error') {
                    last7dFinished += 1
                    if (dep.status === 'done') last7dDone += 1
                }
            } else if (ts >= prevStart) {
                prev7d += 1
            }
        }

        let deltaLabel = 'No deployments yet'
        if (prev7d > 0) {
            const pct = Math.round(((last7d - prev7d) / prev7d) * 100)
            deltaLabel = `${pct >= 0 ? '+' : ''}${pct}% vs previous 7d`
        } else if (last7dFinished > 0) {
            const rate = Math.round((last7dDone / last7dFinished) * 100)
            deltaLabel = `${rate}% build success rate`
        } else if (merged.length > 0) {
            deltaLabel = `${merged.length} total recorded`
        }

        return {
            activeDeployments: active,
            recentDeployments: finished,
            deployStats: { last7d, deltaLabel },
            deploymentsLoading: anyLoading && merged.length === 0,
        }
    }, [trackedApps, deploymentQueries])

    if (projectsLoading && serversLoading) {
        return <DashboardSkeleton />
    }

    const totalServices = allServices.length
    const projectsWithServices = projects.filter((p) => p.services.length > 0).length
    const readyGitProviders = gitProviders.filter(isGitProviderReady).length
    const attentionGitProviders = gitProviders.length - readyGitProviders
    const usableSshKeys = sshKeys.filter((k) => k.hasPrivateKey).length

    const visibleProjects = sortedProjects.slice(0, MAX_DASHBOARD_PROJECTS)
    const visibleServers = servers.slice(0, MAX_DASHBOARD_SERVERS)

    return (
        <>
            <PageHeader
                title={`Welcome back, ${session?.user.name ?? ''}`}
                subtitle="Overview of your projects, workloads, servers and deployments."
            />

            {projects.length === 0 ? (
                <QuickStartBanner
                    hasGit={readyGitProviders > 0}
                    hasRegistry={registries.length > 0}
                    onCreateProject={() => setCreateProjectOpen(true)}
                />
            ) : null}

            {/* Top summary row */}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Link to="/projects" className="group block">
                    <Card className="group-hover:border-primary/50 h-full border transition-colors">
                        <CardHeader>
                            <CardDescription>Projects</CardDescription>
                            <CardTitle className="text-3xl font-bold tabular-nums">{totalProjects}</CardTitle>
                            <CardAction>
                                <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-xl">
                                    <Folder2 size={18} />
                                </div>
                            </CardAction>
                        </CardHeader>
                        <CardContent>
                            <p className="text-muted-foreground py-0.5 text-xs">
                                {totalProjects === 0
                                    ? 'No Kubernetes namespaces yet'
                                    : `${projectsWithServices} active · ${totalProjects} ${totalProjects === 1 ? 'namespace' : 'namespaces'}`}
                            </p>
                        </CardContent>
                    </Card>
                </Link>

                <Link to="/projects" className="group block">
                    <Card className="group-hover:border-primary/50 h-full border transition-colors">
                        <CardHeader>
                            <CardDescription>Services</CardDescription>
                            <CardTitle className="text-3xl font-bold tabular-nums">{totalServices}</CardTitle>
                            <CardAction>
                                <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-xl">
                                    <CpuBolt size={18} />
                                </div>
                            </CardAction>
                        </CardHeader>
                        <CardContent>
                            <div className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                                <Badge variant="secondary">{appServices.length} apps</Badge>
                                <Badge variant="outline">{dbServices.length} databases</Badge>
                                {templateServices.length > 0 ? <Badge variant="outline">{templateServices.length} charts</Badge> : null}
                            </div>
                        </CardContent>
                    </Card>
                </Link>

                <Card className="border">
                    <CardHeader>
                        <CardDescription>Deploys / 7d</CardDescription>
                        <CardTitle className="text-3xl font-bold tabular-nums">{deployStats.last7d}</CardTitle>
                        <CardAction>
                            <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-xl">
                                <Rocket2 size={18} />
                            </div>
                        </CardAction>
                    </CardHeader>
                    <CardContent>
                        <div className="text-muted-foreground flex items-center gap-2 text-xs">
                            {activeDeployments.length > 0 ? (
                                <Badge variant="default" className="gap-1.5">
                                    <span className="bg-primary-foreground size-1.5 animate-pulse rounded-full" />
                                    {activeDeployments.length} building now
                                </Badge>
                            ) : (
                                <span className="py-0.5">{deployStats.deltaLabel}</span>
                            )}
                        </div>
                    </CardContent>
                </Card>

                <Card className="border">
                    <CardHeader className="pb-1">
                        <CardDescription>Workload Health</CardDescription>
                        <CardAction>
                            <div
                                className={cn(
                                    'flex size-10 items-center justify-center rounded-xl',
                                    healthCounts.degraded > 0 ? 'bg-destructive/10 text-destructive' : 'bg-success/10 text-success',
                                )}
                            >
                                <CheckCircle size={18} />
                            </div>
                        </CardAction>
                    </CardHeader>
                    <CardContent>
                        {totalServices === 0 ? (
                            <p className="text-muted-foreground py-0.5 text-xs">No workloads deployed yet</p>
                        ) : !resourcesSettled && healthByServiceId.size === 0 ? (
                            <div className="flex flex-col gap-2">
                                <Skeleton className="h-3.5 w-28" />
                                <Skeleton className="h-3.5 w-24" />
                            </div>
                        ) : (
                            <ul className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
                                <li className="flex items-center gap-2">
                                    <span className="bg-success size-2 rounded-full" />
                                    <span className="text-foreground font-semibold tabular-nums">{healthCounts.running}</span>
                                    <span className="text-muted-foreground truncate">running</span>
                                </li>
                                <li className="flex items-center gap-2">
                                    <span className="size-2 rounded-full bg-amber-500" />
                                    <span className="text-foreground font-semibold tabular-nums">{healthCounts.starting}</span>
                                    <span className="text-muted-foreground truncate">starting</span>
                                </li>
                                <li className="flex items-center gap-2">
                                    <span className="bg-destructive size-2 rounded-full" />
                                    <span className="text-foreground font-semibold tabular-nums">{healthCounts.degraded}</span>
                                    <span className="text-muted-foreground truncate">errored</span>
                                </li>
                                <li className="flex items-center gap-2">
                                    <span className="bg-muted-foreground/40 size-2 rounded-full" />
                                    <span className="text-foreground font-semibold tabular-nums">{healthCounts.idle}</span>
                                    <span className="text-muted-foreground truncate">idle</span>
                                </li>
                            </ul>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* Two-column operational workspace */}
            <div className="grid items-start gap-4 xl:grid-cols-3">
                {/* Primary left column: Projects & Servers */}
                <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
                    <Card>
                        <CardHeader>
                            <CardTitle>Projects</CardTitle>
                            <CardDescription>Jump straight into active workspaces and services</CardDescription>
                            <CardAction>
                                <Button variant="ghost" size="xs" nativeButton={false} render={<Link to="/projects" />}>
                                    Manage
                                    <ArrowUpRight data-icon="inline-end" />
                                </Button>
                            </CardAction>
                        </CardHeader>
                        <CardContent>
                            {visibleProjects.length === 0 ? (
                                <Empty>
                                    <EmptyHeader>
                                        <EmptyMedia variant="icon">
                                            <Folder2 />
                                        </EmptyMedia>
                                        <EmptyTitle>No projects yet</EmptyTitle>
                                        <EmptyDescription>
                                            Create a project to deploy Git applications or managed databases.
                                        </EmptyDescription>
                                    </EmptyHeader>
                                    <EmptyContent>
                                        <Button size="sm" onClick={() => setCreateProjectOpen(true)}>
                                            <FolderAdd data-icon="inline-start" />
                                            Create Project
                                        </Button>
                                    </EmptyContent>
                                </Empty>
                            ) : (
                                <div className="grid gap-2 sm:grid-cols-2">
                                    {visibleProjects.map((project: Project) => (
                                        <div
                                            key={project.id}
                                            className="bg-muted/50 hover:border-primary/50 flex flex-col justify-between gap-2 rounded-xl border p-3 transition-colors"
                                        >
                                            <div className="flex flex-col gap-2">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="flex min-w-0 flex-col gap-1">
                                                        <Link
                                                            to="/projects/$projectId"
                                                            params={{ projectId: project.id }}
                                                            className="text-foreground hover:text-primary block truncate text-sm font-medium transition-colors"
                                                        >
                                                            {project.name}
                                                        </Link>
                                                        {project.description ? (
                                                            <p className="text-muted-foreground line-clamp-1 text-xs">
                                                                {project.description}
                                                            </p>
                                                        ) : null}
                                                    </div>
                                                    <Badge variant="outline">{project.namespace}</Badge>
                                                </div>

                                                {project.services.length === 0 ? (
                                                    <Link
                                                        to="/projects/$projectId"
                                                        params={{ projectId: project.id }}
                                                        className="text-muted-foreground hover:text-primary inline-flex w-fit items-center gap-1 text-xs transition-colors"
                                                    >
                                                        No services yet · Add workload
                                                        <ArrowUpRight size={12} />
                                                    </Link>
                                                ) : (
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        {project.services.slice(0, 3).map((svc) => (
                                                            <Link
                                                                key={svc.id}
                                                                to="/projects/$projectId/$serviceId"
                                                                params={{ projectId: project.id, serviceId: svc.id }}
                                                                className="bg-card hover:border-primary/50 inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-xs transition-colors"
                                                            >
                                                                <ServiceKindGlyph kind={svc.kind} size={12} />
                                                                <span className="text-foreground max-w-32 truncate font-medium">
                                                                    {svc.name}
                                                                </span>
                                                            </Link>
                                                        ))}
                                                        {project.services.length > 3 ? (
                                                            <Link
                                                                to="/projects/$projectId"
                                                                params={{ projectId: project.id }}
                                                                className="text-muted-foreground hover:text-foreground px-1 text-xs"
                                                            >
                                                                +{project.services.length - 3} more
                                                            </Link>
                                                        ) : null}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="text-muted-foreground flex items-center justify-between gap-2 border-t pt-2 text-xs">
                                                <span>
                                                    <span className="text-foreground font-medium">{project.services.length}</span>{' '}
                                                    {project.services.length === 1 ? 'service' : 'services'}
                                                </span>
                                                <span>Updated {formatRelativeTime(project.updatedAt)}</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>Servers</CardTitle>
                            <CardDescription>Real-time CPU, memory, and disk telemetry across remote SSH nodes</CardDescription>
                            <CardAction>
                                <Button variant="ghost" size="xs" nativeButton={false} render={<Link to="/servers" />}>
                                    Manage
                                    <ArrowUpRight data-icon="inline-end" />
                                </Button>
                            </CardAction>
                        </CardHeader>
                        <CardContent>
                            {serversLoading ? (
                                <div className="grid gap-2 sm:grid-cols-2">
                                    <Skeleton className="h-36 w-full rounded-xl" />
                                    <Skeleton className="h-36 w-full rounded-xl" />
                                </div>
                            ) : visibleServers.length === 0 ? (
                                <Empty>
                                    <EmptyHeader>
                                        <EmptyMedia variant="icon">{usableSshKeys === 0 ? <Key /> : <ServerIcon />}</EmptyMedia>
                                        <EmptyTitle>
                                            {usableSshKeys === 0 ? 'No servers or SSH keys yet' : 'No remote servers connected'}
                                        </EmptyTitle>
                                        <EmptyDescription>
                                            {usableSshKeys === 0
                                                ? 'Generate an SSH keypair first for passwordless access, or connect a remote server directly.'
                                                : 'Connect a remote Linux server over SSH to stream live CPU, RAM, and storage utilization.'}
                                        </EmptyDescription>
                                    </EmptyHeader>
                                    <EmptyContent>
                                        <div className="flex flex-wrap items-center justify-center gap-2">
                                            {usableSshKeys === 0 ? (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    nativeButton={false}
                                                    render={<Link to="/settings" search={{ tab: 'ssh' }} />}
                                                >
                                                    <Key data-icon="inline-start" />
                                                    Add SSH Key
                                                </Button>
                                            ) : null}
                                            <Button size="sm" nativeButton={false} render={<Link to="/servers" />}>
                                                <Plus data-icon="inline-start" />
                                                Connect Server
                                            </Button>
                                        </div>
                                    </EmptyContent>
                                </Empty>
                            ) : (
                                <div className="grid gap-2 sm:grid-cols-2">
                                    {visibleServers.map((srv) => (
                                        <DashboardServerTile key={srv.id} server={srv} />
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>

                {/* Focused right column: Deployments feed & Platform integrations */}
                <div className="flex min-w-0 flex-col gap-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>Deployments</CardTitle>
                            <CardDescription>Active builds and latest application rollouts</CardDescription>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-3">
                            {deploymentsLoading ? (
                                <div className="flex flex-col gap-2">
                                    {Array.from({ length: 4 }).map((_, i) => (
                                        <Skeleton key={i} className="h-14 w-full rounded-xl" />
                                    ))}
                                </div>
                            ) : activeDeployments.length === 0 && recentDeployments.length === 0 ? (
                                <Empty className="py-6">
                                    <EmptyHeader>
                                        <EmptyMedia variant="icon">
                                            <Rocket2 />
                                        </EmptyMedia>
                                        <EmptyTitle>No deployments yet</EmptyTitle>
                                        <EmptyDescription>
                                            {appServices.length === 0
                                                ? 'Deploy your first Git application inside a project to track build history here.'
                                                : 'Trigger a manual build or push to your connected repository to start a deployment.'}
                                        </EmptyDescription>
                                    </EmptyHeader>
                                </Empty>
                            ) : (
                                <>
                                    {activeDeployments.length > 0 ? (
                                        <div className="border-primary/30 bg-primary/5 flex flex-col overflow-hidden rounded-xl border">
                                            <div className="border-primary/30 border-b px-3 py-2">
                                                <p className="text-primary text-sm font-medium">
                                                    Active builds ({activeDeployments.length})
                                                </p>
                                            </div>
                                            <div className="divide-primary/10 divide-y">
                                                {activeDeployments.map((dep) => (
                                                    <Link
                                                        key={dep.id}
                                                        to="/projects/$projectId/$serviceId"
                                                        params={{ projectId: dep.projectId, serviceId: dep.serviceId }}
                                                        search={{ tab: 'deployments' }}
                                                        className="hover:bg-primary/10 flex flex-col gap-1 px-3 py-2 transition-colors"
                                                    >
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-foreground truncate text-sm font-semibold">
                                                                {dep.serviceName}
                                                            </span>
                                                            <DeploymentStatusBadge status={dep.status} />
                                                        </div>
                                                        <div className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
                                                            <span className="truncate">
                                                                {dep.projectName} · {dep.branch}
                                                            </span>
                                                            <span className="font-mono">{formatDuration(dep.startedAt, null)}</span>
                                                        </div>
                                                    </Link>
                                                ))}
                                            </div>
                                        </div>
                                    ) : null}

                                    {recentDeployments.length > 0 ? (
                                        <div className="divide-border border-border divide-y overflow-hidden rounded-xl border">
                                            {recentDeployments.map((dep) => (
                                                <div
                                                    key={dep.id}
                                                    className="hover:bg-muted/50 flex items-center justify-between gap-2 px-3 py-2 transition-colors"
                                                >
                                                    <Link
                                                        to="/projects/$projectId/$serviceId"
                                                        params={{ projectId: dep.projectId, serviceId: dep.serviceId }}
                                                        search={{ tab: 'deployments' }}
                                                        className="flex min-w-0 flex-1 flex-col gap-1"
                                                    >
                                                        <div className="flex items-center gap-2">
                                                            <span
                                                                className={cn(
                                                                    'size-2 rounded-full',
                                                                    dep.status === 'done'
                                                                        ? 'bg-success'
                                                                        : dep.status === 'error'
                                                                          ? 'bg-destructive'
                                                                          : 'bg-muted-foreground',
                                                                )}
                                                            />
                                                            <span className="text-foreground truncate text-sm font-medium">
                                                                {dep.serviceName}
                                                            </span>
                                                            <span className="text-muted-foreground ml-auto text-xs">
                                                                {formatRelativeTime(dep.createdAt)}
                                                            </span>
                                                        </div>
                                                        <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-4 text-xs">
                                                            <span className="truncate">{dep.projectName}</span>
                                                            <span>·</span>
                                                            <span className="inline-flex items-center gap-0.5 font-mono">
                                                                <GitBranch className="size-2.5" />
                                                                {dep.branch}
                                                            </span>
                                                            {dep.commit ? (
                                                                <code className="bg-muted py-0.2 rounded px-1 font-mono text-[10px]">
                                                                    {dep.commit.slice(0, 7)}
                                                                </code>
                                                            ) : null}
                                                            <span>·</span>
                                                            <span className="font-mono">
                                                                {formatDuration(dep.startedAt, dep.finishedAt)}
                                                            </span>
                                                        </div>
                                                    </Link>
                                                    <Link
                                                        to="/projects/$projectId/$serviceId"
                                                        params={{ projectId: dep.projectId, serviceId: dep.serviceId }}
                                                        search={{ tab: 'logs' }}
                                                        title={`Runtime logs for ${dep.serviceName}`}
                                                        aria-label={`Runtime logs for ${dep.serviceName}`}
                                                        className="text-muted-foreground hover:text-foreground hover:bg-muted flex size-7 items-center justify-center rounded-lg transition-colors"
                                                    >
                                                        <Terminal className="size-3.5" />
                                                    </Link>
                                                </div>
                                            ))}
                                        </div>
                                    ) : null}
                                </>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>Platform Connections</CardTitle>
                            <CardDescription>Credentials, registries, and backup storage</CardDescription>
                            <CardAction>
                                <Button variant="ghost" size="xs" nativeButton={false} render={<Link to="/settings" />}>
                                    Settings
                                    <ArrowUpRight data-icon="inline-end" />
                                </Button>
                            </CardAction>
                        </CardHeader>
                        <CardContent className="grid grid-cols-2">
                            <Link
                                to="/settings"
                                search={{ tab: 'git' }}
                                className="bg-muted/50 hover:border-primary/50 flex flex-col gap-2 rounded-xl border p-3 transition-colors"
                            >
                                <div className="flex items-center justify-between">
                                    <Code2 size={16} className="text-primary" />
                                    {attentionGitProviders > 0 ? (
                                        <span className="size-2 rounded-full bg-amber-500" title="Provider needs attention" />
                                    ) : readyGitProviders > 0 ? (
                                        <span className="bg-success size-2 rounded-full" />
                                    ) : null}
                                </div>
                                <div className="flex flex-col gap-1">
                                    <p className="text-foreground text-sm font-medium">Git Providers</p>
                                    <p className="text-muted-foreground text-xs">
                                        {attentionGitProviders > 0
                                            ? `${attentionGitProviders} needs attention`
                                            : `${readyGitProviders} connected`}
                                    </p>
                                </div>
                            </Link>

                            <Link
                                to="/settings"
                                search={{ tab: 'registries' }}
                                className="bg-muted/50 hover:border-primary/50 flex flex-col gap-2 rounded-xl border p-3 transition-colors"
                            >
                                <div className="flex items-center justify-between">
                                    <Box size={16} className="text-primary" />
                                    {registries.length > 0 ? <span className="bg-success size-2 rounded-full" /> : null}
                                </div>
                                <div className="flex flex-col gap-1">
                                    <p className="text-foreground text-sm font-medium">Registries</p>
                                    <p className="text-muted-foreground text-xs">{registries.length} configured</p>
                                </div>
                            </Link>

                            <Link
                                to="/settings"
                                search={{ tab: 'ssh' }}
                                className="bg-muted/50 hover:border-primary/50 flex flex-col gap-2 rounded-xl border p-3 transition-colors"
                            >
                                <div className="flex items-center justify-between">
                                    <Key size={16} className="text-primary" />
                                    {usableSshKeys > 0 ? <span className="bg-success size-2 rounded-full" /> : null}
                                </div>
                                <div className="flex flex-col gap-1">
                                    <p className="text-foreground text-sm font-medium">SSH Keys</p>
                                    <p className="text-muted-foreground text-xs">{sshKeys.length} saved</p>
                                </div>
                            </Link>

                            <Link
                                to="/settings"
                                search={{ tab: 'destinations' }}
                                className="bg-muted/50 hover:border-primary/50 flex flex-col gap-2 rounded-xl border p-3 transition-colors"
                            >
                                <div className="flex items-center justify-between">
                                    <CloudStorage size={16} className="text-primary" />
                                    {s3Backups.length > 0 ? <span className="bg-success size-2 rounded-full" /> : null}
                                </div>
                                <div className="flex flex-col gap-1">
                                    <p className="text-foreground text-sm font-medium">S3 Backups</p>
                                    <p className="text-muted-foreground text-xs">{s3Backups.length} destinations</p>
                                </div>
                            </Link>
                        </CardContent>
                    </Card>
                </div>
            </div>

            <QuickCreateProjectDialog
                key={createProjectOpen ? 'dashboard-create-open' : 'dashboard-create-closed'}
                open={createProjectOpen}
                onOpenChange={setCreateProjectOpen}
            />
        </>
    )
}

function DashboardSkeleton() {
    return (
        <>
            <div className="flex h-12 flex-col justify-center gap-2">
                <Skeleton className="h-5 w-56" />
                <Skeleton className="h-3.5 w-96 max-w-full" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {Array.from({ length: 3 }).map((_, i) => (
                    <Card key={i} className="border">
                        <CardHeader>
                            <Skeleton className="h-4 w-20" />
                            <Skeleton className="mt-1 h-8 w-14" />
                            <CardAction>
                                <Skeleton className="size-10 rounded-xl" />
                            </CardAction>
                        </CardHeader>
                        <CardContent>
                            <Skeleton className="h-4 w-36" />
                        </CardContent>
                    </Card>
                ))}

                <Card className="border">
                    <CardHeader className="pb-1">
                        <Skeleton className="h-4 w-28" />
                        <CardAction>
                            <Skeleton className="size-10 rounded-xl" />
                        </CardAction>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-2 gap-x-2 gap-y-2">
                            <Skeleton className="h-3.5 w-20" />
                            <Skeleton className="h-3.5 w-20" />
                            <Skeleton className="h-3.5 w-20" />
                            <Skeleton className="h-3.5 w-20" />
                        </div>
                    </CardContent>
                </Card>
            </div>

            <div className="grid items-start gap-4 xl:grid-cols-3">
                <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
                    <Card>
                        <CardHeader>
                            <Skeleton className="h-5 w-24" />
                            <Skeleton className="h-4 w-64 max-w-full" />
                            <CardAction>
                                <Skeleton className="h-7 w-20 rounded-full" />
                            </CardAction>
                        </CardHeader>
                        <CardContent>
                            <div className="grid gap-2 sm:grid-cols-2">
                                {Array.from({ length: 4 }).map((_, i) => (
                                    <div key={i} className="bg-muted/50 flex flex-col justify-between gap-2 rounded-xl border p-3">
                                        <div className="flex flex-col gap-2">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="flex flex-1 flex-col gap-1">
                                                    <Skeleton className="h-4 w-32" />
                                                    <Skeleton className="h-3 w-44 max-w-full" />
                                                </div>
                                                <Skeleton className="h-5 w-16 rounded-full" />
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <Skeleton className="h-6 w-24 rounded-lg" />
                                                <Skeleton className="h-6 w-20 rounded-lg" />
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-between border-t pt-2">
                                            <Skeleton className="h-3 w-16" />
                                            <Skeleton className="h-3 w-24" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <Skeleton className="h-5 w-20" />
                            <Skeleton className="h-4 w-72 max-w-full" />
                            <CardAction>
                                <Skeleton className="h-7 w-20 rounded-full" />
                            </CardAction>
                        </CardHeader>
                        <CardContent>
                            <div className="grid gap-2 sm:grid-cols-2">
                                {Array.from({ length: 2 }).map((_, i) => (
                                    <div key={i} className="bg-muted/50 flex flex-col gap-2 rounded-xl border p-3">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex flex-col gap-1">
                                                <Skeleton className="h-4 w-28" />
                                                <Skeleton className="h-3 w-36" />
                                            </div>
                                            <Skeleton className="h-5 w-16 rounded-full" />
                                        </div>
                                        <div className="flex flex-col gap-2">
                                            {Array.from({ length: 3 }).map((__, j) => (
                                                <div key={j} className="flex flex-col gap-1">
                                                    <div className="flex items-center justify-between">
                                                        <Skeleton className="h-3 w-12" />
                                                        <Skeleton className="h-3 w-10" />
                                                    </div>
                                                    <Skeleton className="h-2 w-full rounded-full" />
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <Card>
                        <CardHeader>
                            <Skeleton className="h-5 w-28" />
                            <Skeleton className="h-4 w-56 max-w-full" />
                        </CardHeader>
                        <CardContent>
                            <div className="divide-border divide-y overflow-hidden rounded-xl border">
                                {Array.from({ length: 5 }).map((_, i) => (
                                    <div key={i} className="flex items-center justify-between gap-2 px-3 py-2">
                                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                                            <div className="flex items-center gap-2">
                                                <Skeleton className="size-2 rounded-full" />
                                                <Skeleton className="h-4 w-28" />
                                                <Skeleton className="ml-auto h-3 w-12" />
                                            </div>
                                            <div className="flex items-center gap-2 pl-4">
                                                <Skeleton className="h-3 w-20" />
                                                <Skeleton className="h-3 w-14" />
                                                <Skeleton className="h-3 w-10" />
                                            </div>
                                        </div>
                                        <Skeleton className="size-7 rounded-lg" />
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <Skeleton className="h-5 w-40" />
                            <Skeleton className="h-4 w-56 max-w-full" />
                            <CardAction>
                                <Skeleton className="h-7 w-20 rounded-full" />
                            </CardAction>
                        </CardHeader>
                        <CardContent className="grid grid-cols-2">
                            {Array.from({ length: 4 }).map((_, i) => (
                                <div key={i} className="bg-muted/50 flex flex-col gap-2 rounded-xl border p-3">
                                    <div className="flex items-center justify-between">
                                        <Skeleton className="size-4 rounded" />
                                        <Skeleton className="size-2 rounded-full" />
                                    </div>
                                    <div className="flex flex-col gap-1">
                                        <Skeleton className="h-4 w-24" />
                                        <Skeleton className="h-3 w-20" />
                                    </div>
                                </div>
                            ))}
                        </CardContent>
                    </Card>
                </div>
            </div>
        </>
    )
}
