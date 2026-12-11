import { useAppForm } from '@/components/form/form-context'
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
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/toast'
import type { DatabaseBackupSnapshot, DatabaseConfig, ErrorResponse, S3Backup, Service } from '@/lib/api'
import { s3BackupsApi, servicesApi } from '@/lib/api'
import { formatBytes, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Server } from 'lucide-react'
import { useState } from 'react'
import { ArchiveAdd, Copy, Eye, EyeOff2, ShieldCheck, Trash } from 'reicon-react'
import { z } from 'zod'
import { ServiceLogs } from './logs/service-logs'
import { podStatusBadgeClass } from './logs/utils'

const backupScheduleSchema = z
    .object({
        backupEnabled: z.boolean(),
        backupCron: z.string().trim().min(1, 'Cron expression is required'),
        backupRetention: z
            .string()
            .transform((v) => Number(v))
            .pipe(z.number().int('Must be a whole number').min(1, 'Min 1 backup').max(365, 'Max 365 backups')),
        s3BackupId: z.string().nullable(),
    })
    .superRefine((values, ctx) => {
        if (values.backupEnabled && !values.s3BackupId) {
            ctx.addIssue({
                code: 'custom',
                path: ['s3BackupId'],
                message: 'Select a storage destination',
            })
        }
    })

function buildConnectionUri(config: DatabaseConfig, host: string, maskPassword: boolean): string {
    const password = maskPassword ? '••••••••••••' : config.password
    switch (config.engine) {
        case 'postgresql':
            return `postgresql://${config.username ?? ''}:${password}@${host}:${config.port}/${config.database ?? ''}`
        case 'mysql':
            return `mysql://${config.username ?? ''}:${password}@${host}:${config.port}/${config.database ?? ''}`
        case 'mongodb': {
            const query = config.replicaSet ? `?replicaSet=${config.replicaSet}` : ''
            return `mongodb://${config.username ?? ''}:${password}@${host}:${config.port}/${config.database ?? ''}${query}`
        }
        case 'redis':
            return `redis://:${password}@${host}:${config.port}`
    }
}

function BackupScheduleCard({ service, database, destinations }: { service: Service; database: DatabaseConfig; destinations: S3Backup[] }) {
    const queryClient = useQueryClient()

    const destinationOptions = destinations.map((dest) => ({
        label: `${dest.name} (${dest.bucket})`,
        value: dest.id,
    }))

    const saveMutation = useMutation({
        mutationFn: async (values: z.infer<typeof backupScheduleSchema>) => {
            return await servicesApi.updateBackup(service.id, values)
        },
        onSuccess: async (res) => {
            await queryClient.invalidateQueries({ queryKey: ['service-database', service.id] })
            await queryClient.invalidateQueries({ queryKey: ['service-backups', service.id] })
            toast.add({ type: 'success', title: 'Backup schedule saved', description: res.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to save backup schedule', description: error.message })
        },
    })

    const form = useAppForm({
        defaultValues: {
            backupEnabled: database.backupEnabled,
            backupCron: database.backupCron,
            backupRetention: String(database.backupRetention),
            s3BackupId: database.s3BackupId,
        },
        validators: { onSubmit: backupScheduleSchema },
        onSubmit: async ({ value }) => {
            await saveMutation.mutateAsync(backupScheduleSchema.parse(value))
        },
    })

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void form.handleSubmit()
            }}
        >
            <Card>
                <CardHeader>
                    <CardTitle>Automated Backup Schedule</CardTitle>
                    <CardDescription>
                        Stream compressed database dumps to an S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2, MinIO).
                    </CardDescription>
                </CardHeader>
                <CardContent className="gap-4">
                    <form.AppField name="backupEnabled">
                        {(field) => (
                            <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                                <div>
                                    <p className="text-foreground text-xs font-semibold">Enable Scheduled Backups</p>
                                    <p className="text-muted-foreground text-xs">Runs automatically via cron and prunes old snapshots</p>
                                </div>
                                <Switch checked={field.state.value} onCheckedChange={field.handleChange} disabled={!service.canManage} />
                            </div>
                        )}
                    </form.AppField>

                    <div className="grid gap-4 sm:grid-cols-3">
                        <form.AppField name="backupCron">
                            {(field) => <field.FormInput label="Cron Expression" placeholder="0 3 * * *" disabled={!service.canManage} />}
                        </form.AppField>

                        <form.AppField name="backupRetention">
                            {(field) => (
                                <field.FormInput
                                    type="number"
                                    min={1}
                                    max={365}
                                    label="Keep Last N Backups"
                                    placeholder="7"
                                    disabled={!service.canManage}
                                />
                            )}
                        </form.AppField>

                        <form.AppField name="s3BackupId">
                            {(field) => (
                                <field.FormSelect
                                    label="Storage Destination"
                                    options={destinationOptions}
                                    placeholder={destinationOptions.length === 0 ? 'No S3 destination configured' : 'Choose bucket'}
                                    disabled={!service.canManage || destinationOptions.length === 0}
                                />
                            )}
                        </form.AppField>
                    </div>
                </CardContent>
                {service.canManage ? (
                    <CardFooter className="border-border justify-end border-t">
                        <form.AppForm>
                            <form.FormSubmit label="Save Schedule" />
                        </form.AppForm>
                    </CardFooter>
                ) : null}
            </Card>
        </form>
    )
}

export function DatabaseView({
    service,
    onDeleted,
    tab,
    onTabChange,
}: {
    service: Service
    onDeleted: () => void
    tab: string
    onTabChange: (tab: string) => void
}) {
    const queryClient = useQueryClient()
    const [showPassword, setShowPassword] = useState(false)
    const [deleteOpen, setDeleteOpen] = useState(false)
    const [deleteBackupTarget, setDeleteBackupTarget] = useState<DatabaseBackupSnapshot | null>(null)

    const {
        data: databaseData,
        isLoading: databaseLoading,
        isError: databaseError,
        refetch: refetchDatabase,
    } = useQuery({
        queryKey: ['service-database', service.id],
        queryFn: () => servicesApi.getDatabase(service.id),
    })
    const database = databaseData?.data.data
    const isBackup = database !== undefined && database.engine !== 'redis'
    const activeTab = !isBackup && tab === 'backups' ? 'connection' : tab

    const { data: destinationsData } = useQuery({
        queryKey: ['s3-backups'],
        queryFn: s3BackupsApi.list,
        enabled: activeTab === 'backups' && isBackup,
    })
    const destinations = destinationsData?.data.data ?? []

    const {
        data: backupsData,
        isLoading: backupsLoading,
        isFetching: backupsFetching,
        isError: backupsError,
        refetch: refetchBackups,
    } = useQuery({
        queryKey: ['service-backups', service.id],
        queryFn: () => servicesApi.backups(service.id),
        enabled: activeTab === 'backups' && isBackup,
        refetchInterval: (query) => (query.state.data?.data.data.some((b) => b.status === 'running') ? 5000 : false),
    })
    const backups = backupsData?.data.data ?? []

    const {
        data: resourceData,
        isLoading: resourcesLoading,
        isFetching: resourcesFetching,
        isError: resourcesError,
        refetch: refetchResources,
    } = useQuery({
        queryKey: ['service-resource', service.id],
        queryFn: () => servicesApi.resource(service.id),
        refetchInterval: tab === 'instance' ? 5000 : false,
    })
    const pods = resourceData?.data.data.pods ?? []

    const triggerBackupMutation = useMutation({
        mutationFn: () => servicesApi.triggerBackup(service.id),
        onSuccess: async (res) => {
            await queryClient.invalidateQueries({ queryKey: ['service-backups', service.id] })
            toast.add({ type: 'success', title: 'Backup started', description: res.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to start backup', description: error.message })
        },
    })

    const deleteBackupMutation = useMutation({
        mutationFn: (backupId: string) => servicesApi.deleteBackup(service.id, backupId),
        onSuccess: async (res) => {
            await queryClient.invalidateQueries({ queryKey: ['service-backups', service.id] })
            setDeleteBackupTarget(null)
            toast.add({ type: 'info', title: 'Backup deleted', description: res.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to delete backup', description: error.message })
        },
    })

    const deleteMutation = useMutation({
        mutationFn: () => servicesApi.remove(service.id),
        onSuccess: async (res) => {
            await queryClient.invalidateQueries({ queryKey: ['services', service.projectId] })
            await queryClient.invalidateQueries({ queryKey: ['project', service.projectId] })
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            setDeleteOpen(false)
            toast.add({ type: 'info', title: 'Database deleted', description: res.data.message })
            onDeleted()
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to delete database', description: error.message })
        },
    })

    async function copyValue(label: string, val: string) {
        await navigator.clipboard.writeText(val)
        toast.add({ type: 'success', title: `${label} copied` })
    }

    const connectionStrings = database
        ? [
              { label: 'Internal Connection String', copyLabel: 'Internal URI', host: database.host },
              ...(database.readHost ? [{ label: 'Read-only Connection String', copyLabel: 'Read-only URI', host: database.readHost }] : []),
          ].map((item) => ({
              ...item,
              masked: buildConnectionUri(database, item.host, !showPassword),
              real: buildConnectionUri(database, item.host, false),
          }))
        : []

    const credentialItems = database
        ? [
              { label: 'Host', value: database.host },
              { label: 'Port', value: String(database.port) },
              ...(database.readHost
                  ? [
                        { label: 'Read Host', value: database.readHost },
                        { label: 'Read Port', value: String(database.port) },
                    ]
                  : []),
              ...(database.database ? [{ label: 'Database', value: database.database }] : []),
              ...(database.username ? [{ label: 'Username', value: database.username }] : []),
              { label: 'Password', value: database.password, sensitive: true },
              ...(database.rootPassword ? [{ label: 'Root Password', value: database.rootPassword, sensitive: true }] : []),
          ]
        : []

    const canTriggerBackup = Boolean(service.canManage && database?.s3BackupId && !triggerBackupMutation.isPending)

    return (
        <>
            <Tabs value={activeTab} onValueChange={onTabChange}>
                <TabsList>
                    <TabsTrigger value="connection">Connection</TabsTrigger>
                    <TabsTrigger value="instance">Instance</TabsTrigger>
                    <TabsTrigger value="logs">Logs</TabsTrigger>
                    {isBackup ? <TabsTrigger value="backups">Backups</TabsTrigger> : null}
                    <TabsTrigger value="advanced">Advanced</TabsTrigger>
                </TabsList>

                <TabsContent value="connection">
                    <Card>
                        <CardHeader>
                            <CardTitle>Connection Credentials</CardTitle>
                            <CardDescription>Use the internal URI for services running on the same Shiplet network.</CardDescription>
                            <CardAction>
                                <Button variant="ghost" size="xs" disabled={!database} onClick={() => setShowPassword((s) => !s)}>
                                    {showPassword ? <EyeOff2 data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
                                    {showPassword ? 'Hide' : 'Show'}
                                </Button>
                            </CardAction>
                        </CardHeader>
                        <CardContent className="gap-4">
                            {databaseLoading ? (
                                <>
                                    <Skeleton className="h-10 w-full rounded-full" />
                                    <div className="grid grid-cols-2 gap-2">
                                        <Skeleton className="h-14 w-full rounded-xl" />
                                        <Skeleton className="h-14 w-full rounded-xl" />
                                        <Skeleton className="h-14 w-full rounded-xl" />
                                        <Skeleton className="h-14 w-full rounded-xl" />
                                        <Skeleton className="col-span-full h-14 w-full rounded-xl" />
                                    </div>
                                </>
                            ) : databaseError || !database ? (
                                <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                                    <p className="text-muted-foreground text-sm">
                                        Unable to load connection credentials. The database may still be provisioning.
                                    </p>
                                    <Button variant="outline" size="xs" onClick={() => void refetchDatabase()}>
                                        Retry
                                    </Button>
                                </div>
                            ) : (
                                <>
                                    {connectionStrings.map((item) => (
                                        <Field key={item.label}>
                                            <FieldLabel>{item.label}</FieldLabel>
                                            <div className="bg-muted flex items-center justify-between gap-2 rounded-full px-4 py-2.5">
                                                <code className="truncate font-mono text-sm">{item.masked}</code>
                                                <button
                                                    type="button"
                                                    aria-label={`Copy ${item.copyLabel}`}
                                                    onClick={() => void copyValue(item.copyLabel, item.real)}
                                                >
                                                    <Copy size={14} />
                                                </button>
                                            </div>
                                        </Field>
                                    ))}

                                    <div className="grid grid-cols-2 gap-2">
                                        {credentialItems.map((item) => (
                                            <div
                                                key={item.label}
                                                className={cn('rounded-xl border px-3 py-2', item.sensitive && 'col-span-full')}
                                            >
                                                <p className="text-muted-foreground text-xs">{item.label}</p>
                                                <div className="flex items-center justify-between gap-1">
                                                    <code className="truncate font-mono text-sm">
                                                        {item.sensitive && !showPassword ? '••••••••••••••••••••••••' : item.value}
                                                    </code>
                                                    <button
                                                        type="button"
                                                        aria-label={`Copy ${item.label}`}
                                                        onClick={() => void copyValue(item.label, item.value)}
                                                    >
                                                        <Copy size={14} />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="instance">
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Pods</CardTitle>
                                <CardDescription>
                                    Active Kubernetes pods backing <code className="font-mono">{service.releaseName}</code>.
                                </CardDescription>
                            </div>
                            <CardAction>
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => void refetchResources()}
                                    disabled={resourcesFetching}
                                    title="Refresh pods"
                                >
                                    <RefreshCw data-icon="inline-start" className={cn('size-3.5', resourcesFetching && 'animate-spin')} />
                                    Refresh
                                </Button>
                            </CardAction>
                        </CardHeader>
                        <CardContent>
                            {resourcesLoading ? (
                                <div className="flex flex-col gap-2">
                                    <Skeleton className="h-10 w-full rounded-lg" />
                                    <Skeleton className="h-10 w-full rounded-lg" />
                                    <Skeleton className="h-10 w-full rounded-lg" />
                                </div>
                            ) : resourcesError ? (
                                <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                                    <p className="text-muted-foreground text-sm">Unable to load pods for this database instance.</p>
                                    <Button variant="outline" size="xs" onClick={() => void refetchResources()}>
                                        Retry
                                    </Button>
                                </div>
                            ) : pods.length === 0 ? (
                                <Empty>
                                    <EmptyHeader>
                                        <EmptyMedia variant="icon">
                                            <Server />
                                        </EmptyMedia>
                                        <EmptyTitle>No pods found</EmptyTitle>
                                        <EmptyDescription>
                                            No running or pending pods were found for this database instance.
                                        </EmptyDescription>
                                    </EmptyHeader>
                                </Empty>
                            ) : (
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Name</TableHead>
                                            <TableHead>Ready</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead>Restarts</TableHead>
                                            <TableHead>IP</TableHead>
                                            <TableHead>Node</TableHead>
                                            <TableHead>Created</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {pods.map((pod) => (
                                            <TableRow key={pod.name}>
                                                <TableCell>{pod.name}</TableCell>
                                                <TableCell>
                                                    {pod.ready.ready}/{pod.ready.total}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge variant="outline" className={podStatusBadgeClass(pod.status)}>
                                                        {pod.status}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell>
                                                    {pod.restarts} {pod.lastRestartAt ? `(${formatRelativeTime(pod.lastRestartAt)})` : ''}
                                                </TableCell>
                                                <TableCell>{pod.ip ?? '—'}</TableCell>
                                                <TableCell>{pod.node ?? '—'}</TableCell>
                                                <TableCell>{pod.createdAt ? formatRelativeTime(pod.createdAt) : '—'}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="logs">
                    <ServiceLogs service={service} />
                </TabsContent>

                {isBackup ? (
                    <TabsContent value="backups">
                        <div className="flex flex-col gap-4">
                            <BackupScheduleCard
                                key={`${database.backupEnabled}-${database.backupCron}-${database.backupRetention}-${database.s3BackupId ?? ''}`}
                                service={service}
                                database={database}
                                destinations={destinations}
                            />

                            <Card>
                                <CardHeader>
                                    <div>
                                        <CardTitle>Backup Snapshots</CardTitle>
                                        <CardDescription>Manual and scheduled database dumps</CardDescription>
                                    </div>
                                    <CardAction>
                                        <div className="flex items-center gap-2">
                                            <Button
                                                variant="ghost"
                                                size="xs"
                                                onClick={() => void refetchBackups()}
                                                disabled={backupsFetching || !database.s3BackupId}
                                                title="Refresh backups"
                                            >
                                                <RefreshCw
                                                    data-icon="inline-start"
                                                    className={cn('size-3.5', backupsFetching && 'animate-spin')}
                                                />
                                                Refresh
                                            </Button>
                                            {service.canManage ? (
                                                <Button
                                                    size="xs"
                                                    className="my-2"
                                                    disabled={!canTriggerBackup}
                                                    onClick={() => triggerBackupMutation.mutate()}
                                                >
                                                    <ArchiveAdd data-icon="inline-start" />
                                                    {triggerBackupMutation.isPending ? 'Starting...' : 'Backup Now'}
                                                </Button>
                                            ) : null}
                                        </div>
                                    </CardAction>
                                </CardHeader>
                                <CardContent>
                                    {backupsLoading ? (
                                        <div className="flex flex-col gap-2">
                                            <Skeleton className="h-10 w-full rounded-lg" />
                                            <Skeleton className="h-10 w-full rounded-lg" />
                                        </div>
                                    ) : backupsError ? (
                                        <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                                            <p className="text-muted-foreground text-sm">Unable to load backup snapshots from S3.</p>
                                            <Button variant="outline" size="xs" onClick={() => void refetchBackups()}>
                                                Retry
                                            </Button>
                                        </div>
                                    ) : backups.length === 0 ? (
                                        <Empty>
                                            <EmptyHeader>
                                                <EmptyMedia variant="icon">
                                                    <ShieldCheck />
                                                </EmptyMedia>
                                                <EmptyTitle>No backups created yet</EmptyTitle>
                                                <EmptyDescription>
                                                    {database.s3BackupId
                                                        ? 'Trigger a manual snapshot or enable scheduled backups above.'
                                                        : 'Select and save an S3 storage destination above to start creating backups.'}
                                                </EmptyDescription>
                                            </EmptyHeader>
                                            {service.canManage && database.s3BackupId ? (
                                                <EmptyContent>
                                                    <Button
                                                        size="sm"
                                                        disabled={triggerBackupMutation.isPending}
                                                        onClick={() => triggerBackupMutation.mutate()}
                                                    >
                                                        <ArchiveAdd data-icon="inline-start" />
                                                        {triggerBackupMutation.isPending ? 'Starting...' : 'Create First Backup'}
                                                    </Button>
                                                </EmptyContent>
                                            ) : null}
                                        </Empty>
                                    ) : (
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Snapshot File</TableHead>
                                                    <TableHead>Status</TableHead>
                                                    <TableHead>Size</TableHead>
                                                    <TableHead>Created</TableHead>
                                                    {service.canManage ? <TableHead className="text-right">Actions</TableHead> : null}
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
                                                        <TableCell>{b.sizeBytes ? formatBytes(b.sizeBytes) : '—'}</TableCell>
                                                        <TableCell>{formatRelativeTime(b.createdAt)}</TableCell>
                                                        {service.canManage ? (
                                                            <TableCell className="text-right">
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon-xs"
                                                                    disabled={b.status !== 'success'}
                                                                    aria-label={`Delete ${b.filename}`}
                                                                    onClick={() => setDeleteBackupTarget(b)}
                                                                >
                                                                    <Trash />
                                                                </Button>
                                                            </TableCell>
                                                        ) : null}
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    )}
                                </CardContent>
                            </Card>
                        </div>
                    </TabsContent>
                ) : null}

                <TabsContent value="advanced">
                    <div className="flex flex-col gap-4">
                        <Card>
                            <CardHeader>
                                <CardTitle>Resource Limits</CardTitle>
                                <CardDescription>Constrain CPU cores and memory allocated to this database container.</CardDescription>
                            </CardHeader>
                            <CardContent>
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <Field>
                                        <FieldLabel htmlFor="db-cpu">CPU Limit (cores)</FieldLabel>
                                        <Input id="db-cpu" type="number" step="0.5" placeholder="Unlimited" />
                                    </Field>
                                    <Field>
                                        <FieldLabel htmlFor="db-mem">Memory Limit (MB)</FieldLabel>
                                        <Input id="db-mem" type="number" placeholder="Unlimited" />
                                    </Field>
                                </div>
                            </CardContent>
                            <CardFooter className="border-border justify-end border-t">
                                <Button>Save Limits</Button>
                            </CardFooter>
                        </Card>

                        {service.canManage ? (
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-destructive">Danger Zone</CardTitle>
                                    <CardDescription>
                                        Deleting this database permanently destroys its persistent volume and data.
                                    </CardDescription>
                                    <CardAction>
                                        <Button variant="destructive" size="sm" className="my-1" onClick={() => setDeleteOpen(true)}>
                                            <Trash data-icon="inline-start" />
                                            Delete Database
                                        </Button>
                                    </CardAction>
                                </CardHeader>
                            </Card>
                        ) : null}
                    </div>
                </TabsContent>
            </Tabs>

            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {service.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            All tables, keys and persistent volumes for <code className="font-mono">{service.releaseName}</code> will be
                            permanently erased.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={deleteMutation.isPending}
                            onClick={() => deleteMutation.mutate()}
                        >
                            {deleteMutation.isPending ? 'Deleting...' : 'Delete Database'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={Boolean(deleteBackupTarget)} onOpenChange={(open) => !open && setDeleteBackupTarget(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete backup snapshot?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently delete <code className="font-mono">{deleteBackupTarget?.filename}</code> from your S3 bucket.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={deleteBackupMutation.isPending || !deleteBackupTarget}
                            onClick={() => deleteBackupTarget && deleteBackupMutation.mutate(deleteBackupTarget.id)}
                        >
                            {deleteBackupMutation.isPending ? 'Deleting...' : 'Delete Snapshot'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
