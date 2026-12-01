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
import { Select, SelectContent, SelectGroup, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/toast'
import type { Backup, DatabaseConnection, ErrorResponse, Service } from '@/lib/api'
import { servicesApi } from '@/lib/api'
import { formatBytes, formatRelativeTime } from '@/lib/format'
import { daysAgo, seeded } from '@/lib/mock/utils'
import { cn } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Server } from 'lucide-react'
import { useState } from 'react'
import { ArchiveAdd, Copy, Eye, EyeOff2, ShieldCheck, Trash } from 'reicon-react'
import { ServiceLogs } from './logs/service-logs'
import { podStatusBadgeClass } from './logs/utils'

function buildConnectionUri(conn: DatabaseConnection, host: string, maskPassword: boolean): string {
    const pwd = maskPassword ? '••••••••••••' : conn.password
    switch (conn.engine) {
        case 'postgresql':
            return `postgresql://${conn.username ?? ''}:${pwd}@${host}:${conn.port}/${conn.database ?? ''}`
        case 'mysql':
            return `mysql://${conn.username ?? ''}:${pwd}@${host}:${conn.port}/${conn.database ?? ''}`
        case 'mongodb': {
            const query = conn.replicaSet ? `?replicaSet=${conn.replicaSet}` : ''
            return `mongodb://${conn.username ?? ''}:${pwd}@${host}:${conn.port}/${conn.database ?? ''}${query}`
        }
        case 'redis':
            return `redis://:${pwd}@${host}:${conn.port}`
    }
}

export function DatabaseView({ service, onDeleted }: { service: Service; onDeleted: () => void }) {
    const queryClient = useQueryClient()
    const [tab, setTab] = useState('connection')
    const [showPassword, setShowPassword] = useState(false)
    const [deleteOpen, setDeleteOpen] = useState(false)

    const {
        data: connectionData,
        isLoading: connectionLoading,
        isError: connectionError,
        refetch: refetchConnection,
    } = useQuery({
        queryKey: ['service-connection', service.id],
        queryFn: () => servicesApi.connection(service.id),
    })
    const connection = connectionData?.data.data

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

    const connectionStrings = connection
        ? [
              { label: 'Internal Connection String', copyLabel: 'Internal URI', host: connection.host },
              ...(connection.readHost
                  ? [{ label: 'Read-only Connection String', copyLabel: 'Read-only URI', host: connection.readHost }]
                  : []),
          ].map((item) => ({
              ...item,
              masked: buildConnectionUri(connection, item.host, !showPassword),
              real: buildConnectionUri(connection, item.host, false),
          }))
        : []

    const credentialItems = connection
        ? [
              { label: 'Host', value: connection.host },
              { label: 'Port', value: String(connection.port) },
              ...(connection.readHost
                  ? [
                        { label: 'Read Host', value: connection.readHost },
                        { label: 'Read Port', value: String(connection.port) },
                    ]
                  : []),
              ...(connection.database ? [{ label: 'Database', value: connection.database }] : []),
              ...(connection.username ? [{ label: 'Username', value: connection.username }] : []),
              { label: 'Password', value: connection.password, sensitive: true },
              ...(connection.rootPassword ? [{ label: 'Root Password', value: connection.rootPassword, sensitive: true }] : []),
          ]
        : []

    return (
        <>
            <Tabs value={tab} onValueChange={setTab}>
                <TabsList>
                    <TabsTrigger value="connection">Connection</TabsTrigger>
                    <TabsTrigger value="instance">Instance</TabsTrigger>
                    <TabsTrigger value="backups">Backups</TabsTrigger>
                    <TabsTrigger value="logs">Logs</TabsTrigger>
                    <TabsTrigger value="advanced">Advanced</TabsTrigger>
                </TabsList>

                <TabsContent value="connection">
                    <Card>
                        <CardHeader>
                            <CardTitle>Connection Credentials</CardTitle>
                            <CardDescription>Use the internal URI for services running on the same Shiplet network.</CardDescription>
                            <CardAction>
                                <Button variant="ghost" size="xs" disabled={!connection} onClick={() => setShowPassword((s) => !s)}>
                                    {showPassword ? <EyeOff2 data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
                                    {showPassword ? 'Hide' : 'Show'}
                                </Button>
                            </CardAction>
                        </CardHeader>
                        <CardContent className="gap-4">
                            {connectionLoading ? (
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
                            ) : connectionError || !connection ? (
                                <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                                    <p className="text-muted-foreground text-sm">
                                        Unable to load connection credentials. The database may still be provisioning.
                                    </p>
                                    <Button variant="outline" size="xs" onClick={() => void refetchConnection()}>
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
                                                    <code className="text-foreground truncate font-mono text-sm font-medium">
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

                <TabsContent value="backups">
                    <div className="flex flex-col gap-4">
                        <Card>
                            <CardHeader>
                                <CardTitle>Automated Backup Schedule</CardTitle>
                                <CardDescription>
                                    Stream compressed database dumps to an S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2,
                                    MinIO).
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="gap-4">
                                <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                                    <div>
                                        <p className="text-foreground text-xs font-semibold">Enable Scheduled Backups</p>
                                        <p className="text-muted-foreground text-xs">
                                            Runs automatically via cron and prunes old snapshots
                                        </p>
                                    </div>
                                    <Switch />
                                </div>

                                <div className="grid gap-4 sm:grid-cols-3">
                                    <Field>
                                        <FieldLabel htmlFor="bkp-cron">Cron Expression</FieldLabel>
                                        <Input id="bkp-cron" placeholder="0 3 * * *" />
                                    </Field>
                                    <Field>
                                        <FieldLabel htmlFor="bkp-ret">Keep Last N Backups</FieldLabel>
                                        <Input id="bkp-ret" type="number" />
                                    </Field>
                                    <Field>
                                        <FieldLabel>Storage Destination</FieldLabel>
                                        <Select>
                                            <SelectTrigger>
                                                <SelectValue placeholder="Choose bucket" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup></SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </Field>
                                </div>
                            </CardContent>
                            <CardFooter className="border-border justify-end border-t">
                                <Button>Save Schedule</Button>
                            </CardFooter>
                        </Card>

                        <Card>
                            <CardHeader>
                                <div>
                                    <CardTitle>Backup Snapshots</CardTitle>
                                    <CardDescription>Manual and scheduled database dumps</CardDescription>
                                </div>
                                <CardAction>
                                    <Button size="xs" className="my-2">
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
                                            <EmptyDescription>
                                                Trigger a manual snapshot or enable scheduled backups above.
                                            </EmptyDescription>
                                        </EmptyHeader>
                                        <EmptyContent>
                                            <Button size="sm">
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
                                                    <TableCell>{b.filename}</TableCell>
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
                                                    <TableCell>
                                                        <Badge variant="outline" className="capitalize">
                                                            {b.trigger}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell>{formatRelativeTime(b.createdAt)}</TableCell>
                                                    <TableCell className="text-right">
                                                        <Button variant="ghost" size="icon-xs">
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

                <TabsContent value="logs">
                    <ServiceLogs service={service} />
                </TabsContent>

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
        </>
    )
}

const backups: Backup[] = Array.from({ length: 6 }, (_, i) => ({
    id: `bkp_${i}`,
    serviceId: 'svc_acme_db',
    status: i === 2 ? 'failed' : 'success',
    filename: `acme-db-${new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10)}.sql.gz`,
    sizeBytes: i === 2 ? 0 : 48_000_000 + Math.floor(seeded(`b${i}`) * 9_000_000),
    destinationId: 'dst_r2',
    trigger: i === 0 ? 'manual' : 'scheduled',
    createdAt: daysAgo(i),
}))
