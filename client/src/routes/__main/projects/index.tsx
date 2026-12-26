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
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Pagination } from '@/components/ui/pagination'
import { SearchInput } from '@/components/ui/search-input'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from '@/components/ui/toast'
import type { AvailableNamespace, ErrorResponse, Project } from '@/lib/api'
import { projectsApi } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { namespaceStatusBadgeClass } from '@/lib/utils'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ArrowUpRight, CpuBolt, Database, Edit2, Folder2, FolderAdd, Grid2, Plus, Trash } from 'reicon-react'
import { z } from 'zod'

export const Route = createFileRoute('/__main/projects/')({
    component: ProjectsPage,
})

const emptyToUndefined = (value: string) => value || undefined

const projectName = z.string().trim().min(1, 'Project name is required').max(100)
const description = z.string().trim().max(500).transform(emptyToUndefined)
const optionalName = z.string().trim().max(100).transform(emptyToUndefined)
const kubernetesNamespace = z
    .string()
    .trim()
    .max(63)
    .refine((value) => !value || /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(value), {
        message: 'Use lowercase letters, numbers and dashes',
    })
    .transform(emptyToUndefined)

const createSchema = z.object({ name: projectName, namespace: kubernetesNamespace, description })
const importSchema = z.object({
    namespace: z.string().min(1, 'Select a namespace'),
    name: optionalName,
    description,
})
const editSchema = z.object({ name: projectName, description })

function CreateProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const navigate = useNavigate()
    const queryClient = useQueryClient()

    const createMutation = useMutation({
        mutationFn: projectsApi.create,
        onSuccess: async (response) => {
            const created = response.data.data
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: 'Project created',
                description: `${created.name} is ready for services.`,
            })
            await navigate({ to: '/projects/$namespace', params: { namespace: created.namespace } })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to create project', description: error.message })
        },
    })

    const form = useAppForm({
        defaultValues: { name: '', namespace: '', description: '' },
        validators: { onSubmit: createSchema },
        onSubmit: async ({ value }) => {
            await createMutation.mutateAsync(createSchema.parse(value))
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Create Project</DialogTitle>
                    <DialogDescription>Group related applications and databases.</DialogDescription>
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
                        {(field) => <field.FormInput label="Namespace (optional)" placeholder="Generated from the project name if blank" />}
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

function ImportNamespaceDialog({
    open,
    onOpenChange,
    namespaces,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    namespaces: AvailableNamespace[]
}) {
    const navigate = useNavigate()
    const queryClient = useQueryClient()

    const importMutation = useMutation({
        mutationFn: projectsApi.importNamespace,
        onSuccess: async (response) => {
            const imported = response.data.data
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            await queryClient.invalidateQueries({ queryKey: ['available-namespaces'] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: 'Project imported',
                description: `${imported.name} now uses namespace ${imported.namespace}.`,
            })
            await navigate({ to: '/projects/$namespace', params: { namespace: imported.namespace } })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to import namespace', description: error.message })
        },
    })

    const form = useAppForm({
        defaultValues: { namespace: '', name: '', description: '' },
        validators: { onSubmit: importSchema },
        onSubmit: async ({ value }) => {
            await importMutation.mutateAsync(importSchema.parse(value))
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Import Project</DialogTitle>
                    <DialogDescription>Adopt an existing cluster namespace as a project.</DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <form.AppField name="namespace">
                        {(field) => (
                            <field.FormSelect
                                label="Cluster Namespace"
                                options={namespaces.map((ns) => ({ label: ns.name, value: ns.name }))}
                                placeholder="Select a namespace"
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="name">
                        {(field) => <field.FormInput label="Project Name (optional)" placeholder="Defaults to the namespace name" />}
                    </form.AppField>
                    <form.AppField name="description">
                        {(field) => (
                            <field.FormTextarea label="Description (optional)" placeholder="Short summary of what this project runs" />
                        )}
                    </form.AppField>
                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label="Import Project" />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

function EditProjectDialog({
    project,
    open,
    onOpenChange,
}: {
    project: Project | null
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    const queryClient = useQueryClient()

    const updateMutation = useMutation({
        mutationFn: (payload: z.output<typeof editSchema>) => {
            if (!project) throw new Error('No project selected')
            return projectsApi.update(project.id, payload)
        },
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            onOpenChange(false)
            toast.add({ type: 'success', title: 'Project updated', description: response.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to update project', description: error.message })
        },
    })

    const form = useAppForm({
        defaultValues: { name: project?.name ?? '', description: project?.description ?? '' },
        validators: { onSubmit: editSchema },
        onSubmit: async ({ value }) => {
            await updateMutation.mutateAsync(editSchema.parse(value))
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Edit Project</DialogTitle>
                    <DialogDescription>Update project name and description.</DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <form.AppField name="name">{(field) => <field.FormInput label="Project Name" />}</form.AppField>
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

function ServiceKindIcon({ kind }: { kind: Project['services'][number]['kind'] }) {
    if (kind === 'database') return <Database size={12} className="text-primary" />
    if (kind === 'template') return <Grid2 size={12} className="text-primary" />
    return <CpuBolt size={12} className="text-primary" />
}

function ProjectsPage() {
    const queryClient = useQueryClient()
    const [search, setSearch] = useState('')
    const [page, setPage] = useState(1)
    const [createOpen, setCreateOpen] = useState(false)
    const [importOpen, setImportOpen] = useState(false)
    const [editing, setEditing] = useState<Project | null>(null)
    const [deleting, setDeleting] = useState<Project | null>(null)

    const {
        data: projectsData,
        isLoading,
        isPlaceholderData,
    } = useQuery({
        queryKey: ['projects', search, page],
        queryFn: () => projectsApi.list({ search: search.trim() || undefined, page }),
        placeholderData: keepPreviousData,
    })
    const projects = projectsData?.data.data ?? []
    const total = projectsData?.data.meta.total ?? 0
    const totalPages = projectsData?.data.meta.totalPages ?? 1

    useEffect(() => {
        if (!isPlaceholderData && page > totalPages) {
            setPage(totalPages)
        }
    }, [isPlaceholderData, page, totalPages])

    function handleSearchChange(value: string) {
        setSearch(value)
        setPage(1)
    }

    const { data: namespacesData } = useQuery({
        queryKey: ['available-namespaces'],
        queryFn: projectsApi.availableNamespaces,
        enabled: importOpen,
    })
    const availableNamespaces = namespacesData?.data.data ?? []

    const deleteMutation = useMutation({
        mutationFn: (id: string) => projectsApi.remove(id),
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'Project deleted', description: response.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to delete project', description: error.message })
        },
    })

    return (
        <>
            <PageHeader
                title="Projects"
                subtitle="Organize your applications and managed databases."
                actions={
                    <div className="flex items-center gap-2">
                        <Button variant="outline" onClick={() => setImportOpen(true)}>
                            <Folder2 data-icon="inline-start" />
                            Import Project
                        </Button>
                        <Button onClick={() => setCreateOpen(true)}>
                            <Plus data-icon="inline-start" />
                            Create Project
                        </Button>
                    </div>
                }
            />

            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <SearchInput
                    className="max-w-md flex-1"
                    value={search}
                    onValueChange={handleSearchChange}
                    placeholder="Search projects..."
                />
                <p className="text-muted-foreground text-xs">
                    Showing <span className="text-foreground font-semibold">{projects.length}</span> of {total} projects
                </p>
            </div>

            {isLoading ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-56 w-full rounded-lg" />
                    ))}
                </div>
            ) : projects.length === 0 ? (
                <Card>
                    <CardContent>
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Folder2 />
                                </EmptyMedia>
                                <EmptyTitle>{search ? 'No matching projects' : 'No projects yet'}</EmptyTitle>
                                <EmptyDescription>
                                    {search
                                        ? 'Try clearing your search filter or create a new project.'
                                        : 'Create your first project to deploy Git applications or managed databases.'}
                                </EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                <Button size="sm" onClick={() => setCreateOpen(true)}>
                                    <FolderAdd data-icon="inline-start" />
                                    Create Project
                                </Button>
                            </EmptyContent>
                        </Empty>
                    </CardContent>
                </Card>
            ) : (
                <>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {projects.map((project) => (
                            <Card key={project.id} className="transition-shadow hover:shadow-sm">
                                <CardHeader>
                                    <CardTitle className="flex min-w-0 items-center justify-between gap-2">
                                        <Link
                                            to="/projects/$namespace"
                                            params={{ namespace: project.namespace }}
                                            title={project.name}
                                            className="hover:text-primary min-w-0 flex-1 truncate transition-colors"
                                        >
                                            {project.name}
                                        </Link>
                                        <div className="flex items-center gap-1.5">
                                            <Badge variant="outline">{project.namespace}</Badge>
                                            <Badge variant="outline" className={namespaceStatusBadgeClass(project.status)}>
                                                {project.status}
                                            </Badge>
                                        </div>
                                    </CardTitle>
                                    <CardDescription>{project.description || 'No description provided'}</CardDescription>
                                </CardHeader>

                                <CardContent className="flex-1 gap-3">
                                    <div className="bg-muted/50 flex flex-col rounded-lg p-1.5 text-xs">
                                        {project.services.length === 0 ? (
                                            <span className="text-muted-foreground px-1.5 py-0.5">No services found</span>
                                        ) : (
                                            <>
                                                {project.services.slice(0, 3).map((svc) => (
                                                    <Link
                                                        key={svc.id}
                                                        to="/projects/$namespace/$release"
                                                        params={{ namespace: project.namespace, release: svc.releaseName }}
                                                        className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-0.5"
                                                    >
                                                        <span className="flex min-w-0 items-center gap-1.5">
                                                            <ServiceKindIcon kind={svc.kind} />
                                                            <span className="text-foreground truncate font-medium">{svc.name}</span>
                                                        </span>
                                                        <ArrowUpRight size={12} />
                                                    </Link>
                                                ))}
                                                {project.services.length > 3 ? (
                                                    <p className="text-muted-foreground px-1.5 py-0.5 text-[11px]">
                                                        +{project.services.length - 3} more services
                                                    </p>
                                                ) : null}
                                            </>
                                        )}
                                    </div>
                                </CardContent>

                                <CardFooter className="border-border justify-between gap-2 border-t text-xs">
                                    <span className="text-muted-foreground truncate">Updated {formatRelativeTime(project.updatedAt)}</span>
                                    <div className="flex items-center gap-1">
                                        {project.canManage ? (
                                            <>
                                                <Button
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    title="Edit project"
                                                    aria-label="Edit project"
                                                    className="text-muted-foreground hover:text-foreground"
                                                    onClick={() => setEditing(project)}
                                                >
                                                    <Edit2 />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    title="Delete project"
                                                    aria-label="Delete project"
                                                    className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                                    onClick={() => setDeleting(project)}
                                                >
                                                    <Trash />
                                                </Button>
                                            </>
                                        ) : null}
                                        <Button
                                            variant="outline"
                                            size="xs"
                                            nativeButton={false}
                                            render={<Link to="/projects/$namespace" params={{ namespace: project.namespace }} />}
                                        >
                                            Manage
                                        </Button>
                                    </div>
                                </CardFooter>
                            </Card>
                        ))}
                    </div>
                    <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
                </>
            )}

            <CreateProjectDialog key={createOpen ? 'create-open' : 'create-closed'} open={createOpen} onOpenChange={setCreateOpen} />
            <ImportNamespaceDialog
                key={importOpen ? 'import-open' : 'import-closed'}
                open={importOpen}
                onOpenChange={setImportOpen}
                namespaces={availableNamespaces}
            />
            <EditProjectDialog
                key={editing?.id ? `edit-${editing.id}` : 'edit-closed'}
                project={editing}
                open={Boolean(editing)}
                onOpenChange={(open) => !open && setEditing(null)}
            />

            <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently remove the project, its namespace and its {deleting?.services.length ?? 0} associated
                            services, containers and deployment history.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={deleteMutation.isPending}
                            onClick={() => deleting && deleteMutation.mutate(deleting.id)}
                        >
                            {deleteMutation.isPending ? 'Deleting...' : 'Delete Project'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
