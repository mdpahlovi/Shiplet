import { PageHeader } from '@/components/layout/page-header'
import { ServerStatusBadge } from '@/components/shared/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { CheckCircle, CloseCircle, CpuBolt, Plus, Server as ServerIcon, ShieldCheck } from 'reicon-react'

export const Route = createFileRoute('/__main/servers/')({
    component: ServersPage,
})

function ServersPage() {
    const queryClient = useQueryClient()
    const [addOpen, setAddOpen] = useState(false)
    const [diagnostics, setDiagnostics] = useState<{
        serverName: string
        ok: boolean
        checks: { name: string; ok: boolean; detail?: string }[]
    } | null>(null)

    const [name, setName] = useState('')
    const [ip, setIp] = useState('')
    const [port, setPort] = useState('22')
    const [username, setUsername] = useState('root')
    const [sshKeyId, setSshKeyId] = useState('key_deploy')
    const [description, setDescription] = useState('')

    const { data: servers, isLoading } = useQuery({
        queryKey: ['servers'],
        queryFn: () => api.servers.list(),
        refetchInterval: 3000,
    })

    const { data: sshKeys = [] } = useQuery({
        queryKey: ['ssh-keys'],
        queryFn: () => api.settings.sshKeys.list(),
    })

    const createMutation = useMutation({
        mutationFn: () =>
            api.servers.create({
                name: name.trim(),
                ip: ip.trim(),
                port: Number(port) || 22,
                username: username.trim() || 'root',
                sshKeyId: sshKeyId || null,
                description: description.trim(),
            }),
        onSuccess: async (srv) => {
            await queryClient.invalidateQueries({ queryKey: ['servers'] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            setAddOpen(false)
            setName('')
            setIp('')
            setDescription('')
            toast.add({
                type: 'success',
                title: 'Server added',
                description: `Provisioning Docker & Traefik on ${srv.name} (${srv.ip})...`,
            })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Failed to add server' })
        },
    })

    const validateMutation = useMutation({
        mutationFn: async (srv: { id: string; name: string }) => {
            const res = await api.servers.validate(srv.id)
            return { serverName: srv.name, ...res }
        },
        onSuccess: (res) => {
            setDiagnostics(res)
        },
    })

    return (
        <div className="flex flex-col gap-4">
            <PageHeader
                title="Servers"
                subtitle="Connect remote Linux VPS nodes via SSH to distribute containers across multiple machines."
                actions={
                    <Button onClick={() => setAddOpen(true)}>
                        <Plus data-icon="inline-start" />
                        Add Remote Server
                    </Button>
                }
            />

            {isLoading || !servers ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-72 w-full rounded-lg" />
                    ))}
                </div>
            ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {servers.map((srv) => (
                        <Card key={srv.id} className="justify-between">
                            <CardHeader>
                                <div className="flex items-start gap-3">
                                    <div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
                                        <ServerIcon size={18} />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <CardTitle className="truncate text-base font-semibold">
                                                <Link
                                                    to="/servers/$serverId"
                                                    params={{ serverId: srv.id }}
                                                    className="hover:text-primary transition-colors"
                                                >
                                                    {srv.name}
                                                </Link>
                                            </CardTitle>
                                            {srv.isLocal ? <Badge variant="outline">Primary</Badge> : null}
                                        </div>
                                        <CardDescription className="truncate font-mono text-xs">
                                            {srv.username}@{srv.ip}:{srv.port}
                                        </CardDescription>
                                    </div>
                                </div>
                                <CardAction>
                                    <ServerStatusBadge status={srv.status} />
                                </CardAction>
                            </CardHeader>

                            <CardContent className="gap-4">
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                    <Badge variant="outline">{srv.os}</Badge>
                                    <Badge variant="outline">Docker {srv.dockerVersion}</Badge>
                                    <Badge variant="secondary">
                                        <CpuBolt /> {srv.cpuCores} vCPU · {Math.round(srv.memoryMb / 1024)} GB
                                    </Badge>
                                </div>

                                <div className="flex flex-col gap-2.5">
                                    <div className="flex flex-col gap-1">
                                        <div className="flex justify-between text-xs">
                                            <span className="text-muted-foreground">CPU Load</span>
                                            <span className="text-foreground font-mono font-semibold">{srv.metrics.cpu}%</span>
                                        </div>
                                        <Progress value={srv.metrics.cpu} />
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <div className="flex justify-between text-xs">
                                            <span className="text-muted-foreground">RAM Usage</span>
                                            <span className="text-foreground font-mono font-semibold">{srv.metrics.memory}%</span>
                                        </div>
                                        <Progress value={srv.metrics.memory} />
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <div className="flex justify-between text-xs">
                                            <span className="text-muted-foreground">Disk ({srv.diskGb} GB)</span>
                                            <span className="text-foreground font-mono font-semibold">{srv.metrics.disk}%</span>
                                        </div>
                                        <Progress value={srv.metrics.disk} />
                                    </div>
                                </div>

                                <div className="bg-muted/50 flex items-center justify-between rounded-xl px-3 py-2 font-mono text-xs">
                                    <span className="text-muted-foreground">Network I/O</span>
                                    <span>
                                        ↓ {srv.metrics.networkIn} KB/s · ↑ {srv.metrics.networkOut} KB/s
                                    </span>
                                </div>
                            </CardContent>

                            <CardFooter className="border-border justify-between border-t">
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => validateMutation.mutate({ id: srv.id, name: srv.name })}
                                    disabled={validateMutation.isPending}
                                >
                                    <ShieldCheck data-icon="inline-start" />
                                    Validate SSH
                                </Button>
                                <Button
                                    variant="outline"
                                    size="xs"
                                    render={<Link to="/servers/$serverId" params={{ serverId: srv.id }} />}
                                >
                                    Inspect Node →
                                </Button>
                            </CardFooter>
                        </Card>
                    ))}
                </div>
            )}

            {/* Add Remote Server Dialog */}
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Add Remote Server</DialogTitle>
                        <DialogDescription>
                            Shiplet will connect over SSH and bootstrap Docker Engine, Swarm & Traefik proxy automatically.
                        </DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            createMutation.mutate()
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <Field>
                                    <FieldLabel htmlFor="srv-name">Server Name</FieldLabel>
                                    <Input
                                        id="srv-name"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder="hetzner-nbg1"
                                        required
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel htmlFor="srv-ip">IP Address / Hostname</FieldLabel>
                                    <Input
                                        id="srv-ip"
                                        value={ip}
                                        onChange={(e) => setIp(e.target.value)}
                                        placeholder="159.69.22.104"
                                        className="font-mono text-xs"
                                        required
                                    />
                                </Field>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-3">
                                <Field>
                                    <FieldLabel htmlFor="srv-user">SSH User</FieldLabel>
                                    <Input
                                        id="srv-user"
                                        value={username}
                                        onChange={(e) => setUsername(e.target.value)}
                                        placeholder="root"
                                        className="font-mono text-xs"
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel htmlFor="srv-port">SSH Port</FieldLabel>
                                    <Input
                                        id="srv-port"
                                        type="number"
                                        value={port}
                                        onChange={(e) => setPort(e.target.value)}
                                        className="font-mono text-xs"
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel>SSH Key</FieldLabel>
                                    <Select value={sshKeyId} onValueChange={(v) => v && setSshKeyId(v)}>
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectGroup>
                                                {sshKeys.map((k) => (
                                                    <SelectItem key={k.id} value={k.id}>
                                                        {k.name}
                                                    </SelectItem>
                                                ))}
                                            </SelectGroup>
                                        </SelectContent>
                                    </Select>
                                </Field>
                            </div>

                            <Field>
                                <FieldLabel htmlFor="srv-desc">Description</FieldLabel>
                                <Input
                                    id="srv-desc"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="EU worker node"
                                />
                            </Field>
                        </FieldGroup>

                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setAddOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!name.trim() || !ip.trim() || createMutation.isPending}>
                                {createMutation.isPending ? 'Connecting...' : 'Add & Provision Server'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Diagnostics Dialog */}
            <Dialog open={Boolean(diagnostics)} onOpenChange={(open) => !open && setDiagnostics(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Node Verification — {diagnostics?.serverName}</DialogTitle>
                        <DialogDescription> automated health and connectivity checks</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-2 py-2">
                        {diagnostics?.checks.map((c) => (
                            <div
                                key={c.name}
                                className="border-border bg-muted/40 flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs"
                            >
                                <span className="font-medium">{c.name}</span>
                                <div className="flex items-center gap-2">
                                    {c.detail ? <code className="text-muted-foreground font-mono">{c.detail}</code> : null}
                                    {c.ok ? (
                                        <span className="text-success inline-flex items-center gap-1 font-semibold">
                                            <CheckCircle size={14} /> Passed
                                        </span>
                                    ) : (
                                        <span className="text-destructive inline-flex items-center gap-1 font-semibold">
                                            <CloseCircle size={14} /> Failed
                                        </span>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                    <DialogFooter showCloseButton />
                </DialogContent>
            </Dialog>
        </div>
    )
}
