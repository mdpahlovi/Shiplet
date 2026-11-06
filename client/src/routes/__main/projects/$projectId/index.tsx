import { PageHeader } from '@/components/layout/page-header'
import { ServiceStatusBadge } from '@/components/shared/status-badge'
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
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import type { BuildType, CreateServicePayload, DatabaseEngine, ServiceKind, ServiceSummary, SourceType } from '@/lib/api'
import { api } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import {
    Code2,
    CpuBolt,
    Database,
    Globe,
    Layers,
    Play,
    Plus,
    Rocket2,
    Search,
    Server,
    Stop,
    Trash,
} from 'reicon-react'

export const Route = createFileRoute('/__main/projects/$projectId/')({
    component: ProjectDetailPage,
})

const ENGINE_VERSIONS: Record<DatabaseEngine, string[]> = {
    postgres: ['16', '15', '14'],
    mysql: ['8.4', '8.0'],
    mariadb: ['11.4', '10.11'],
    mongo: ['7', '6'],
    redis: ['7.4', '7.2'],
}

function ProjectDetailPage() {
    const { projectId } = Route.useParams()
    const navigate = useNavigate()
    const queryClient = useQueryClient()

    const [kindFilter, setKindFilter] = useState<'all' | ServiceKind>('all')
    const [search, setSearch] = useState('')
    const [createOpen, setCreateOpen] = useState(false)
    const [envOpen, setEnvOpen] = useState(false)
    const [projectEnv, setProjectEnv] = useState('')
    const [deletingService, setDeletingService] = useState<ServiceSummary | null>(null)

    // Create service form state
    const [kind, setKind] = useState<ServiceKind>('application')
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [serverId, setServerId] = useState('srv_local')
    const [sourceType, setSourceType] = useState<SourceType>('github')
    const [repository, setRepository] = useState('acme/web-app')
    const [branch, setBranch] = useState('main')
    const [image, setImage] = useState('nginx:alpine')
    const [buildType, setBuildType] = useState<BuildType>('nixpacks')
    const [engine, setEngine] = useState<DatabaseEngine>('postgres')
    const [version, setVersion] = useState('16')
    const [composeFile, setComposeFile] = useState(
        'services:\n  web:\n    image: nginx:alpine\n    restart: unless-stopped\n',
    )

    const { data: project, isLoading } = useQuery({
        queryKey: ['project', projectId],
        queryFn: () => api.projects.get(projectId),
        refetchInterval: 3000,
    })

    const { data: servers } = useQuery({
        queryKey: ['servers'],
        queryFn: () => api.servers.list(),
    })

    const createServiceMutation = useMutation({
        mutationFn: (payload: CreateServicePayload) => api.projects.createService(projectId, payload),
        onSuccess: async (created) => {
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            setCreateOpen(false)
            toast.add({
                type: 'success',
                title: 'Service created',
                description: `${created.name} (${created.appName}) added to project.`,
            })
            await navigate({
                to: '/projects/$projectId/services/$serviceId',
                params: { projectId, serviceId: created.id },
            })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Failed to create service' })
        },
    })

    const saveEnvMutation = useMutation({
        mutationFn: (env: string) => api.projects.update(projectId, { env }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            setEnvOpen(false)
            toast.add({ type: 'success', title: 'Project environment saved' })
        },
    })

    const actionMutation = useMutation({
        mutationFn: async ({ id, action }: { id: string; action: 'deploy' | 'stop' | 'start' }) => {
            if (action === 'deploy') return api.services.deploy(id)
            if (action === 'stop') return api.services.stop(id)
            return api.services.start(id)
        },
        onSuccess: async (_, vars) => {
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            toast.add({
                type: 'success',
                title: vars.action === 'deploy' ? 'Deployment triggered' : vars.action === 'stop' ? 'Service stopped' : 'Service started',
            })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Action failed' })
        },
    })

    const deleteServiceMutation = useMutation({
        mutationFn: (id: string) => api.services.remove(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            setDeletingService(null)
            toast.add({ type: 'info', title: 'Service deleted' })
        },
    })

    if (isLoading || !project) {
        return (
            <div className="flex flex-col gap-4">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-12 w-full" />
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-48 w-full rounded-lg" />
                    ))}
                </div>
            </div>
        )
    }

    const filteredServices = project.services.filter((s) => {
        if (kindFilter !== 'all' && s.kind !== kindFilter) return false
        if (search && !s.name.toLowerCase().includes(search.toLowerCase()) && !s.appName.toLowerCase().includes(search.toLowerCase())) {
            return false
        }
        return true
    })

    const serverMap = new Map((servers ?? []).map((s) => [s.id, s]))

    function openCreateModal(defaultKind: ServiceKind = 'application') {
        setKind(defaultKind)
        setName('')
        setDescription('')
        setServerId(servers?.[0]?.id ?? 'srv_local')
        setCreateOpen(true)
    }

    function handleCreateSubmit(e: React.FormEvent) {
        e.preventDefault()
        if (!name.trim()) return
        createServiceMutation.mutate({
            name: name.trim(),
            description: description.trim(),
            kind,
            serverId,
            sourceType: kind === 'application' ? sourceType : undefined,
            repository: kind !== 'database' && sourceType !== 'docker' ? repository : undefined,
            branch: kind !== 'database' && sourceType !== 'docker' ? branch : undefined,
            image: kind === 'application' && sourceType === 'docker' ? image : undefined,
            buildType: kind === 'application' ? buildType : undefined,
            engine: kind === 'database' ? engine : undefined,
            version: kind === 'database' ? version : undefined,
            composeFile: kind === 'compose' ? composeFile : undefined,
        })
    }

    return (
        <div className="flex flex-col gap-4">
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink render={<Link to="/projects" />}>Projects</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage>{project.name}</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            <PageHeader
                title={project.name}
                subtitle={project.description || 'Manage applications, databases and Docker Compose stacks in this project.'}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                setProjectEnv(project.env)
                                setEnvOpen(true)
                            }}
                        >
                            <Code2 data-icon="inline-start" />
                            Shared Env
                        </Button>
                        <Button size="sm" onClick={() => openCreateModal('application')}>
                            <Plus data-icon="inline-start" />
                            Create Service
                        </Button>
                    </div>
                }
            />

            {/* Filter bar */}
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="bg-card flex w-max flex-wrap items-center gap-1 rounded-full p-1">
                    {(
                        [
                            { value: 'all', label: `All (${project.services.length})` },
                            {
                                value: 'application',
                                label: `Apps (${project.services.filter((s) => s.kind === 'application').length})`,
                            },
                            {
                                value: 'database',
                                label: `Databases (${project.services.filter((s) => s.kind === 'database').length})`,
                            },
                            {
                                value: 'compose',
                                label: `Compose (${project.services.filter((s) => s.kind === 'compose').length})`,
                            },
                        ] as const
                    ).map((item) => (
                        <button
                            key={item.value}
                            type="button"
                            onClick={() => setKindFilter(item.value)}
                            className={cn(
                                'flex h-8 items-center rounded-full px-4 text-xs font-semibold transition-colors',
                                kindFilter === item.value
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>

                <div className="relative max-w-xs flex-1">
                    <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2" />
                    <Input
                        type="search"
                        size="sm"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search services..."
                        className="bg-card pl-9"
                    />
                </div>
            </div>

            {filteredServices.length === 0 ? (
                <Card>
                    <CardContent>
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <CpuBolt />
                                </EmptyMedia>
                                <EmptyTitle>No services in this view</EmptyTitle>
                                <EmptyDescription>
                                    Deploy a Git repository, spin up a managed Postgres/Redis database, or import a Docker Compose stack.
                                </EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                <div className="flex flex-wrap justify-center gap-2">
                                    <Button size="sm" onClick={() => openCreateModal('application')}>
                                        <CpuBolt data-icon="inline-start" />
                                        New Application
                                    </Button>
                                    <Button size="sm" variant="outline" onClick={() => openCreateModal('database')}>
                                        <Database data-icon="inline-start" />
                                        New Database
                                    </Button>
                                    <Button size="sm" variant="outline" onClick={() => openCreateModal('compose')}>
                                        <Layers data-icon="inline-start" />
                                        New Compose
                                    </Button>
                                </div>
                            </EmptyContent>
                        </Empty>
                    </CardContent>
                </Card>
            ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {filteredServices.map((svc) => {
                        const srv = serverMap.get(svc.serverId)
                        return (
                            <Card key={svc.id} className="justify-between transition-shadow hover:shadow-sm">
                                <CardHeader>
                                    <div className="flex items-start gap-3">
                                        <div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
                                            {svc.kind === 'database' ? (
                                                <Database size={18} />
                                            ) : svc.kind === 'compose' ? (
                                                <Layers size={18} />
                                            ) : (
                                                <CpuBolt size={18} />
                                            )}
                                        </div>
                                        <div className="min-w-0">
                                            <CardTitle className="truncate text-base font-semibold">
                                                <Link
                                                    to="/projects/$projectId/services/$serviceId"
                                                    params={{ projectId, serviceId: svc.id }}
                                                    className="hover:text-primary transition-colors"
                                                >
                                                    {svc.name}
                                                </Link>
                                            </CardTitle>
                                            <CardDescription className="truncate font-mono text-xs">{svc.appName}</CardDescription>
                                        </div>
                                    </div>
                                    <CardAction>
                                        <ServiceStatusBadge status={svc.status} />
                                    </CardAction>
                                </CardHeader>

                                <CardContent className="gap-3">
                                    {svc.description ? <p className="text-muted-foreground line-clamp-2 text-xs">{svc.description}</p> : null}

                                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                        <Badge variant="outline" className="capitalize">
                                            {svc.kind}
                                        </Badge>
                                        {svc.engine ? (
                                            <Badge variant="secondary" className="uppercase">
                                                {svc.engine}
                                            </Badge>
                                        ) : null}
                                        {svc.sourceType ? (
                                            <Badge variant="secondary" className="capitalize">
                                                {svc.sourceType}
                                            </Badge>
                                        ) : null}
                                        {srv ? (
                                            <Badge variant="outline">
                                                <Server />
                                                {srv.name}
                                            </Badge>
                                        ) : null}
                                    </div>

                                    {svc.domain ? (
                                        <div className="bg-muted/50 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs">
                                            <Globe size={13} className="text-primary shrink-0" />
                                            <a
                                                href={`https://${svc.domain}`}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="text-foreground hover:text-primary truncate font-mono hover:underline"
                                            >
                                                https://{svc.domain}
                                            </a>
                                        </div>
                                    ) : null}
                                </CardContent>

                                <CardFooter className="border-border justify-between gap-2 border-t text-xs">
                                    <span className="text-muted-foreground truncate">
                                        {svc.lastDeployedAt ? `Deployed ${formatRelativeTime(svc.lastDeployedAt)}` : 'Not deployed yet'}
                                    </span>
                                    <div className="flex items-center gap-1">
                                        {svc.status === 'running' ? (
                                            <Button
                                                variant="ghost"
                                                size="icon-xs"
                                                title="Stop service"
                                                onClick={() => actionMutation.mutate({ id: svc.id, action: 'stop' })}
                                            >
                                                <Stop />
                                            </Button>
                                        ) : (
                                            <Button
                                                variant="ghost"
                                                size="icon-xs"
                                                title="Deploy / start"
                                                onClick={() =>
                                                    actionMutation.mutate({
                                                        id: svc.id,
                                                        action: svc.kind === 'database' && svc.lastDeployedAt ? 'start' : 'deploy',
                                                    })
                                                }
                                            >
                                                {svc.kind === 'database' && svc.lastDeployedAt ? <Play /> : <Rocket2 />}
                                            </Button>
                                        )}
                                        <Button
                                            variant="ghost"
                                            size="icon-xs"
                                            title="Delete service"
                                            onClick={() => setDeletingService(svc)}
                                        >
                                            <Trash />
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="xs"
                                            render={
                                                <Link
                                                    to="/projects/$projectId/services/$serviceId"
                                                    params={{ projectId, serviceId: svc.id }}
                                                />
                                            }
                                        >
                                            Manage
                                        </Button>
                                    </div>
                                </CardFooter>
                            </Card>
                        )
                    })}
                </div>
            )}

            {/* Create Service Modal */}
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Create Service</DialogTitle>
                        <DialogDescription>Deploy an application, database or Docker Compose stack.</DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleCreateSubmit} className="flex flex-col gap-4 pt-2">
                        {/* Service type selector */}
                        <div className="grid grid-cols-3 gap-2">
                            {(
                                [
                                    { key: 'application', label: 'Application', sub: 'Git or Docker', icon: CpuBolt },
                                    { key: 'database', label: 'Database', sub: 'PG, MySQL, Redis…', icon: Database },
                                    { key: 'compose', label: 'Compose', sub: 'Multi-container', icon: Layers },
                                ] as const
                            ).map((item) => {
                                const Icon = item.icon
                                const active = kind === item.key
                                return (
                                    <button
                                        key={item.key}
                                        type="button"
                                        onClick={() => setKind(item.key)}
                                        className={cn(
                                            'flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors',
                                            active
                                                ? 'border-primary bg-primary/5 text-foreground'
                                                : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        <Icon size={16} className={active ? 'text-primary' : ''} />
                                        <span className="text-xs font-semibold">{item.label}</span>
                                        <span className="text-[11px] opacity-80">{item.sub}</span>
                                    </button>
                                )
                            })}
                        </div>

                        <FieldGroup>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <Field>
                                    <FieldLabel htmlFor="svc-name">Service Name</FieldLabel>
                                    <Input
                                        id="svc-name"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder={
                                            kind === 'database' ? 'Primary Postgres' : kind === 'compose' ? 'Analytics Stack' : 'Web App'
                                        }
                                        required
                                    />
                                </Field>

                                <Field>
                                    <FieldLabel>Target Server</FieldLabel>
                                    <Select value={serverId} onValueChange={(v) => v && setServerId(v)}>
                                        <SelectTrigger>
                                            <SelectValue placeholder="Choose server" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectGroup>
                                                {(servers ?? []).map((srv) => (
                                                    <SelectItem key={srv.id} value={srv.id}>
                                                        {srv.name} ({srv.ip})
                                                    </SelectItem>
                                                ))}
                                            </SelectGroup>
                                        </SelectContent>
                                    </Select>
                                </Field>
                            </div>

                            {kind === 'application' ? (
                                <>
                                    <div className="grid gap-3 sm:grid-cols-2">
                                        <Field>
                                            <FieldLabel>Source Type</FieldLabel>
                                            <Select value={sourceType} onValueChange={(v) => v && setSourceType(v as SourceType)}>
                                                <SelectTrigger>
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectGroup>
                                                        <SelectItem value="github">GitHub Repository</SelectItem>
                                                        <SelectItem value="git">Custom Git URL</SelectItem>
                                                        <SelectItem value="docker">Docker Image</SelectItem>
                                                    </SelectGroup>
                                                </SelectContent>
                                            </Select>
                                        </Field>

                                        <Field>
                                            <FieldLabel>Build Pack</FieldLabel>
                                            <Select
                                                value={buildType}
                                                onValueChange={(v) => v && setBuildType(v as BuildType)}
                                                disabled={sourceType === 'docker'}
                                            >
                                                <SelectTrigger>
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectGroup>
                                                        <SelectItem value="nixpacks">Nixpacks (Zero-config)</SelectItem>
                                                        <SelectItem value="dockerfile">Dockerfile</SelectItem>
                                                        <SelectItem value="static">Static Site (Nginx)</SelectItem>
                                                        <SelectItem value="buildpacks">Cloud Native Buildpacks</SelectItem>
                                                    </SelectGroup>
                                                </SelectContent>
                                            </Select>
                                        </Field>
                                    </div>

                                    {sourceType === 'docker' ? (
                                        <Field>
                                            <FieldLabel htmlFor="svc-image">Container Image</FieldLabel>
                                            <Input
                                                id="svc-image"
                                                value={image}
                                                onChange={(e) => setImage(e.target.value)}
                                                placeholder="ghcr.io/org/app:latest"
                                            />
                                        </Field>
                                    ) : (
                                        <div className="grid gap-3 sm:grid-cols-3">
                                            <Field className="sm:col-span-2">
                                                <FieldLabel htmlFor="svc-repo">Repository</FieldLabel>
                                                <Input
                                                    id="svc-repo"
                                                    value={repository}
                                                    onChange={(e) => setRepository(e.target.value)}
                                                    placeholder="owner/repository"
                                                />
                                            </Field>
                                            <Field>
                                                <FieldLabel htmlFor="svc-branch">Branch</FieldLabel>
                                                <Input
                                                    id="svc-branch"
                                                    value={branch}
                                                    onChange={(e) => setBranch(e.target.value)}
                                                    placeholder="main"
                                                />
                                            </Field>
                                        </div>
                                    )}
                                </>
                            ) : null}

                            {kind === 'database' ? (
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <Field>
                                        <FieldLabel>Database Engine</FieldLabel>
                                        <Select
                                            value={engine}
                                            onValueChange={(v) => {
                                                if (!v) return
                                                const next = v as DatabaseEngine
                                                setEngine(next)
                                                setVersion(ENGINE_VERSIONS[next][0])
                                            }}
                                        >
                                            <SelectTrigger>
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    <SelectItem value="postgres">PostgreSQL</SelectItem>
                                                    <SelectItem value="mysql">MySQL</SelectItem>
                                                    <SelectItem value="mariadb">MariaDB</SelectItem>
                                                    <SelectItem value="mongo">MongoDB</SelectItem>
                                                    <SelectItem value="redis">Redis</SelectItem>
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </Field>
                                    <Field>
                                        <FieldLabel>Version</FieldLabel>
                                        <Select value={version} onValueChange={(v) => v && setVersion(v)}>
                                            <SelectTrigger>
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    {ENGINE_VERSIONS[engine].map((ver) => (
                                                        <SelectItem key={ver} value={ver}>
                                                            {engine}:{ver}
                                                        </SelectItem>
                                                    ))}
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </Field>
                                </div>
                            ) : null}

                            {kind === 'compose' ? (
                                <Field>
                                    <FieldLabel htmlFor="svc-compose">docker-compose.yml</FieldLabel>
                                    <Textarea
                                        id="svc-compose"
                                        value={composeFile}
                                        onChange={(e) => setComposeFile(e.target.value)}
                                        rows={5}
                                        className="font-mono text-xs"
                                    />
                                    <FieldDescription>You can edit the full stack and environment variables after creation.</FieldDescription>
                                </Field>
                            ) : null}

                            <Field>
                                <FieldLabel htmlFor="svc-desc">Description (optional)</FieldLabel>
                                <Input
                                    id="svc-desc"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="Short note about this service"
                                />
                            </Field>
                        </FieldGroup>

                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setCreateOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!name.trim() || createServiceMutation.isPending}>
                                {createServiceMutation.isPending ? 'Creating...' : 'Create Service'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Shared Project Environment Dialog */}
            <Dialog open={envOpen} onOpenChange={setEnvOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Project Shared Environment</DialogTitle>
                        <DialogDescription>
                            Variables defined here are inherited by all services inside {project.name}.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-4 pt-2">
                        <Field>
                            <FieldLabel htmlFor="proj-env">KEY=VALUE pairs (one per line)</FieldLabel>
                            <Textarea
                                id="proj-env"
                                value={projectEnv}
                                onChange={(e) => setProjectEnv(e.target.value)}
                                rows={8}
                                placeholder={'NODE_ENV=production\nTZ=UTC'}
                                className="font-mono text-xs"
                            />
                        </Field>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setEnvOpen(false)}>
                                Cancel
                            </Button>
                            <Button onClick={() => saveEnvMutation.mutate(projectEnv)} disabled={saveEnvMutation.isPending}>
                                {saveEnvMutation.isPending ? 'Saving...' : 'Save Variables'}
                            </Button>
                        </DialogFooter>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Delete Service Confirmation */}
            <AlertDialog open={Boolean(deletingService)} onOpenChange={(open) => !open && setDeletingService(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {deletingService?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Container <code className="font-mono">{deletingService?.appName}</code>, its volumes and deployment history
                            will be permanently removed.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={deleteServiceMutation.isPending}
                            onClick={() => deletingService && deleteServiceMutation.mutate(deletingService.id)}
                        >
                            {deleteServiceMutation.isPending ? 'Deleting...' : 'Delete Service'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
