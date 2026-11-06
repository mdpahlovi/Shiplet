import { PageHeader } from '@/components/layout/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from '@/components/ui/toast'
import type { Template, TemplateCategory } from '@/lib/api'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { ArrowUpRight, Grid2, Rocket2, Search } from 'reicon-react'

export const Route = createFileRoute('/__main/templates')({
    component: TemplatesPage,
})

const CATEGORIES: { value: 'all' | TemplateCategory; label: string }[] = [
    { value: 'all', label: 'All Templates' },
    { value: 'cms', label: 'CMS & Blogs' },
    { value: 'analytics', label: 'Analytics' },
    { value: 'automation', label: 'Automation' },
    { value: 'devtools', label: 'DevTools' },
    { value: 'monitoring', label: 'Monitoring' },
    { value: 'database', label: 'Backends & DB' },
    { value: 'storage', label: 'Storage' },
    { value: 'ai', label: 'AI & LLMs' },
]

function TemplatesPage() {
    const navigate = useNavigate()
    const queryClient = useQueryClient()

    const [category, setCategory] = useState<'all' | TemplateCategory>('all')
    const [search, setSearch] = useState('')
    const [deployingTemplate, setDeployingTemplate] = useState<Template | null>(null)
    const [projectId, setProjectId] = useState('prj_tools')
    const [serverId, setServerId] = useState('srv_local')
    const [customName, setCustomName] = useState('')

    const { data: templates = [] } = useQuery({
        queryKey: ['templates'],
        queryFn: () => api.templates.list(),
    })

    const { data: projects = [] } = useQuery({
        queryKey: ['projects'],
        queryFn: () => api.projects.list(),
    })

    const { data: servers = [] } = useQuery({
        queryKey: ['servers'],
        queryFn: () => api.servers.list(),
    })

    const deployMutation = useMutation({
        mutationFn: () =>
            api.templates.deploy(deployingTemplate!.id, {
                projectId,
                serverId,
                name: customName.trim() || deployingTemplate!.name,
            }),
        onSuccess: async (service) => {
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            setDeployingTemplate(null)
            toast.add({
                type: 'success',
                title: `${service.name} deployed`,
                description: 'Docker Compose stack created and deployment started.',
            })
            await navigate({
                to: '/projects/$projectId/services/$serviceId',
                params: { projectId: service.projectId, serviceId: service.id },
            })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Template deploy failed' })
        },
    })

    const filtered = templates.filter((tpl) => {
        if (category !== 'all' && tpl.category !== category) return false
        if (
            search &&
            !tpl.name.toLowerCase().includes(search.toLowerCase()) &&
            !tpl.description.toLowerCase().includes(search.toLowerCase()) &&
            !tpl.tags.some((t) => t.toLowerCase().includes(search.toLowerCase()))
        ) {
            return false
        }
        return true
    })

    function openDeploy(tpl: Template) {
        setDeployingTemplate(tpl)
        setCustomName(tpl.name)
        if (projects.length > 0 && !projects.some((p) => p.id === projectId)) {
            setProjectId(projects[0].id)
        }
        if (servers.length > 0 && !servers.some((s) => s.id === serverId)) {
            setServerId(servers[0].id)
        }
    }

    return (
        <div className="flex flex-col gap-4">
            <PageHeader
                title="One-Click Templates"
                subtitle="Deploy pre-configured open-source applications and multi-container stacks in seconds."
            />

            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                <div className="bg-card flex flex-wrap items-center gap-1 rounded-2xl p-1">
                    {CATEGORIES.map((cat) => (
                        <button
                            key={cat.value}
                            type="button"
                            onClick={() => setCategory(cat.value)}
                            className={cn(
                                'flex h-8 items-center rounded-xl px-3.5 text-xs font-semibold transition-colors',
                                category === cat.value
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {cat.label}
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
                        placeholder="Search 16+ open-source apps..."
                        className="bg-card pl-9"
                    />
                </div>
            </div>

            {filtered.length === 0 ? (
                <Card>
                    <CardContent>
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Grid2 />
                                </EmptyMedia>
                                <EmptyTitle>No templates found</EmptyTitle>
                                <EmptyDescription>Try selecting another category or clearing your search query.</EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    </CardContent>
                </Card>
            ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filtered.map((tpl) => (
                        <Card key={tpl.id} className="justify-between transition-shadow hover:shadow-sm">
                            <CardHeader>
                                <div className="flex items-start gap-3">
                                    <div
                                        style={{ backgroundColor: tpl.accent }}
                                        className="flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-xs"
                                    >
                                        {tpl.initials}
                                    </div>
                                    <div className="min-w-0">
                                        <CardTitle className="truncate text-base font-semibold">{tpl.name}</CardTitle>
                                        <CardDescription className="font-mono text-xs">v{tpl.version}</CardDescription>
                                    </div>
                                </div>
                                <CardAction>
                                    <Badge variant="outline" className="capitalize">
                                        {tpl.category}
                                    </Badge>
                                </CardAction>
                            </CardHeader>

                            <CardContent className="gap-3">
                                <p className="text-muted-foreground text-xs leading-relaxed">{tpl.description}</p>
                                <div className="flex flex-wrap gap-1">
                                    {tpl.tags.map((t) => (
                                        <Badge key={t} variant="secondary" className="text-[11px]">
                                            {t}
                                        </Badge>
                                    ))}
                                </div>
                            </CardContent>

                            <CardFooter className="border-border justify-between border-t">
                                <a
                                    href={tpl.website}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
                                >
                                    Docs
                                    <ArrowUpRight size={12} />
                                </a>
                                <Button size="xs" onClick={() => openDeploy(tpl)}>
                                    <Rocket2 data-icon="inline-start" />
                                    Deploy
                                </Button>
                            </CardFooter>
                        </Card>
                    ))}
                </div>
            )}

            {/* Deploy Template Modal */}
            <Dialog open={Boolean(deployingTemplate)} onOpenChange={(open) => !open && setDeployingTemplate(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Deploy {deployingTemplate?.name}</DialogTitle>
                        <DialogDescription>
                            Provisions a ready-to-run Docker Compose stack with persistent volumes.
                        </DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            deployMutation.mutate()
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <Field>
                                <FieldLabel htmlFor="tpl-svc-name">Service Name</FieldLabel>
                                <Input
                                    id="tpl-svc-name"
                                    value={customName}
                                    onChange={(e) => setCustomName(e.target.value)}
                                    required
                                />
                            </Field>

                            <Field>
                                <FieldLabel>Target Project</FieldLabel>
                                <Select value={projectId} onValueChange={(v) => v && setProjectId(v)}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectGroup>
                                            {projects.map((p) => (
                                                <SelectItem key={p.id} value={p.id}>
                                                    {p.name}
                                                </SelectItem>
                                            ))}
                                        </SelectGroup>
                                    </SelectContent>
                                </Select>
                            </Field>

                            <Field>
                                <FieldLabel>Target Server</FieldLabel>
                                <Select value={serverId} onValueChange={(v) => v && setServerId(v)}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectGroup>
                                            {servers.map((s) => (
                                                <SelectItem key={s.id} value={s.id}>
                                                    {s.name} ({s.ip})
                                                </SelectItem>
                                            ))}
                                        </SelectGroup>
                                    </SelectContent>
                                </Select>
                            </Field>
                        </FieldGroup>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setDeployingTemplate(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={deployMutation.isPending || projects.length === 0}>
                                {deployMutation.isPending ? 'Deploying...' : `Deploy ${deployingTemplate?.name ?? ''}`}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    )
}
