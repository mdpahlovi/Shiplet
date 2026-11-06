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
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/toast'
import type { Database } from '@/lib/api'
import { api } from '@/lib/api'
import { formatBytes, formatRelativeTime } from '@/lib/format'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ArchiveAdd, Copy, Database as DatabaseIcon, Eye, EyeOff2, Setting2, ShieldCheck, TerminalSquare, Trash } from 'reicon-react'
import { LogViewer } from './log-viewer'

function buildConnectionUri(db: Database, host: string, port: number, maskPassword: boolean): string {
    const pwd = maskPassword ? '••••••••••••' : db.databasePassword
    switch (db.engine) {
        case 'postgres':
            return `postgresql://${db.databaseUser}:${pwd}@${host}:${port}/${db.databaseName}`
        case 'mysql':
        case 'mariadb':
            return `mysql://${db.databaseUser}:${pwd}@${host}:${port}/${db.databaseName}`
        case 'mongo':
            return `mongodb://${db.databaseUser}:${pwd}@${host}:${port}/${db.databaseName}?authSource=admin`
        case 'redis':
            return `redis://:${pwd}@${host}:${port}/${db.databaseName}`
    }
}

export function DatabaseView({
    service,
    serverIp = '49.12.88.201',
    onDeleted,
}: {
    service: Database
    serverIp?: string
    onDeleted: () => void
}) {
    const queryClient = useQueryClient()
    const [tab, setTab] = useState('connection')
    const [showPassword, setShowPassword] = useState(false)
    const [deleteOpen, setDeleteOpen] = useState(false)

    // External access
    const [exposeExternal, setExposeExternal] = useState(Boolean(service.externalPort))
    const [externalPort, setExternalPort] = useState(
        String(service.externalPort ?? service.internalPort + 20000),
    )

    // Backup schedule
    const [backupEnabled, setBackupEnabled] = useState(service.backupSchedule.enabled)
    const [cron, setCron] = useState(service.backupSchedule.cron)
    const [retention, setRetention] = useState(String(service.backupSchedule.retention))
    const [destinationId, setDestinationId] = useState<string>(service.backupSchedule.destinationId ?? 'dst_r2')

    // Resources
    const [cpuLimit, setCpuLimit] = useState(service.resources.cpuLimit ? String(service.resources.cpuLimit) : '')
    const [memoryLimit, setMemoryLimit] = useState(service.resources.memoryLimit ? String(service.resources.memoryLimit) : '')

    const { data: backups = [] } = useQuery({
        queryKey: ['service-backups', service.id],
        queryFn: () => api.services.backups(service.id),
        refetchInterval: 2000,
    })

    const { data: destinations = [] } = useQuery({
        queryKey: ['destinations'],
        queryFn: () => api.settings.destinations.list(),
    })

    const { data: runtimeLogs = [] } = useQuery({
        queryKey: ['service-logs', service.id],
        queryFn: () => api.services.logs(service.id, 120),
        enabled: tab === 'logs',
        refetchInterval: tab === 'logs' && service.status === 'running' ? 2000 : false,
    })

    const updateMutation = useMutation({
        mutationFn: (patch: Record<string, unknown>) => api.services.update(service.id, patch),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['service', service.id] })
            toast.add({ type: 'success', title: 'Database settings saved' })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Failed to save database settings' })
        },
    })

    const createBackupMutation = useMutation({
        mutationFn: () => api.services.createBackup(service.id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['service-backups', service.id] })
            toast.add({
                type: 'success',
                title: 'Backup started',
                description: 'Creating compressed snapshot and uploading to storage.',
            })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Backup failed' })
        },
    })

    const removeBackupMutation = useMutation({
        mutationFn: (id: string) => api.services.removeBackup(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['service-backups', service.id] })
            toast.add({ type: 'info', title: 'Backup snapshot deleted' })
        },
    })

    const deleteMutation = useMutation({
        mutationFn: () => api.services.remove(service.id),
        onSuccess: () => {
            toast.add({ type: 'info', title: 'Database deleted' })
            onDeleted()
        },
    })

    async function copyValue(label: string, val: string) {
        await navigator.clipboard.writeText(val)
        toast.add({ type: 'success', title: `${label} copied` })
    }

    const internalUriMasked = buildConnectionUri(service, service.appName, service.internalPort, !showPassword)
    const internalUriReal = buildConnectionUri(service, service.appName, service.internalPort, false)

    const extPortNum = Number(externalPort) || service.internalPort
    const externalUriMasked = buildConnectionUri(service, serverIp, extPortNum, !showPassword)
    const externalUriReal = buildConnectionUri(service, serverIp, extPortNum, false)

    return (
        <>
            <Tabs value={tab} onValueChange={setTab} className="gap-4">
                <TabsList className="bg-card h-11 flex-wrap justify-start gap-1 rounded-xl p-1">
                    <TabsTrigger value="connection" className="rounded-lg px-3.5">
                        <DatabaseIcon />
                        Credentials & Network
                    </TabsTrigger>
                    <TabsTrigger value="backups" className="rounded-lg px-3.5">
                        <ShieldCheck />
                        Backups ({backups.length})
                    </TabsTrigger>
                    <TabsTrigger value="logs" className="rounded-lg px-3.5">
                        <TerminalSquare />
                        Logs
                    </TabsTrigger>
                    <TabsTrigger value="advanced" className="rounded-lg px-3.5">
                        <Setting2 />
                        Advanced
                    </TabsTrigger>
                </TabsList>

                {/* Connection tab */}
                <TabsContent value="connection">
                    <div className="grid gap-4 lg:grid-cols-2">
                        <Card>
                            <CardHeader>
                                <div className="flex items-center gap-2">
                                    <CardTitle className="text-base font-semibold">Connection Credentials</CardTitle>
                                    <Badge variant="secondary" className="uppercase">
                                        {service.engine}:{service.version}
                                    </Badge>
                                </div>
                                <CardDescription>
                                    Use the internal URI for services running on the same Shiplet network.
                                </CardDescription>
                                <CardAction>
                                    <Button variant="ghost" size="xs" onClick={() => setShowPassword((s) => !s)}>
                                        {showPassword ? <EyeOff2 data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
                                        {showPassword ? 'Hide' : 'Show'}
                                    </Button>
                                </CardAction>
                            </CardHeader>
                            <CardContent className="gap-3">
                                <div className="flex flex-col gap-1.5">
                                    <span className="text-muted-foreground text-xs font-medium">Internal Connection String</span>
                                    <div className="bg-muted flex items-center justify-between gap-2 rounded-xl px-3 py-2">
                                        <code className="truncate font-mono text-xs">{internalUriMasked}</code>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-xs"
                                            onClick={() => copyValue('Internal URI', internalUriReal)}
                                        >
                                            <Copy />
                                        </Button>
                                    </div>
                                </div>

                                {service.externalPort ? (
                                    <div className="flex flex-col gap-1.5">
                                        <span className="text-muted-foreground text-xs font-medium">Public External Connection String</span>
                                        <div className="bg-muted flex items-center justify-between gap-2 rounded-xl px-3 py-2">
                                            <code className="truncate font-mono text-xs">{externalUriMasked}</code>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon-xs"
                                                onClick={() => copyValue('External URI', externalUriReal)}
                                            >
                                                <Copy />
                                            </Button>
                                        </div>
                                    </div>
                                ) : null}

                                <div className="grid grid-cols-2 gap-2.5 pt-2">
                                    {[
                                        { label: 'Internal Host', value: service.appName },
                                        { label: 'Internal Port', value: String(service.internalPort) },
                                        { label: 'Database Name', value: service.databaseName },
                                        { label: 'Username', value: service.databaseUser },
                                    ].map((item) => (
                                        <div key={item.label} className="border-border rounded-xl border p-2.5">
                                            <p className="text-muted-foreground text-[11px]">{item.label}</p>
                                            <div className="flex items-center justify-between gap-1">
                                                <code className="text-foreground truncate font-mono text-xs font-semibold">
                                                    {item.value}
                                                </code>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    onClick={() => copyValue(item.label, item.value)}
                                                >
                                                    <Copy />
                                                </Button>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div className="border-border flex items-center justify-between rounded-xl border p-2.5">
                                    <div>
                                        <p className="text-muted-foreground text-[11px]">Password</p>
                                        <code className="text-foreground font-mono text-xs font-semibold">
                                            {showPassword ? service.databasePassword : '••••••••••••••••••••••••'}
                                        </code>
                                    </div>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-xs"
                                        onClick={() => copyValue('Password', service.databasePassword)}
                                    >
                                        <Copy />
                                    </Button>
                                </div>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader>
                                <CardTitle className="text-base font-semibold">External Port Exposure</CardTitle>
                                <CardDescription>
                                    Optionally publish the database port on {serverIp} so you can connect from TablePlus, DataGrip or
                                    external workers.
                                </CardDescription>
                            </CardHeader>
                            <CardContent>
                                <FieldGroup>
                                    <div className="bg-muted/50 flex items-center justify-between rounded-xl p-3.5">
                                        <div>
                                            <p className="text-foreground text-xs font-semibold">Expose Publicly on Host</p>
                                            <p className="text-muted-foreground text-xs">
                                                Binds <code className="font-mono">0.0.0.0:{externalPort}</code> →{' '}
                                                <code className="font-mono">{service.internalPort}/tcp</code>
                                            </p>
                                        </div>
                                        <Switch checked={exposeExternal} onCheckedChange={setExposeExternal} />
                                    </div>

                                    {exposeExternal ? (
                                        <Field>
                                            <FieldLabel htmlFor="db-ext-port">External Host Port</FieldLabel>
                                            <Input
                                                id="db-ext-port"
                                                type="number"
                                                value={externalPort}
                                                onChange={(e) => setExternalPort(e.target.value)}
                                                className="font-mono text-xs"
                                            />
                                            <FieldDescription>
                                                Choose an unprivileged port between 1024 and 65535.
                                            </FieldDescription>
                                        </Field>
                                    ) : null}
                                </FieldGroup>
                            </CardContent>
                            <CardFooter className="border-border justify-end border-t">
                                <Button
                                    onClick={() =>
                                        updateMutation.mutate({
                                            externalPort: exposeExternal ? Number(externalPort) || service.internalPort : null,
                                        })
                                    }
                                    disabled={updateMutation.isPending}
                                >
                                    {updateMutation.isPending ? 'Saving...' : 'Save Network Settings'}
                                </Button>
                            </CardFooter>
                        </Card>
                    </div>
                </TabsContent>

                {/* Backups tab */}
                <TabsContent value="backups">
                    <div className="flex flex-col gap-4">
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-base font-semibold">Automated Backup Schedule</CardTitle>
                                <CardDescription>
                                    Stream compressed database dumps to an S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2, MinIO).
                                </CardDescription>
                            </CardHeader>
                            <CardContent>
                                <FieldGroup>
                                    <div className="bg-muted/50 flex items-center justify-between rounded-xl p-3">
                                        <div>
                                            <p className="text-foreground text-xs font-semibold">Enable Scheduled Backups</p>
                                            <p className="text-muted-foreground text-xs">Runs automatically via cron and prunes old snapshots</p>
                                        </div>
                                        <Switch checked={backupEnabled} onCheckedChange={setBackupEnabled} />
                                    </div>

                                    <div className="grid gap-3 sm:grid-cols-3">
                                        <Field>
                                            <FieldLabel htmlFor="bkp-cron">Cron Expression</FieldLabel>
                                            <Input
                                                id="bkp-cron"
                                                value={cron}
                                                onChange={(e) => setCron(e.target.value)}
                                                placeholder="0 3 * * *"
                                                className="font-mono text-xs"
                                            />
                                        </Field>
                                        <Field>
                                            <FieldLabel htmlFor="bkp-ret">Keep Last N Backups</FieldLabel>
                                            <Input
                                                id="bkp-ret"
                                                type="number"
                                                min={1}
                                                value={retention}
                                                onChange={(e) => setRetention(e.target.value)}
                                            />
                                        </Field>
                                        <Field>
                                            <FieldLabel>Storage Destination</FieldLabel>
                                            <Select value={destinationId} onValueChange={(v) => v && setDestinationId(v)}>
                                                <SelectTrigger>
                                                    <SelectValue placeholder="Choose bucket" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectGroup>
                                                        {destinations.map((d) => (
                                                            <SelectItem key={d.id} value={d.id}>
                                                                {d.name} ({d.bucket})
                                                            </SelectItem>
                                                        ))}
                                                    </SelectGroup>
                                                </SelectContent>
                                            </Select>
                                        </Field>
                                    </div>
                                </FieldGroup>
                            </CardContent>
                            <CardFooter className="border-border justify-end border-t">
                                <Button
                                    onClick={() =>
                                        updateMutation.mutate({
                                            backupSchedule: {
                                                enabled: backupEnabled,
                                                cron: cron.trim() || '0 3 * * *',
                                                retention: Number(retention) || 7,
                                                destinationId: destinationId || null,
                                            },
                                        })
                                    }
                                    disabled={updateMutation.isPending}
                                >
                                    Save Schedule
                                </Button>
                            </CardFooter>
                        </Card>

                        <Card>
                            <CardHeader>
                                <div>
                                    <CardTitle className="text-base font-semibold">Backup Snapshots</CardTitle>
                                    <CardDescription>Manual and scheduled database dumps</CardDescription>
                                </div>
                                <CardAction>
                                    <Button
                                        size="xs"
                                        onClick={() => createBackupMutation.mutate()}
                                        disabled={createBackupMutation.isPending || service.status !== 'running'}
                                    >
                                        <ArchiveAdd data-icon="inline-start" />
                                        Backup Now
                                    </Button>
                                </CardAction>
                            </CardHeader>
                            <CardContent>
                                {backups.length === 0 ? (
                                    <Empty>
                                        <EmptyHeader>
                                            <EmptyMedia variant="icon">
                                                <ShieldCheck />
                                            </EmptyMedia>
                                            <EmptyTitle>No backups created yet</EmptyTitle>
                                            <EmptyDescription>Trigger a manual snapshot or enable scheduled backups above.</EmptyDescription>
                                        </EmptyHeader>
                                        <EmptyContent>
                                            <Button
                                                size="sm"
                                                onClick={() => createBackupMutation.mutate()}
                                                disabled={service.status !== 'running'}
                                            >
                                                <ArchiveAdd data-icon="inline-start" />
                                                Create First Backup
                                            </Button>
                                        </EmptyContent>
                                    </Empty>
                                ) : (
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Snapshot File</TableHead>
                                                <TableHead>Status</TableHead>
                                                <TableHead>Size</TableHead>
                                                <TableHead>Trigger</TableHead>
                                                <TableHead>Created</TableHead>
                                                <TableHead className="text-right">Actions</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {backups.map((b) => (
                                                <TableRow key={b.id}>
                                                    <TableCell className="font-mono text-xs">{b.filename}</TableCell>
                                                    <TableCell>
                                                        <Badge
                                                            variant={
                                                                b.status === 'success'
                                                                    ? 'secondary'
                                                                    : b.status === 'running'
                                                                      ? 'default'
                                                                      : 'destructive'
                                                            }
                                                        >
                                                            {b.status === 'running' ? 'Backing up...' : b.status}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell className="font-mono text-xs">
                                                        {b.sizeBytes ? formatBytes(b.sizeBytes) : '—'}
                                                    </TableCell>
                                                    <TableCell>
                                                        <Badge variant="outline" className="capitalize">
                                                            {b.trigger}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell className="text-muted-foreground text-xs">
                                                        {formatRelativeTime(b.createdAt)}
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-xs"
                                                            onClick={() => removeBackupMutation.mutate(b.id)}
                                                        >
                                                            <Trash />
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                )}
                            </CardContent>
                        </Card>
                    </div>
                </TabsContent>

                {/* Logs tab */}
                <TabsContent value="logs">
                    <LogViewer
                        title={`Database Logs — ${service.appName}`}
                        lines={runtimeLogs}
                        isStreaming={service.status === 'running'}
                    />
                </TabsContent>

                {/* Advanced tab */}
                <TabsContent value="advanced">
                    <div className="flex flex-col gap-4">
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-base font-semibold">Resource Limits</CardTitle>
                                <CardDescription>Constrain CPU cores and memory allocated to this database container.</CardDescription>
                            </CardHeader>
                            <CardContent>
                                <FieldGroup>
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <Field>
                                            <FieldLabel htmlFor="db-cpu">CPU Limit (cores)</FieldLabel>
                                            <Input
                                                id="db-cpu"
                                                type="number"
                                                step="0.5"
                                                value={cpuLimit}
                                                onChange={(e) => setCpuLimit(e.target.value)}
                                                placeholder="Unlimited"
                                            />
                                        </Field>
                                        <Field>
                                            <FieldLabel htmlFor="db-mem">Memory Limit (MB)</FieldLabel>
                                            <Input
                                                id="db-mem"
                                                type="number"
                                                value={memoryLimit}
                                                onChange={(e) => setMemoryLimit(e.target.value)}
                                                placeholder="Unlimited"
                                            />
                                        </Field>
                                    </div>
                                </FieldGroup>
                            </CardContent>
                            <CardFooter className="border-border justify-end border-t">
                                <Button
                                    onClick={() =>
                                        updateMutation.mutate({
                                            resources: {
                                                cpuLimit: cpuLimit ? Number(cpuLimit) : null,
                                                memoryLimit: memoryLimit ? Number(memoryLimit) : null,
                                                replicas: 1,
                                            },
                                        })
                                    }
                                    disabled={updateMutation.isPending}
                                >
                                    Save Limits
                                </Button>
                            </CardFooter>
                        </Card>

                        <Card className="border-destructive/30">
                            <CardHeader>
                                <div>
                                    <CardTitle className="text-destructive text-base font-semibold">Danger Zone</CardTitle>
                                    <CardDescription>
                                        Deleting this database permanently destroys its persistent volume and data.
                                    </CardDescription>
                                </div>
                                <CardAction>
                                    <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
                                        <Trash data-icon="inline-start" />
                                        Delete Database
                                    </Button>
                                </CardAction>
                            </CardHeader>
                        </Card>
                    </div>
                </TabsContent>
            </Tabs>

            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {service.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            All tables, keys and persistent volumes for <code className="font-mono">{service.appName}</code> will be
                            permanently erased.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => deleteMutation.mutate()}>
                            Delete Database
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
