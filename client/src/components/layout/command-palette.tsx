import { ServiceStatusBadge } from '@/components/shared/status-badge'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { MODULE_KEYS, MODULES } from '@/lib/module'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { CpuBolt, Database, Folder2, Grid2, Layers, Search, Server, Widget5 } from 'reicon-react'

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const navigate = useNavigate()
    const [query, setQuery] = useState('')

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

    const { data: projects = [] } = useQuery({
        queryKey: ['projects'],
        queryFn: () => api.projects.list(),
        enabled: open,
    })

    const { data: servers = [] } = useQuery({
        queryKey: ['servers'],
        queryFn: () => api.servers.list(),
        enabled: open,
    })

    const q = query.trim().toLowerCase()

    const matchingProjects = projects.filter((p) => !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q))
    const allServices = projects.flatMap((p) => p.services.map((s) => ({ ...s, projectName: p.name })))
    const matchingServices = allServices.filter(
        (s) => !q || s.name.toLowerCase().includes(q) || s.appName.toLowerCase().includes(q) || s.projectName.toLowerCase().includes(q),
    )
    const matchingServers = servers.filter((srv) => !q || srv.name.toLowerCase().includes(q) || srv.ip.includes(q))
    const matchingModules = MODULE_KEYS.map((k) => MODULES[k]).filter(
        (m) => !q || m.title.toLowerCase().includes(q) || m.description.toLowerCase().includes(q),
    )

    function go(cb: () => void) {
        onOpenChange(false)
        setQuery('')
        cb()
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent showCloseButton={false} className="sm:max-w-lg">
                <DialogHeader className="sr-only">
                    <DialogTitle>Quick Jump</DialogTitle>
                    <DialogDescription>Search across projects, services, servers and pages.</DialogDescription>
                </DialogHeader>

                <div className="relative">
                    <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2" />
                    <Input
                        autoFocus
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Jump to service, project, server or page..."
                        className="pl-10"
                    />
                </div>

                <div className="flex max-h-88 flex-col gap-3 overflow-y-auto pr-1">
                    {matchingServices.length > 0 ? (
                        <div className="flex flex-col gap-1">
                            <p className="text-muted-foreground px-2 text-[11px] font-semibold uppercase">Services</p>
                            {matchingServices.slice(0, 6).map((svc) => (
                                <button
                                    key={svc.id}
                                    type="button"
                                    onClick={() =>
                                        go(() =>
                                            void navigate({
                                                to: '/projects/$projectId/services/$serviceId',
                                                params: { projectId: svc.projectId, serviceId: svc.id },
                                            }),
                                        )
                                    }
                                    className="hover:bg-muted flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors"
                                >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        {svc.kind === 'database' ? (
                                            <Database size={15} className="text-primary shrink-0" />
                                        ) : svc.kind === 'compose' ? (
                                            <Layers size={15} className="text-primary shrink-0" />
                                        ) : (
                                            <CpuBolt size={15} className="text-primary shrink-0" />
                                        )}
                                        <div className="min-w-0">
                                            <p className="text-foreground truncate font-semibold">{svc.name}</p>
                                            <p className="text-muted-foreground truncate text-[11px]">
                                                {svc.projectName} · {svc.appName}
                                            </p>
                                        </div>
                                    </div>
                                    <ServiceStatusBadge status={svc.status} />
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {matchingProjects.length > 0 ? (
                        <div className="flex flex-col gap-1">
                            <p className="text-muted-foreground px-2 text-[11px] font-semibold uppercase">Projects</p>
                            {matchingProjects.map((prj) => (
                                <button
                                    key={prj.id}
                                    type="button"
                                    onClick={() =>
                                        go(() => void navigate({ to: '/projects/$projectId', params: { projectId: prj.id } }))
                                    }
                                    className="hover:bg-muted flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors"
                                >
                                    <div className="flex items-center gap-2.5">
                                        <Folder2 size={15} className="text-primary shrink-0" />
                                        <span className="text-foreground font-semibold">{prj.name}</span>
                                    </div>
                                    <Badge variant="outline">{prj.services.length} services</Badge>
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {matchingServers.length > 0 ? (
                        <div className="flex flex-col gap-1">
                            <p className="text-muted-foreground px-2 text-[11px] font-semibold uppercase">Servers</p>
                            {matchingServers.map((srv) => (
                                <button
                                    key={srv.id}
                                    type="button"
                                    onClick={() =>
                                        go(() => void navigate({ to: '/servers/$serverId', params: { serverId: srv.id } }))
                                    }
                                    className="hover:bg-muted flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors"
                                >
                                    <div className="flex items-center gap-2.5">
                                        <Server size={15} className="text-primary shrink-0" />
                                        <span className="text-foreground font-semibold">{srv.name}</span>
                                    </div>
                                    <code className="text-muted-foreground font-mono text-[11px]">{srv.ip}</code>
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {matchingModules.length > 0 ? (
                        <div className="flex flex-col gap-1">
                            <p className="text-muted-foreground px-2 text-[11px] font-semibold uppercase">Navigation</p>
                            {matchingModules.map((mod) => (
                                <button
                                    key={mod.path}
                                    type="button"
                                    onClick={() => go(() => void navigate({ to: mod.path }))}
                                    className="hover:bg-muted flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors"
                                >
                                    <div className="flex items-center gap-2.5">
                                        {mod.path === '/templates' ? (
                                            <Grid2 size={15} className="text-muted-foreground" />
                                        ) : (
                                            <Widget5 size={15} className="text-muted-foreground" />
                                        )}
                                        <span className="text-foreground font-medium">{mod.title}</span>
                                    </div>
                                    <span className="text-muted-foreground font-mono text-[11px]">{mod.path}</span>
                                </button>
                            ))}
                        </div>
                    ) : null}
                </div>
            </DialogContent>
        </Dialog>
    )
}
