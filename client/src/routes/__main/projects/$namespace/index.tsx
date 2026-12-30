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
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Pagination } from '@/components/ui/pagination'
import { SearchInput } from '@/components/ui/search-input'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, Service } from '@/lib/api'
import { projectsApi, servicesApi } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { cn, podStatusBadgeClass, workloadStatusBadgeClass } from '@/lib/utils'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronDownIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CpuBolt, Database, Edit2, Grid2, Trash } from 'reicon-react'
import { z } from 'zod'

export const Route = createFileRoute('/__main/projects/$namespace/')({
    component: ProjectDetailPage,
})

const emptyToUndefined = (value: string) => value || undefined

const editSchema = z.object({
    name: z.string().trim().min(1, 'Service name is required').max(100),
    description: z.string().trim().max(500).transform(emptyToUndefined),
})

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

function ServiceCard({
    service,
    onEdit,
    onDelete,
}: {
    service: Service
    onEdit: (service: Service) => void
    onDelete: (service: Service) => void
}) {
    const { data: resourceData, isLoading } = useQuery({
        queryKey: ['service-resource', service.id],
        queryFn: () => servicesApi.resource(service.id),
    })
    const status = resourceData?.data.data.status
    const pods = resourceData?.data.data.pods ?? []

    return (
        <Card className="transition-shadow hover:shadow-sm">
            <CardHeader>
                <CardTitle className="flex min-w-0 items-center justify-between gap-2">
                    <Link
                        to="/projects/$namespace/$release"
                        params={{ namespace: service.namespace, release: service.releaseName }}
                        title={service.name}
                        className="hover:text-primary min-w-0 flex-1 truncate transition-colors"
                    >
                        {service.name}
                    </Link>
                    <div className="flex items-center gap-1.5">
                        <Badge variant="outline">{service.releaseName}</Badge>
                        {status ? (
                            <Badge variant="outline" className={workloadStatusBadgeClass(status)}>
                                {status}
                            </Badge>
                        ) : null}
                    </div>
                </CardTitle>
                <CardDescription>{service.description || 'No description provided'}</CardDescription>
            </CardHeader>

            <CardContent className="flex-1 gap-3">
                <div className="bg-muted/50 flex flex-col rounded-lg p-1.5 text-xs">
                    {isLoading ? (
                        <span className="text-muted-foreground px-1.5 py-0.5">Loading pods...</span>
                    ) : pods.length === 0 ? (
                        <span className="text-muted-foreground px-1.5 py-0.5">No pods found</span>
                    ) : (
                        pods.map((pod) => (
                            <div key={pod.name} className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-0.5">
                                <span className="text-foreground truncate font-medium">{pod.name}</span>
                                <Badge variant="outline" className={cn('h-4 w-14 px-1 py-0 text-[10px]', podStatusBadgeClass(pod.status))}>
                                    {pod.status}
                                </Badge>
                            </div>
                        ))
                    )}
                </div>
            </CardContent>

            <CardFooter className="border-border justify-between gap-2 border-t text-xs">
                <span className="text-muted-foreground truncate">Updated {formatRelativeTime(service.updatedAt)}</span>
                <div className="flex items-center gap-1">
                    {service.canManage ? (
                        <>
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                title="Edit service"
                                aria-label="Edit service"
                                className="text-muted-foreground hover:text-foreground"
                                onClick={() => onEdit(service)}
                            >
                                <Edit2 />
                            </Button>
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                title="Delete service"
                                aria-label="Delete service"
                                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                onClick={() => onDelete(service)}
                            >
                                <Trash />
                            </Button>
                        </>
                    ) : null}
                    <Button
                        variant="outline"
                        size="xs"
                        nativeButton={false}
                        render={
                            <Link
                                to="/projects/$namespace/$release"
                                params={{ namespace: service.namespace, release: service.releaseName }}
                            >
                                Manage
                            </Link>
                        }
                    />
                </div>
            </CardFooter>
        </Card>
    )
}

function ProjectDetailPage() {
    const { namespace } = Route.useParams()
    const queryClient = useQueryClient()

    const [search, setSearch] = useState('')
    const [page, setPage] = useState(1)
    const [editing, setEditing] = useState<Service | null>(null)
    const [deleting, setDeleting] = useState<Service | null>(null)

    const { data: projectData, isLoading: projectLoading } = useQuery({
        queryKey: ['project', namespace],
        queryFn: () => projectsApi.get(namespace),
    })
    const project = projectData?.data.data

    const {
        data: servicesData,
        isLoading: servicesLoading,
        isPlaceholderData,
    } = useQuery({
        queryKey: ['services', project?.id, search, page],
        queryFn: () =>
            servicesApi.list({
                projectId: project!.id,
                search: search.trim() || undefined,
                page,
            }),
        enabled: Boolean(project?.id),
        placeholderData: keepPreviousData,
    })
    const services = servicesData?.data.data ?? []
    const total = servicesData?.data.meta.total ?? 0
    const totalPages = servicesData?.data.meta.totalPages ?? 1

    useEffect(() => {
        if (!isPlaceholderData && page > totalPages) {
            setPage(totalPages)
        }
    }, [isPlaceholderData, page, totalPages])

    function handleSearchChange(value: string) {
        setSearch(value)
        setPage(1)
    }

    const deleteMutation = useMutation({
        mutationFn: (id: string) => servicesApi.remove(id),
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['services', project?.id] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'Service deleted', description: response.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to delete service', description: error.message })
        },
    })

    if (projectLoading || !project) {
        return (
            <>
                <div className="flex h-12 flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-4">
                        <Skeleton className="size-10 rounded-full" />
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-5 w-32" />
                            <Skeleton className="h-3.5 w-64" />
                        </div>
                    </div>
                    <Skeleton className="h-10 w-38 rounded-full" />
                </div>
                <Skeleton className="h-10 w-full" />
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-48 w-full rounded-lg" />
                    ))}
                </div>
            </>
        )
    }

    return (
        <>
            <PageHeader
                back={{ to: '/projects' }}
                title={project.name}
                subtitle={project.description || 'Manage applications, databases, and templates in this project.'}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button />}>
                                Create Service
                                <ChevronDownIcon data-icon="inline-end" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                    render={
                                        <Link to="/projects/$namespace/create" params={{ namespace }} search={{ kind: 'application' }} />
                                    }
                                >
                                    <CpuBolt />
                                    Application
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    render={<Link to="/projects/$namespace/create" params={{ namespace }} search={{ kind: 'database' }} />}
                                >
                                    <Database />
                                    Database
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    render={<Link to="/projects/$namespace/create" params={{ namespace }} search={{ kind: 'template' }} />}
                                >
                                    <Grid2 />
                                    Template
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                }
            />

            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <SearchInput
                    className="max-w-md flex-1"
                    value={search}
                    onValueChange={handleSearchChange}
                    placeholder="Search services..."
                />
                <p className="text-muted-foreground text-xs">
                    Showing <span className="text-foreground font-semibold">{services.length}</span> of {total} services
                </p>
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
                                <EmptyTitle>{search ? 'No matching services' : 'No services yet'}</EmptyTitle>
                                <EmptyDescription>
                                    {search
                                        ? 'Try clearing your search filter or create a new service.'
                                        : 'Deploy a Git repository, spin up a managed database, or install a Helm chart template.'}
                                </EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                <div className="flex flex-wrap justify-center gap-2">
                                    <Button
                                        size="sm"
                                        nativeButton={false}
                                        render={
                                            <Link to="/projects/$namespace/create" params={{ namespace }} search={{ kind: 'application' }}>
                                                <CpuBolt data-icon="inline-start" />
                                                Create Application
                                            </Link>
                                        }
                                    />
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        nativeButton={false}
                                        render={
                                            <Link to="/projects/$namespace/create" params={{ namespace }} search={{ kind: 'database' }}>
                                                <Database data-icon="inline-start" />
                                                Create Database
                                            </Link>
                                        }
                                    />
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        nativeButton={false}
                                        render={
                                            <Link to="/projects/$namespace/create" params={{ namespace }} search={{ kind: 'template' }}>
                                                <Grid2 data-icon="inline-start" />
                                                Create Template
                                            </Link>
                                        }
                                    />
                                </div>
                            </EmptyContent>
                        </Empty>
                    </CardContent>
                </Card>
            ) : (
                <>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {services.map((service) => (
                            <ServiceCard key={service.id} service={service} onEdit={setEditing} onDelete={setDeleting} />
                        ))}
                    </div>
                    <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
                </>
            )}

            <EditServiceDialog
                key={editing?.id ? `edit-${editing.id}` : 'edit-closed'}
                projectId={project.id}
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
        </>
    )
}
