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
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import type { ProjectSummary } from '@/lib/api'
import { api } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { CpuBolt, Database, Edit2, Folder2, FolderAdd, Layers, More, Plus, Search, Trash } from 'reicon-react'

export const Route = createFileRoute('/__main/projects/')({
    component: ProjectsPage,
})

function ProjectsPage() {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const [search, setSearch] = useState('')
    const [createOpen, setCreateOpen] = useState(false)
    const [editing, setEditing] = useState<ProjectSummary | null>(null)
    const [deleting, setDeleting] = useState<ProjectSummary | null>(null)

    const [name, setName] = useState('')
    const [description, setDescription] = useState('')

    const { data: projects, isLoading } = useQuery({
        queryKey: ['projects'],
        queryFn: () => api.projects.list(),
        refetchInterval: 5000,
    })

    const createMutation = useMutation({
        mutationFn: (payload: { name: string; description?: string }) => api.projects.create(payload),
        onSuccess: async (created) => {
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            setCreateOpen(false)
            setName('')
            setDescription('')
            toast.add({
                type: 'success',
                title: 'Project created',
                description: `${created.name} is ready for services.`,
            })
            await navigate({ to: '/projects/$projectId', params: { projectId: created.id } })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Failed to create project' })
        },
    })

    const updateMutation = useMutation({
        mutationFn: (payload: { id: string; name: string; description: string }) =>
            api.projects.update(payload.id, { name: payload.name, description: payload.description }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            setEditing(null)
            toast.add({ type: 'success', title: 'Project updated' })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Failed to update project' })
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (id: string) => api.projects.remove(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'Project deleted' })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Failed to delete project' })
        },
    })

    const filtered = (projects ?? []).filter(
        (p) =>
            p.name.toLowerCase().includes(search.toLowerCase()) ||
            p.description.toLowerCase().includes(search.toLowerCase()) ||
            p.services.some((s) => s.name.toLowerCase().includes(search.toLowerCase())),
    )

    function openCreate() {
        setName('')
        setDescription('')
        setCreateOpen(true)
    }

    function openEdit(project: ProjectSummary) {
        setName(project.name)
        setDescription(project.description)
        setEditing(project)
    }

    return (
        <div className="flex flex-col gap-4">
            <PageHeader
                title="Projects"
                subtitle="Organize your applications, managed databases and Docker Compose stacks."
                actions={
                    <Button onClick={openCreate}>
                        <Plus data-icon="inline-start" />
                        New Project
                    </Button>
                }
            />

            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="relative max-w-md flex-1">
                    <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2" />
                    <Input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Filter projects or services..."
                        className="bg-card pl-10"
                    />
                </div>
                <p className="text-muted-foreground text-xs">
                    Showing <span className="text-foreground font-semibold">{filtered.length}</span> of {projects?.length ?? 0} projects
                </p>
            </div>

            {isLoading ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-56 w-full rounded-lg" />
                    ))}
                </div>
            ) : filtered.length === 0 ? (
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
                                        : 'Create your first project to deploy Git applications, databases or Docker Compose stacks.'}
                                </EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                <Button onClick={openCreate}>
                                    <FolderAdd data-icon="inline-start" />
                                    Create Project
                                </Button>
                            </EmptyContent>
                        </Empty>
                    </CardContent>
                </Card>
            ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {filtered.map((project) => {
                        const apps = project.services.filter((s) => s.kind === 'application').length
                        const dbs = project.services.filter((s) => s.kind === 'database').length
                        const compose = project.services.filter((s) => s.kind === 'compose').length

                        return (
                            <Card key={project.id} className="justify-between transition-shadow hover:shadow-sm">
                                <CardHeader>
                                    <div className="flex items-center gap-3">
                                        <div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
                                            <Folder2 size={18} />
                                        </div>
                                        <div className="min-w-0">
                                            <CardTitle className="truncate text-base font-semibold">
                                                <Link
                                                    to="/projects/$projectId"
                                                    params={{ projectId: project.id }}
                                                    className="hover:text-primary transition-colors"
                                                >
                                                    {project.name}
                                                </Link>
                                            </CardTitle>
                                            <CardDescription className="truncate">
                                                {project.description || 'No description provided'}
                                            </CardDescription>
                                        </div>
                                    </div>
                                    <CardAction>
                                        <DropdownMenu>
                                            <DropdownMenuTrigger
                                                render={<Button variant="ghost" size="icon-sm" aria-label="Project options" />}
                                            >
                                                <More />
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="end">
                                                <DropdownMenuGroup>
                                                    <DropdownMenuItem onClick={() => openEdit(project)}>
                                                        <Edit2 />
                                                        Edit project
                                                    </DropdownMenuItem>
                                                </DropdownMenuGroup>
                                                <DropdownMenuSeparator />
                                                <DropdownMenuGroup>
                                                    <DropdownMenuItem variant="destructive" onClick={() => setDeleting(project)}>
                                                        <Trash />
                                                        Delete project
                                                    </DropdownMenuItem>
                                                </DropdownMenuGroup>
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    </CardAction>
                                </CardHeader>

                                <CardContent className="gap-3">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <Badge variant="outline">
                                            <CpuBolt /> {apps} {apps === 1 ? 'App' : 'Apps'}
                                        </Badge>
                                        <Badge variant="outline">
                                            <Database /> {dbs} {dbs === 1 ? 'Database' : 'Databases'}
                                        </Badge>
                                        <Badge variant="outline">
                                            <Layers /> {compose} Compose
                                        </Badge>
                                    </div>

                                    {project.services.length > 0 ? (
                                        <div className="bg-muted/50 flex flex-col gap-1.5 rounded-xl p-2.5">
                                            {project.services.slice(0, 3).map((svc) => (
                                                <Link
                                                    key={svc.id}
                                                    to="/projects/$projectId/services/$serviceId"
                                                    params={{ projectId: project.id, serviceId: svc.id }}
                                                    className="hover:bg-card flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors"
                                                >
                                                    <span className="text-foreground truncate font-medium">{svc.name}</span>
                                                    <ServiceStatusBadge status={svc.status} />
                                                </Link>
                                            ))}
                                            {project.services.length > 3 ? (
                                                <p className="text-muted-foreground px-2 pt-0.5 text-[11px]">
                                                    +{project.services.length - 3} more services
                                                </p>
                                            ) : null}
                                        </div>
                                    ) : (
                                        <p className="text-muted-foreground bg-muted/40 rounded-xl p-3 text-center text-xs">
                                            Empty project — click to add your first service.
                                        </p>
                                    )}
                                </CardContent>

                                <CardFooter className="border-border justify-between border-t text-xs">
                                    <span className="text-muted-foreground">Updated {formatRelativeTime(project.updatedAt)}</span>
                                    <Button
                                        variant="link"
                                        size="xs"
                                        render={<Link to="/projects/$projectId" params={{ projectId: project.id }} />}
                                    >
                                        Open project →
                                    </Button>
                                </CardFooter>
                            </Card>
                        )
                    })}
                </div>
            )}

            {/* Create Project Dialog */}
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Create Project</DialogTitle>
                        <DialogDescription>Group related applications, databases and compose stacks.</DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            createMutation.mutate({ name, description })
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <Field>
                                <FieldLabel htmlFor="project-name">Project Name</FieldLabel>
                                <Input
                                    id="project-name"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="e.g. Acme Production"
                                    required
                                />
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="project-desc">Description</FieldLabel>
                                <Textarea
                                    id="project-desc"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="Short summary of what this project runs"
                                    rows={3}
                                />
                            </Field>
                        </FieldGroup>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setCreateOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!name.trim() || createMutation.isPending}>
                                {createMutation.isPending ? 'Creating...' : 'Create Project'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Edit Project Dialog */}
            <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Edit Project</DialogTitle>
                        <DialogDescription>Update project name and description.</DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            if (!editing) return
                            updateMutation.mutate({ id: editing.id, name, description })
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <Field>
                                <FieldLabel htmlFor="edit-project-name">Project Name</FieldLabel>
                                <Input id="edit-project-name" value={name} onChange={(e) => setName(e.target.value)} required />
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="edit-project-desc">Description</FieldLabel>
                                <Textarea
                                    id="edit-project-desc"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    rows={3}
                                />
                            </Field>
                        </FieldGroup>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setEditing(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!name.trim() || updateMutation.isPending}>
                                {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Delete Confirmation */}
            <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently remove the project and its {deleting?.services.length ?? 0} associated services,
                            containers and deployment history.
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
        </div>
    )
}
