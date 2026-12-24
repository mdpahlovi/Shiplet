import { useAppForm } from '@/components/form/form-context'
import { PageHeader } from '@/components/layout/page-header'
import { ServerStatusBadge } from '@/components/shared/status-badge'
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
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Pagination } from '@/components/ui/pagination'
import { Progress } from '@/components/ui/progress'
import { SearchInput } from '@/components/ui/search-input'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, Server, ServerMetrics, ServerTestResult, ShipletNode, SshKey } from '@/lib/api'
import { SERVER_AUTH_TYPE_OPTIONS, serversApi, shipletApi, sshKeysApi } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { nodeRoleBadgeClass } from '@/lib/utils'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { CheckCircle, CloseCircle, Edit2, Plus, Server as ServerIcon, ShieldCheck, Trash } from 'reicon-react'
import { z } from 'zod'

export const Route = createFileRoute('/__main/servers')({
    component: ServersPage,
})

const hostSchema = z
    .string()
    .trim()
    .min(1, 'Host or IP address is required')
    .pipe(z.union([z.hostname(), z.ipv4(), z.ipv6()], { error: 'Invalid hostname, IPv4, or IPv6 address' }))

const portSchema = z
    .string()
    .trim()
    .min(1, 'Port is required')
    .transform((v) => Number(v))
    .pipe(z.number().int('Must be a whole number').min(1, 'Min port is 1').max(65535, 'Max port is 65535'))

function buildServerFormSchema(editing: Server | null) {
    return z
        .object({
            name: z.string().trim().min(1, 'Server name is required').max(100),
            host: hostSchema,
            port: portSchema,
            username: z.string().trim().min(1, 'SSH username is required').max(100),
            authType: z.enum(['ssh_key', 'password']),
            sshKeyId: z.string().trim(),
            password: z.string(),
            description: z
                .string()
                .trim()
                .max(500)
                .transform((v) => v || null),
            shared: z.boolean(),
        })
        .superRefine((values, ctx) => {
            if (values.authType === 'ssh_key' && !values.sshKeyId) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['sshKeyId'],
                    message: 'Select an SSH key',
                })
            }
            const needsPassword = values.authType === 'password' && (!editing || !editing.hasPassword)
            if (needsPassword && !values.password) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['password'],
                    message: 'Password is required',
                })
            }
        })
}

type ServerDiagnostics = {
    server: string
    result: ServerTestResult | null
    error?: string
}

function normalizeHostId(value: string | null | undefined): string | null {
    const trimmed = value?.trim().toLowerCase()
    return trimmed || null
}

function findMatchingNode(nodes: readonly ShipletNode[], metrics: ServerMetrics | null): ShipletNode | null {
    if (!metrics || nodes.length === 0) return null

    const bootId = normalizeHostId(metrics.bootId)
    const machineId = normalizeHostId(metrics.machineId)
    if (!bootId && !machineId) return null

    if (bootId && machineId) {
        const exactMatch = nodes.find((node) => normalizeHostId(node.bootId) === bootId && normalizeHostId(node.machineId) === machineId)
        if (exactMatch) return exactMatch
    }

    if (machineId) {
        const machineMatches = nodes.filter((node) => normalizeHostId(node.machineId) === machineId)
        if (machineMatches.length === 1) return machineMatches[0]
    }

    if (bootId) {
        const bootMatches = nodes.filter((node) => normalizeHostId(node.bootId) === bootId)
        if (bootMatches.length === 1) return bootMatches[0]
    }

    return null
}

function ServerFormDialog({
    open,
    onOpenChange,
    editing,
    sshKeys,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: Server | null
    sshKeys: SshKey[]
}) {
    const queryClient = useQueryClient()
    const schema = useMemo(() => buildServerFormSchema(editing), [editing])

    const saveMutation = useMutation({
        mutationFn: async (values: z.output<typeof schema>) => {
            const payload = {
                name: values.name,
                host: values.host,
                port: values.port,
                username: values.username,
                authType: values.authType,
                sshKeyId: values.authType === 'ssh_key' ? values.sshKeyId : null,
                password: values.authType === 'password' ? values.password || undefined : undefined,
                description: values.description,
                shared: values.shared,
            }

            if (editing) {
                return serversApi.update(editing.id, payload)
            } else {
                return serversApi.create(payload)
            }
        },
        onSuccess: async (response) => {
            const saved = response.data.data
            await queryClient.invalidateQueries({ queryKey: ['servers'] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: editing ? 'Server updated' : 'Server added',
                description: `${saved.name} (${saved.username}@${saved.host}:${saved.port})`,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: editing ? 'Failed to update server' : 'Failed to add server',
                description: error.message,
            })
        },
    })

    const testMutation = useMutation({
        mutationFn: async () => {
            const values = form.state.values
            const parsedHost = hostSchema.safeParse(values.host)
            if (!parsedHost.success) {
                throw { status: 400, message: parsedHost.error.issues[0]?.message ?? 'Invalid hostname, IPv4, or IPv6 address' }
            }
            const host = parsedHost.data

            const parsedPort = portSchema.safeParse(values.port)
            if (!parsedPort.success) {
                throw { status: 400, message: parsedPort.error.issues[0]?.message ?? 'Invalid port' }
            }
            const port = parsedPort.data

            if (values.authType === 'ssh_key' && !values.sshKeyId.trim()) {
                throw { status: 400, message: 'Select an SSH key first' }
            }

            if (values.authType === 'password' && !values.password) {
                if (
                    editing &&
                    editing.hasPassword &&
                    editing.host === host &&
                    editing.port === port &&
                    editing.username === values.username.trim()
                ) {
                    return serversApi.testSaved(editing.id)
                }
                throw { status: 400, message: 'Enter a password to test the connection' }
            }

            return serversApi.test({
                host,
                port,
                username: values.username.trim() || 'root',
                authType: values.authType,
                sshKeyId: values.authType === 'ssh_key' ? values.sshKeyId.trim() : null,
                password: values.authType === 'password' ? values.password : null,
            })
        },
        onSuccess: (response) => {
            const data = response.data.data
            toast.add({
                type: 'success',
                title: data.message,
                description: [data.os, `${data.latencyMs} ms`].filter(Boolean).join(' • '),
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'SSH connection failed',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            name: editing?.name ?? '',
            host: editing?.host ?? '',
            port: String(editing?.port ?? 22),
            username: editing?.username ?? 'root',
            authType: editing?.authType ?? 'ssh_key',
            sshKeyId: editing?.sshKeyId ?? '',
            password: '',
            description: editing?.description ?? '',
            shared: editing?.shared ?? false,
        },
        validators: { onSubmit: schema },
        onSubmit: async ({ value }) => {
            await saveMutation.mutateAsync(schema.parse(value))
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{editing ? 'Edit Server' : 'Add Remote Server'}</DialogTitle>
                    <DialogDescription>
                        {editing
                            ? 'Update SSH connection settings for this server.'
                            : 'Connect a remote server over SSH using a saved SSH key or password.'}
                    </DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4 pt-1"
                >
                    <div className="grid gap-3 sm:grid-cols-2">
                        <form.AppField name="name">
                            {(field) => <field.FormInput label="Server Name" placeholder="e.g. hetzner-nbg1" />}
                        </form.AppField>
                        <form.AppField name="host">
                            {(field) => <field.FormInput label="IP Address / Hostname" placeholder="159.69.22.104" />}
                        </form.AppField>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                        <form.AppField name="username">{(field) => <field.FormInput label="SSH User" placeholder="root" />}</form.AppField>
                        <form.AppField name="port">
                            {(field) => <field.FormInput label="SSH Port" type="number" placeholder="22" />}
                        </form.AppField>
                        <form.AppField name="authType">
                            {(field) => (
                                <field.FormSelect label="Authentication" options={SERVER_AUTH_TYPE_OPTIONS} placeholder="Select method" />
                            )}
                        </form.AppField>
                    </div>

                    <form.Subscribe selector={(state) => state.values.authType}>
                        {(authType) =>
                            authType === 'ssh_key' ? (
                                <div className="flex flex-col gap-1.5">
                                    <form.AppField name="sshKeyId">
                                        {(field) => (
                                            <field.FormSelect
                                                label="SSH Key"
                                                options={sshKeys.map((k) => ({ label: k.name, value: k.id }))}
                                                placeholder={sshKeys.length > 0 ? 'Select an SSH key' : 'No SSH keys available'}
                                                disabled={sshKeys.length === 0}
                                            />
                                        )}
                                    </form.AppField>
                                    {sshKeys.length === 0 ? (
                                        <p className="text-muted-foreground text-xs">
                                            No SSH keys found.{' '}
                                            <Link
                                                to="/settings"
                                                search={{ tab: 'ssh' }}
                                                onClick={() => onOpenChange(false)}
                                                className="text-primary underline underline-offset-4"
                                            >
                                                Add or generate one in Settings
                                            </Link>
                                            .
                                        </p>
                                    ) : null}
                                </div>
                            ) : (
                                <form.AppField name="password">
                                    {(field) => (
                                        <field.FormInput
                                            label="SSH Password"
                                            type="password"
                                            placeholder={
                                                editing?.hasPassword ? 'Leave blank to keep stored password' : 'Enter SSH password'
                                            }
                                        />
                                    )}
                                </form.AppField>
                            )
                        }
                    </form.Subscribe>

                    <form.AppField name="description">
                        {(field) => <field.FormTextarea label="Description (optional)" placeholder="Short note about this server" />}
                    </form.AppField>

                    <form.AppField name="shared">{(field) => <field.FormCheckbox label="Share with organization members" />}</form.AppField>

                    <DialogFooter className="sm:justify-between">
                        <Button type="button" variant="outline" disabled={testMutation.isPending} onClick={() => testMutation.mutate()}>
                            <ShieldCheck data-icon="inline-start" />
                            {testMutation.isPending ? 'Testing...' : 'Test Connection'}
                        </Button>
                        <div className="flex items-center gap-2">
                            <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                                Cancel
                            </Button>
                            <form.AppForm>
                                <form.FormSubmit label={editing ? 'Save Changes' : 'Add Server'} />
                            </form.AppForm>
                        </div>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

function ServerCard({
    server,
    nodes,
    onEdit,
    onDelete,
    onTest,
    testingId,
}: {
    server: Server
    nodes: readonly ShipletNode[]
    onEdit: (server: Server) => void
    onDelete: (server: Server) => void
    onTest: (server: Server) => void
    testingId: string | null
}) {
    const [metrics, setMetrics] = useState<ServerMetrics | null>(null)
    const [connectionState, setConnectionState] = useState<'connecting' | 'online' | 'offline'>('connecting')
    const [reconnectCount, setReconnectCount] = useState(0)

    const node = useMemo(() => findMatchingNode(nodes, metrics), [nodes, metrics])

    useEffect(() => {
        let active = true
        setConnectionState('connecting')

        const streamUrl = serversApi.metricsStreamUrl(server.id, { interval: 2000 })
        const eventSource = new EventSource(streamUrl, { withCredentials: true })

        const handleMetrics = (event: MessageEvent<string>) => {
            if (!active) return
            try {
                const parsed = JSON.parse(event.data)
                setMetrics(parsed)
                setConnectionState('online')
            } catch {
                // ignore malformed frame
            }
        }

        const handleError = () => {
            if (!active) return
            eventSource.close()
            setConnectionState('offline')
        }

        eventSource.addEventListener('metrics', handleMetrics)
        eventSource.addEventListener('error', handleError)
        eventSource.onerror = handleError

        return () => {
            active = false
            eventSource.removeEventListener('metrics', handleMetrics)
            eventSource.removeEventListener('error', handleError)
            eventSource.close()
        }
    }, [server.id, server.updatedAt, reconnectCount])

    const cpuPercent = metrics?.cpu.usagePercent ?? 0
    const memPercent = metrics?.memory.usagePercent ?? 0
    const storagePercent = metrics?.storage.usagePercent ?? 0

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{server.name}</span>
                    {node ? (
                        <Badge variant="outline" className={nodeRoleBadgeClass(node.role)}>
                            {node.role}
                        </Badge>
                    ) : null}
                </CardTitle>
                <CardDescription>
                    {server.username}@{server.host}:{server.port}
                </CardDescription>
                <CardAction>
                    <ServerStatusBadge status={connectionState} />
                </CardAction>
            </CardHeader>

            <CardContent className="flex-1 gap-4">
                {server.description ? <p className="text-muted-foreground line-clamp-1 text-xs">{server.description}</p> : null}

                <div className="flex flex-col gap-2">
                    <div className="flex flex-col gap-1">
                        <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">CPU Load</span>
                            <span className="font-medium">{metrics ? `${cpuPercent.toFixed(1)}%` : '—'}</span>
                        </div>
                        <Progress value={cpuPercent} />
                    </div>

                    <div className="flex flex-col gap-1">
                        <div className="flex justify-between gap-2 text-xs">
                            <span className="text-muted-foreground">RAM Usage</span>
                            <span className="font-medium">
                                {metrics
                                    ? `${formatBytes(metrics.memory.usedBytes)} / ${formatBytes(metrics.memory.totalBytes)} (${memPercent.toFixed(1)}%)`
                                    : '—'}
                            </span>
                        </div>
                        <Progress value={memPercent} />
                    </div>

                    <div className="flex flex-col gap-1">
                        <div className="flex justify-between gap-2 text-xs">
                            <span className="text-muted-foreground">Storage</span>
                            <span className="font-medium">
                                {metrics
                                    ? `${formatBytes(metrics.storage.usedBytes)} / ${formatBytes(metrics.storage.totalBytes)} (${storagePercent.toFixed(1)}%)`
                                    : '—'}
                            </span>
                        </div>
                        <Progress value={storagePercent} />
                    </div>
                </div>

                <div className="bg-muted/50 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs tabular-nums">
                    <span className="text-muted-foreground">Network I/O</span>
                    {metrics ? (
                        <span>
                            ↓ {formatBytes(metrics.network.rxBytesPerSec)}/s, ↑ {formatBytes(metrics.network.txBytesPerSec)}/s
                        </span>
                    ) : connectionState === 'offline' ? (
                        <button
                            type="button"
                            onClick={() => setReconnectCount((c) => c + 1)}
                            className="text-primary font-medium hover:underline"
                        >
                            Reconnect stream
                        </button>
                    ) : (
                        <span className="text-muted-foreground">Waiting for metrics...</span>
                    )}
                </div>
            </CardContent>

            <CardFooter className="justify-between gap-2 border-t">
                <Button variant="ghost" size="xs" onClick={() => onTest(server)} disabled={testingId === server.id}>
                    <ShieldCheck data-icon="inline-start" />
                    {testingId === server.id ? 'Testing...' : 'Test SSH'}
                </Button>
                <div className="flex items-center gap-1">
                    {server.canManage ? (
                        <>
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                title="Edit server"
                                aria-label={`Edit ${server.name}`}
                                className="text-muted-foreground hover:text-foreground"
                                onClick={() => onEdit(server)}
                            >
                                <Edit2 />
                            </Button>
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                title="Delete server"
                                aria-label={`Delete ${server.name}`}
                                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                onClick={() => onDelete(server)}
                            >
                                <Trash />
                            </Button>
                        </>
                    ) : null}
                </div>
            </CardFooter>
        </Card>
    )
}

function ServersPage() {
    const queryClient = useQueryClient()
    const [search, setSearch] = useState('')
    const [page, setPage] = useState(1)
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editing, setEditing] = useState<Server | null>(null)
    const [deleting, setDeleting] = useState<Server | null>(null)
    const [diagnostics, setDiagnostics] = useState<ServerDiagnostics | null>(null)
    const [testingId, setTestingId] = useState<string | null>(null)

    const {
        data: serversData,
        isLoading,
        isPlaceholderData,
    } = useQuery({
        queryKey: ['servers', search, page],
        queryFn: () => serversApi.list({ search: search.trim() || undefined, page }),
        placeholderData: keepPreviousData,
    })
    const servers = serversData?.data.data ?? []
    const total = serversData?.data.meta.total ?? 0
    const totalPages = serversData?.data.meta.totalPages ?? 1

    useEffect(() => {
        if (!isPlaceholderData && page > totalPages) {
            setPage(totalPages)
        }
    }, [isPlaceholderData, page, totalPages])

    function handleSearchChange(value: string) {
        setSearch(value)
        setPage(1)
    }

    const { data: sshKeysData } = useQuery({
        queryKey: ['ssh-keys'],
        queryFn: sshKeysApi.list,
    })
    const sshKeys = sshKeysData?.data.data ?? []

    const { data: nodesData } = useQuery({
        queryKey: ['shiplet-nodes'],
        queryFn: shipletApi.nodes,
    })
    const nodes = nodesData?.data.data ?? []

    const deleteMutation = useMutation({
        mutationFn: (id: string) => serversApi.remove(id),
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['servers'] })
            await queryClient.invalidateQueries({ queryKey: ['dashboard'] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'Server deleted', description: response.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to delete server', description: error.message })
        },
    })

    const testMutation = useMutation({
        mutationFn: async (srv: Server) => {
            setTestingId(srv.id)
            try {
                const res = await serversApi.testSaved(srv.id)
                return {
                    server: srv.name,
                    result: res.data.data,
                } satisfies ServerDiagnostics
            } catch (error) {
                return {
                    server: srv.name,
                    result: null,
                    error: (error as ErrorResponse).message || 'SSH connection failed',
                } satisfies ServerDiagnostics
            } finally {
                setTestingId(null)
            }
        },
        onSuccess: (diag) => {
            setDiagnostics(diag)
        },
    })

    function openCreate() {
        setEditing(null)
        setDialogOpen(true)
    }

    function openEdit(srv: Server) {
        setEditing(srv)
        setDialogOpen(true)
    }

    return (
        <>
            <PageHeader
                title="Servers"
                subtitle="Connect remote servers to monitor resources and manage workloads."
                actions={
                    <Button onClick={openCreate}>
                        <Plus data-icon="inline-start" />
                        Add Remote Server
                    </Button>
                }
            />

            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <SearchInput
                    className="max-w-md flex-1"
                    value={search}
                    onValueChange={handleSearchChange}
                    placeholder="Search servers..."
                />
                <p className="text-muted-foreground text-xs">
                    Showing <span className="text-foreground font-semibold">{servers.length}</span> of {total} servers
                </p>
            </div>

            {isLoading ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-72 w-full rounded-lg" />
                    ))}
                </div>
            ) : servers.length === 0 ? (
                <Card>
                    <CardContent>
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <ServerIcon />
                                </EmptyMedia>
                                <EmptyTitle>{search ? 'No matching servers' : 'No servers connected'}</EmptyTitle>
                                <EmptyDescription>
                                    {search
                                        ? 'Try clearing your search filter or add a new remote server.'
                                        : 'Add your first server over SSH to monitor live CPU, RAM, storage, and network metrics.'}
                                </EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                <Button size="sm" onClick={openCreate}>
                                    <Plus data-icon="inline-start" />
                                    Add Remote Server
                                </Button>
                            </EmptyContent>
                        </Empty>
                    </CardContent>
                </Card>
            ) : (
                <>
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {servers.map((srv) => (
                            <ServerCard
                                key={srv.id}
                                server={srv}
                                nodes={nodes}
                                onEdit={openEdit}
                                onDelete={setDeleting}
                                onTest={(s) => testMutation.mutate(s)}
                                testingId={testingId}
                            />
                        ))}
                    </div>
                    <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
                </>
            )}

            <ServerFormDialog
                key={editing?.id ?? (dialogOpen ? 'new' : 'closed')}
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                editing={editing}
                sshKeys={sshKeys}
            />

            <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently remove{' '}
                            <code className="font-mono">
                                {deleting?.username}@{deleting?.host}:{deleting?.port}
                            </code>{' '}
                            from Shiplet. The remote server itself will not be affected.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={deleteMutation.isPending}
                            onClick={() => deleting && deleteMutation.mutate(deleting.id)}
                        >
                            {deleteMutation.isPending ? 'Deleting...' : 'Delete Server'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <Dialog open={Boolean(diagnostics)} onOpenChange={(open) => !open && setDiagnostics(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>SSH Verification: {diagnostics?.server}</DialogTitle>
                        <DialogDescription>Direct SSH connectivity and authentication check.</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-col gap-2">
                        {diagnostics?.result ? (
                            <>
                                <div className="bg-muted/50 flex items-center justify-between rounded-xl border px-3 py-2 text-xs">
                                    <span className="font-medium">SSH Connection</span>
                                    <span className="text-success inline-flex items-center gap-1 font-semibold">
                                        <CheckCircle size={14} /> Connected ({diagnostics.result.latencyMs} ms)
                                    </span>
                                </div>
                                {diagnostics.result.hostname ? (
                                    <div className="bg-muted/50 flex items-center justify-between rounded-xl border px-3 py-2 text-xs">
                                        <span className="font-medium">Hostname</span>
                                        <code className="text-muted-foreground">{diagnostics.result.hostname}</code>
                                    </div>
                                ) : null}
                                {diagnostics.result.os ? (
                                    <div className="bg-muted/50 flex items-center justify-between rounded-xl border px-3 py-2 text-xs">
                                        <span className="font-medium">Operating System</span>
                                        <code className="text-muted-foreground">{diagnostics.result.os}</code>
                                    </div>
                                ) : null}
                            </>
                        ) : (
                            <div className="bg-muted/50 flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-xs">
                                <span className="text-destructive inline-flex shrink-0 items-center gap-1 font-semibold">
                                    <CloseCircle size={14} /> Failed
                                </span>
                                <span className="text-muted-foreground text-right">{diagnostics?.error}</span>
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    )
}
