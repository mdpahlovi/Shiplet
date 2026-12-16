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
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toast } from '@/components/ui/toast'
import { servicesApi } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useSelector } from '@tanstack/react-form'
import { useQuery } from '@tanstack/react-query'
import { Globe, Lock, LockOpen } from 'lucide-react'
import { useState } from 'react'
import { ArrowUpRight, Copy, Edit2, Plus, Trash } from 'reicon-react'
import { z } from 'zod'

type DomainStatus = 'active' | 'pending' | 'error'

type ServiceDomain = {
    id: string
    host: string
    path: string
    port: number
    https: boolean
    stripPath: boolean
    status: DomainStatus
    createdAt: string
}

const HOST_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i

const domainSchema = z.object({
    host: z
        .string()
        .trim()
        .toLowerCase()
        .min(1, 'Domain is required')
        .refine((v) => !/^https?:\/\//i.test(v), 'Enter the hostname without http:// or https://')
        .refine((v) => HOST_PATTERN.test(v), 'Enter a valid domain, e.g. app.example.com'),
    path: z
        .string()
        .trim()
        .min(1, 'Path is required')
        .refine((v) => v.startsWith('/'), 'Path must start with /'),
    port: z
        .string()
        .trim()
        .min(1, 'Port is required')
        .transform((v) => Number(v))
        .pipe(z.number().int('Must be a whole number').min(1, 'Min port is 1').max(65535, 'Max port is 65535')),
    https: z.boolean(),
    stripPath: z.boolean(),
})

const DOMAIN_STATUS_CONFIG: Record<
    DomainStatus,
    { label: string; dotClass: string; badgeVariant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
    active: { label: 'Active', dotClass: 'bg-success', badgeVariant: 'secondary' },
    pending: { label: 'Pending', dotClass: 'bg-primary animate-pulse', badgeVariant: 'default' },
    error: { label: 'Error', dotClass: 'bg-destructive', badgeVariant: 'destructive' },
}

function DomainStatusBadge({ status }: { status: DomainStatus }) {
    const cfg = DOMAIN_STATUS_CONFIG[status]
    return (
        <Badge variant={cfg.badgeVariant} className="gap-1.5">
            <span className={cn('size-1.5 rounded-full', cfg.dotClass)} />
            {cfg.label}
        </Badge>
    )
}

function buildDomainUrl(domain: Pick<ServiceDomain, 'host' | 'path' | 'https'>): string {
    const scheme = domain.https ? 'https' : 'http'
    const suffix = domain.path === '/' ? '' : domain.path
    return `${scheme}://${domain.host}${suffix}`
}

function DomainFormDialog({
    open,
    onOpenChange,
    domain,
    defaultPort,
    onSave,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    domain: ServiceDomain | null
    defaultPort: number
    onSave: (values: z.output<typeof domainSchema>) => void
}) {
    const isEdit = Boolean(domain)

    const form = useAppForm({
        defaultValues: {
            host: domain?.host ?? '',
            path: domain?.path ?? '/',
            port: String(domain?.port ?? defaultPort),
            https: domain?.https ?? true,
            stripPath: domain?.stripPath ?? false,
        },
        validators: { onSubmit: domainSchema },
        onSubmit: async ({ value }) => {
            const parsed = domainSchema.parse(value)
            onSave({
                ...parsed,
                stripPath: parsed.path === '/' ? false : parsed.stripPath,
            })
            onOpenChange(false)
        },
    })

    const pathValue = useSelector(form.store, (state) => state.values.path)
    const showStripPath = pathValue.trim() !== '' && pathValue.trim() !== '/'

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{isEdit ? 'Edit Domain' : 'Add Domain'}</DialogTitle>
                    <DialogDescription>
                        {isEdit
                            ? 'Update routing and TLS settings for this domain.'
                            : 'Map a custom domain or subdomain to this application.'}
                    </DialogDescription>
                </DialogHeader>

                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <form.AppField name="host">
                        {(field) => <field.FormInput label="Host" placeholder="app.example.com" autoComplete="off" />}
                    </form.AppField>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <form.AppField name="path">{(field) => <field.FormInput label="Path" placeholder="/" />}</form.AppField>

                        <form.AppField name="port">
                            {(field) => <field.FormInput type="number" min={1} max={65535} label="Container Port" placeholder="3000" />}
                        </form.AppField>
                    </div>

                    <form.AppField name="https">
                        {(field) => (
                            <div className="bg-muted flex items-center justify-between gap-4 rounded-xl px-4 py-3">
                                <div>
                                    <p className="text-foreground text-xs font-semibold">Enable HTTPS (TLS)</p>
                                    <p className="text-muted-foreground text-xs">
                                        Automatically provision and renew a Let&apos;s Encrypt certificate
                                    </p>
                                </div>
                                <Switch checked={field.state.value} onCheckedChange={field.handleChange} />
                            </div>
                        )}
                    </form.AppField>

                    {showStripPath ? (
                        <form.AppField name="stripPath">
                            {(field) => (
                                <div className="bg-muted flex items-center justify-between gap-4 rounded-xl px-4 py-3">
                                    <div>
                                        <p className="text-foreground text-xs font-semibold">Strip Path Prefix</p>
                                        <p className="text-muted-foreground text-xs">
                                            Remove <code className="font-mono">{pathValue}</code> before forwarding to the container
                                        </p>
                                    </div>
                                    <Switch checked={field.state.value} onCheckedChange={field.handleChange} />
                                </div>
                            )}
                        </form.AppField>
                    ) : null}

                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label={isEdit ? 'Save Changes' : 'Add Domain'} />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function DomainsPanel({ serviceId, canManage }: { serviceId: string; canManage: boolean }) {
    const { data: appData } = useQuery({
        queryKey: ['service-application', serviceId],
        queryFn: () => servicesApi.getApplication(serviceId),
    })
    const defaultPort = appData?.data.data.port ?? 3000

    const [domains, setDomains] = useState<ServiceDomain[]>([])
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editing, setEditing] = useState<ServiceDomain | null>(null)
    const [deleting, setDeleting] = useState<ServiceDomain | null>(null)

    function openCreate() {
        setEditing(null)
        setDialogOpen(true)
    }

    function openEdit(domain: ServiceDomain) {
        setEditing(domain)
        setDialogOpen(true)
    }

    function handleSave(values: z.output<typeof domainSchema>) {
        if (editing) {
            setDomains((prev) => prev.map((d) => (d.id === editing.id ? { ...d, ...values } : d)))
            toast.add({ type: 'success', title: 'Domain updated', description: values.host })
            return
        }

        const duplicate = domains.some((d) => d.host === values.host && d.path === values.path)
        if (duplicate) {
            toast.add({ type: 'error', title: 'Domain already exists', description: `${values.host}${values.path} is already configured.` })
            return
        }

        setDomains((prev) => [
            {
                id: crypto.randomUUID(),
                ...values,
                status: 'pending',
                createdAt: new Date().toISOString(),
            },
            ...prev,
        ])
        toast.add({ type: 'success', title: 'Domain added', description: values.host })
    }

    function handleDelete() {
        if (!deleting) return
        setDomains((prev) => prev.filter((d) => d.id !== deleting.id))
        toast.add({ type: 'info', title: 'Domain removed', description: deleting.host })
        setDeleting(null)
    }

    async function copyUrl(domain: ServiceDomain) {
        const url = buildDomainUrl(domain)
        await navigator.clipboard.writeText(url)
        toast.add({ type: 'success', title: 'URL copied', description: url })
    }

    return (
        <div className="flex flex-col gap-4">
            <Card>
                <CardHeader>
                    <CardTitle>Domains</CardTitle>
                    <CardDescription>Route HTTP and HTTPS traffic to this application with automatic TLS certificates.</CardDescription>
                    {canManage ? (
                        <CardAction>
                            <Button size="xs" className="my-2" onClick={openCreate}>
                                <Plus data-icon="inline-start" />
                                Add Domain
                            </Button>
                        </CardAction>
                    ) : null}
                </CardHeader>

                <CardContent>
                    {domains.length === 0 ? (
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Globe />
                                </EmptyMedia>
                                <EmptyTitle>No domains configured</EmptyTitle>
                                <EmptyDescription>
                                    Attach a custom domain or subdomain to expose this application to the internet.
                                </EmptyDescription>
                            </EmptyHeader>
                            {canManage ? (
                                <EmptyContent>
                                    <Button size="sm" onClick={openCreate}>
                                        <Plus data-icon="inline-start" />
                                        Add Domain
                                    </Button>
                                </EmptyContent>
                            ) : null}
                        </Empty>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Domain</TableHead>
                                    <TableHead>Path</TableHead>
                                    <TableHead>Port</TableHead>
                                    <TableHead>TLS</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Added</TableHead>
                                    {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {domains.map((domain) => {
                                    const url = buildDomainUrl(domain)
                                    return (
                                        <TableRow key={domain.id}>
                                            <TableCell>
                                                <div className="flex items-center gap-1">
                                                    <a
                                                        href={url}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="hover:text-primary inline-flex items-center gap-1 font-mono font-medium transition-colors"
                                                    >
                                                        {domain.host}
                                                        <ArrowUpRight size={13} className="text-muted-foreground shrink-0" />
                                                    </a>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-xs"
                                                        title="Copy URL"
                                                        aria-label={`Copy ${url}`}
                                                        className="text-muted-foreground hover:text-foreground"
                                                        onClick={() => void copyUrl(domain)}
                                                    >
                                                        <Copy />
                                                    </Button>
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="flex items-center gap-3">
                                                    <code className="font-mono">{domain.path}</code>
                                                    {domain.stripPath ? <Badge variant="outline">Strip</Badge> : null}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant="outline" className="font-mono">
                                                    {domain.port}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>
                                                {domain.https ? (
                                                    <Badge variant="secondary">
                                                        <Lock className="size-3" />
                                                        HTTPS
                                                    </Badge>
                                                ) : (
                                                    <Badge variant="outline">
                                                        <LockOpen className="size-3" />
                                                        HTTP
                                                    </Badge>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <DomainStatusBadge status={domain.status} />
                                            </TableCell>
                                            <TableCell>{formatRelativeTime(domain.createdAt)}</TableCell>
                                            {canManage ? (
                                                <TableCell className="text-right">
                                                    <div className="flex items-center justify-end gap-1">
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-xs"
                                                            title="Edit domain"
                                                            aria-label={`Edit ${domain.host}`}
                                                            className="text-muted-foreground hover:text-foreground"
                                                            onClick={() => openEdit(domain)}
                                                        >
                                                            <Edit2 />
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-xs"
                                                            title="Remove domain"
                                                            aria-label={`Remove ${domain.host}`}
                                                            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                                            onClick={() => setDeleting(domain)}
                                                        >
                                                            <Trash />
                                                        </Button>
                                                    </div>
                                                </TableCell>
                                            ) : null}
                                        </TableRow>
                                    )
                                })}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>DNS Configuration</CardTitle>
                    <CardDescription>
                        Point your domain&apos;s DNS records to your server IP so Let&apos;s Encrypt can verify ownership.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="grid gap-2 sm:grid-cols-3">
                        <div className="rounded-xl border px-3 py-2">
                            <p className="text-muted-foreground text-xs">Record Type</p>
                            <code className="font-mono text-sm font-medium">A / AAAA</code>
                        </div>
                        <div className="rounded-xl border px-3 py-2">
                            <p className="text-muted-foreground text-xs">Name / Host</p>
                            <code className="font-mono text-sm font-medium">@ or subdomain</code>
                        </div>
                        <div className="rounded-xl border px-3 py-2">
                            <p className="text-muted-foreground text-xs">Target</p>
                            <code className="font-mono text-sm font-medium">Server IP</code>
                        </div>
                    </div>
                </CardContent>
            </Card>

            <DomainFormDialog
                key={dialogOpen ? (editing?.id ?? 'create') : 'closed'}
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                domain={editing}
                defaultPort={defaultPort}
                onSave={handleSave}
            />

            <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove {deleting?.host}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Traffic to <code className="font-mono">{deleting ? buildDomainUrl(deleting) : ''}</code> will no longer route to
                            this application.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={handleDelete}>
                            Remove Domain
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
