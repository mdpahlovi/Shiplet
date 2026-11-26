import { useAppForm } from '@/components/form/form-context'
import { PageHeader } from '@/components/layout/page-header'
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
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { SearchInput } from '@/components/ui/search-input'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, Service, ServiceKind } from '@/lib/api'
import { projectsApi, servicesApi } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronDownIcon } from 'lucide-react'
import { useState } from 'react'
import { CpuBolt, Database, Edit2, Grid2, Trash } from 'reicon-react'
import { z } from 'zod'

export const Route = createFileRoute('/__main/projects/$projectId/')({
    component: ProjectDetailPage,
})

const emptyToUndefined = (value: string) => value || undefined

const serviceName = z.string().trim().min(1, 'Service name is required').max(100)
const description = z.string().trim().max(500).transform(emptyToUndefined)
const releaseName = z
    .string()
    .trim()
    .max(63)
    .refine((value) => !value || /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(value), {
        message: 'Use lowercase letters, numbers and dashes',
    })
    .transform(emptyToUndefined)
const serviceKind = z.enum(['application', 'database', 'template'])

const createSchema = z.object({ name: serviceName, kind: serviceKind, releaseName, description })
const editSchema = z.object({ name: serviceName, description })

const KIND_LABELS: Record<ServiceKind, string> = {
    application: 'Application',
    database: 'Database',
    template: 'Template',
}

const KIND_OPTIONS: { label: string; value: ServiceKind }[] = [
    { label: 'Application', value: 'application' },
    { label: 'Database', value: 'database' },
    { label: 'Template', value: 'template' },
]

function KindIcon({ kind }: { kind: ServiceKind }) {
    if (kind === 'database') return <Database size={14} className="text-primary shrink-0" />
    if (kind === 'template') return <Grid2 size={14} className="text-primary shrink-0" />
    return <CpuBolt size={14} className="text-primary shrink-0" />
}

function CreateServiceDialog({
    projectId,
    defaultKind,
    open,
    onOpenChange,
}: {
    projectId: string
    defaultKind: ServiceKind
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    const queryClient = useQueryClient()

    const createMutation = useMutation({
        mutationFn: servicesApi.create,
        onSuccess: async (response) => {
            const created = response.data.data
            await queryClient.invalidateQueries({ queryKey: ['services', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: 'Service created',
                description: `${created.name} (${created.releaseName}) added to project.`,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to create service', description: error.message })
        },
    })

    const form = useAppForm({
        defaultValues: { name: '', kind: defaultKind, releaseName: '', description: '' },
        validators: { onSubmit: createSchema },
        onSubmit: async ({ value }) => {
            await createMutation.mutateAsync({ projectId, ...createSchema.parse(value) })
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Create Service</DialogTitle>
                    <DialogDescription>Add an application, database, or template to this project.</DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <form.AppField name="kind">
                        {(field) => <field.FormSelect label="Service Kind" options={KIND_OPTIONS} placeholder="Select a kind" />}
                    </form.AppField>
                    <form.AppField name="name">
                        {(field) => <field.FormInput label="Service Name" placeholder="e.g. Web API" />}
                    </form.AppField>
                    <form.AppField name="releaseName">
                        {(field) => (
                            <field.FormInput label="Release Name (optional)" placeholder="Generated from the service name if blank" />
                        )}
                    </form.AppField>
                    <form.AppField name="description">
                        {(field) => <field.FormTextarea label="Description" placeholder="Short summary of what this service runs" />}
                    </form.AppField>
                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label="Create Service" />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

function EditServiceDialog({
    projectId,
    service,
    open,
    onOpenChange,
}: {
    projectId: string
    service: Service | null
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    const queryClient = useQueryClient()

    const updateMutation = useMutation({
        mutationFn: (payload: z.output<typeof editSchema>) => {
            if (!service) throw new Error('No service selected')
            return servicesApi.update(service.id, payload)
        },
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['services', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            onOpenChange(false)
            toast.add({ type: 'success', title: 'Service updated', description: response.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to update service', description: error.message })
        },
    })

    const form = useAppForm({
        defaultValues: { name: service?.name ?? '', description: service?.description ?? '' },
        validators: { onSubmit: editSchema },
        onSubmit: async ({ value }) => {
            await updateMutation.mutateAsync(editSchema.parse(value))
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Edit Service</DialogTitle>
                    <DialogDescription>Update service name and description.</DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <form.AppField name="name">{(field) => <field.FormInput label="Service Name" />}</form.AppField>
                    <form.AppField name="description">{(field) => <field.FormTextarea label="Description" />}</form.AppField>
                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label="Save Changes" />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

function ProjectDetailPage() {
    const { projectId } = Route.useParams()
    const queryClient = useQueryClient()

    const [kindFilter, setKindFilter] = useState<'all' | ServiceKind>('all')
    const [search, setSearch] = useState('')
    const [createOpen, setCreateOpen] = useState(false)
    const [createKind, setCreateKind] = useState<ServiceKind>('application')
    const [editing, setEditing] = useState<Service | null>(null)
    const [deleting, setDeleting] = useState<Service | null>(null)

    const { data: projectData, isLoading: projectLoading } = useQuery({
        queryKey: ['project', projectId],
        queryFn: () => projectsApi.get(projectId),
    })
    const project = projectData?.data.data

    const { data: servicesData, isLoading: servicesLoading } = useQuery({
        queryKey: ['services', projectId, kindFilter, search],
        queryFn: () =>
            servicesApi.list({
                projectId,
                kind: kindFilter === 'all' ? undefined : kindFilter,
                search: search.trim() || undefined,
                limit: 60,
            }),
    })
    const services = servicesData?.data.data ?? []
    const total = servicesData?.data.meta.total ?? 0

    const deleteMutation = useMutation({
        mutationFn: (id: string) => servicesApi.remove(id),
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['services', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'Service deleted', description: response.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to delete service', description: error.message })
        },
    })

    const openCreate = (kind: ServiceKind) => {
        setCreateKind(kind)
        setCreateOpen(true)
    }

    if (projectLoading || !project) {
        return (
            <div className="flex flex-col gap-4">
                <Skeleton className="h-5 w-48" />
                <div className="flex h-12 flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex flex-col gap-2">
                        <Skeleton className="h-5 w-32" />
                        <Skeleton className="h-3.5 w-48" />
                    </div>
                    <Skeleton className="h-10 w-38 rounded-full" />
                </div>
                <Skeleton className="h-10 w-full" />
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-48 w-full rounded-lg" />
                    ))}
                </div>
            </div>
        )
    }

    const hasFilters = Boolean(search.trim()) || kindFilter !== 'all'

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
                subtitle={project.description || 'Manage applications and databases in this project.'}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button />}>
                                Create Service
                                <ChevronDownIcon data-icon="inline-end" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => openCreate('application')}>
                                    <CpuBolt />
                                    Application
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => openCreate('database')}>
                                    <Database />
                                    Database
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => openCreate('template')}>
                                    <Grid2 />
                                    Template
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                }
            />

            {/* Filter bar */}
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="bg-card flex max-w-max flex-wrap items-center gap-1 rounded-2xl p-1">
                    {(
                        [
                            { value: 'all', label: 'All' },
                            { value: 'application', label: 'Applications' },
                            { value: 'database', label: 'Databases' },
                            { value: 'template', label: 'Templates' },
                        ] as const
                    ).map((item) => (
                        <button
                            key={item.value}
                            type="button"
                            onClick={() => setKindFilter(item.value)}
                            className={cn(
                                'flex h-8 items-center rounded-full px-4 text-sm font-medium transition-colors',
                                kindFilter === item.value
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>

                <SearchInput
                    className="max-w-sm min-w-64 flex-1"
                    value={search}
                    onValueChange={setSearch}
                    placeholder="Search services..."
                />
            </div>

            {servicesLoading ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-52 w-full rounded-lg" />
                    ))}
                </div>
            ) : services.length === 0 ? (
                <Card>
                    <CardContent>
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <CpuBolt />
                                </EmptyMedia>
                                <EmptyTitle>{hasFilters ? 'No matching services' : 'No services yet'}</EmptyTitle>
                                <EmptyDescription>
                                    {hasFilters
                                        ? 'Try clearing your search or kind filter, or create a new service.'
                                        : 'Deploy a Git repository or spin up a managed Postgres/Redis database.'}
                                </EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                <div className="flex flex-wrap justify-center gap-2">
                                    <Button size="sm" onClick={() => openCreate('application')}>
                                        <CpuBolt data-icon="inline-start" />
                                        Create Application
                                    </Button>
                                    <Button size="sm" variant="outline" onClick={() => openCreate('database')}>
                                        <Database data-icon="inline-start" />
                                        Create Database
                                    </Button>
                                </div>
                            </EmptyContent>
                        </Empty>
                    </CardContent>
                </Card>
            ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {services.map((svc) => (
                        <Card key={svc.id} className="transition-shadow hover:shadow-sm">
                            <CardHeader>
                                <CardTitle className="flex items-center justify-between gap-2">
                                    <Link
                                        to="/projects/$projectId/services/$serviceId"
                                        params={{ projectId, serviceId: svc.id }}
                                        className="hover:text-primary transition-colors"
                                    >
                                        {svc.name}
                                    </Link>
                                    <Badge variant="outline">{svc.releaseName}</Badge>
                                </CardTitle>
                                <CardDescription>{svc.description || 'No description provided'}</CardDescription>
                            </CardHeader>

                            <CardContent className="flex-1 gap-3">
                                <div className="bg-muted/50 flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs">
                                    <div className="flex items-center gap-2">
                                        <KindIcon kind={svc.kind} />
                                        <span className="text-foreground font-medium">{KIND_LABELS[svc.kind]}</span>
                                    </div>
                                    <span className="text-muted-foreground capitalize">{svc.origin}</span>
                                </div>
                            </CardContent>

                            <CardFooter className="border-border justify-between gap-2 border-t text-xs">
                                <span className="text-muted-foreground truncate">Updated {formatRelativeTime(svc.updatedAt)}</span>
                                <div className="flex items-center gap-1">
                                    {svc.canManage ? (
                                        <>
                                            <Button
                                                variant="ghost"
                                                size="icon-xs"
                                                title="Edit service"
                                                aria-label="Edit service"
                                                className="text-muted-foreground hover:text-foreground"
                                                onClick={() => setEditing(svc)}
                                            >
                                                <Edit2 />
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon-xs"
                                                title="Delete service"
                                                aria-label="Delete service"
                                                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                                onClick={() => setDeleting(svc)}
                                            >
                                                <Trash />
                                            </Button>
                                        </>
                                    ) : null}
                                    <Button
                                        variant="outline"
                                        size="xs"
                                        render={
                                            <Link to="/projects/$projectId/services/$serviceId" params={{ projectId, serviceId: svc.id }} />
                                        }
                                    >
                                        Manage
                                    </Button>
                                </div>
                            </CardFooter>
                        </Card>
                    ))}
                </div>
            )}

            <CreateServiceDialog
                key={createOpen ? `open-${createKind}` : 'closed'}
                projectId={projectId}
                defaultKind={createKind}
                open={createOpen}
                onOpenChange={setCreateOpen}
            />

            <EditServiceDialog
                key={editing?.id ?? 'closed'}
                projectId={projectId}
                service={editing}
                open={Boolean(editing)}
                onOpenChange={(open) => !open && setEditing(null)}
            />

            <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Service <code className="font-mono">{deleting?.releaseName}</code> will be permanently removed from this
                            project.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={deleteMutation.isPending}
                            onClick={() => deleting && deleteMutation.mutate(deleting.id)}
                        >
                            {deleteMutation.isPending ? 'Deleting...' : 'Delete Service'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
