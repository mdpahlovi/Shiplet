import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SearchInput } from '@/components/ui/search-input'
import { projectsApi, servicesApi, type Project } from '@/lib/api'
import { MODULE_KEYS, MODULES } from '@/lib/module'
import { MODULE_ICONS } from '@/lib/module-icons'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { createElement, useEffect, useState } from 'react'
import { CpuBolt, Database, Folder2, Grid2 } from 'reicon-react'

function ServiceKindIcon({ kind }: { kind: Project['services'][number]['kind'] }) {
    if (kind === 'database') return <Database size={14} className="text-primary" />
    if (kind === 'template') return <Grid2 size={14} className="text-primary" />
    return <CpuBolt size={14} className="text-primary" />
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const navigate = useNavigate()
    const [search, setSearch] = useState('')

    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault()
                onOpenChange(!open)
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [open, onOpenChange])

    const { data: projectsData } = useQuery({
        queryKey: ['projects', search, 1],
        queryFn: () => projectsApi.list({ search: search.trim() || undefined }),
        enabled: open,
    })
    const projects = projectsData?.data.data ?? []

    const { data: servicesData } = useQuery({
        queryKey: ['services', search, 1],
        queryFn: () => servicesApi.list({ search: search.trim() || undefined }),
        enabled: open,
    })
    const services = servicesData?.data.data ?? []

    const query = search.trim().toLowerCase()
    const matchingModules = MODULE_KEYS.map((key) => ({ key, ...MODULES[key] })).filter(
        (m) => !query || m.title.toLowerCase().includes(query) || m.description.toLowerCase().includes(query),
    )

    function handleOpenChange(nextOpen: boolean) {
        if (!nextOpen) setSearch('')
        onOpenChange(nextOpen)
    }

    function go(cb: () => void) {
        handleOpenChange(false)
        cb()
    }

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent showCloseButton={false} className="sm:max-w-lg">
                <DialogHeader className="sr-only">
                    <DialogTitle>Quick Jump</DialogTitle>
                    <DialogDescription>Search across projects, services and pages.</DialogDescription>
                </DialogHeader>

                <SearchInput autoFocus value={search} onValueChange={setSearch} placeholder="Jump to project, service or page..." />

                <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
                    {projects.length > 0 ? (
                        <div className="flex flex-col gap-1">
                            <p className="text-muted-foreground px-2 text-xs font-semibold">Projects</p>
                            {projects.map((prj) => (
                                <button
                                    key={prj.id}
                                    type="button"
                                    onClick={() =>
                                        go(() => void navigate({ to: '/projects/$namespace', params: { namespace: prj.namespace } }))
                                    }
                                    className="hover:bg-muted flex items-center justify-between gap-2 rounded-xl px-3 py-2 transition-colors"
                                >
                                    <div className="flex items-center gap-2">
                                        <Folder2 size={14} className="text-primary" />
                                        <p className="text-foreground text-sm font-medium">{prj.name}</p>
                                    </div>
                                    <Badge variant="outline">{prj.namespace}</Badge>
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {services.length > 0 ? (
                        <div className="flex flex-col gap-1">
                            <p className="text-muted-foreground px-2 text-xs font-semibold">Services</p>
                            {services.map((svc) => (
                                <button
                                    key={svc.id}
                                    type="button"
                                    onClick={() =>
                                        go(
                                            () =>
                                                void navigate({
                                                    to: '/projects/$namespace/$release',
                                                    params: { namespace: svc.namespace, release: svc.releaseName },
                                                }),
                                        )
                                    }
                                    className="hover:bg-muted flex items-center justify-between gap-2 rounded-xl px-3 py-2 transition-colors"
                                >
                                    <div className="flex items-center gap-2">
                                        <ServiceKindIcon kind={svc.kind} />
                                        <p className="text-foreground text-sm font-medium">{svc.name}</p>
                                    </div>
                                    <Badge variant="outline">{svc.releaseName}</Badge>
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {matchingModules.length > 0 ? (
                        <div className="flex flex-col gap-1">
                            <p className="text-muted-foreground px-2 text-xs font-semibold">Navigation</p>
                            {matchingModules.map((mod) => (
                                <button
                                    key={mod.path}
                                    type="button"
                                    onClick={() => go(() => void navigate({ to: mod.path }))}
                                    className="hover:bg-muted flex items-center justify-between gap-2 rounded-xl px-3 py-2 transition-colors"
                                >
                                    <div className="flex items-center gap-2">
                                        {createElement(MODULE_ICONS[mod.key], { size: 14 })}
                                        <p className="text-foreground text-sm font-medium">{mod.title}</p>
                                    </div>
                                    <Badge variant="outline">{mod.path}</Badge>
                                </button>
                            ))}
                        </div>
                    ) : null}
                </div>
            </DialogContent>
        </Dialog>
    )
}
