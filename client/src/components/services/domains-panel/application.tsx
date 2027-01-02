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
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toast } from '@/components/ui/toast'
import type { ApplicationDomain, ErrorResponse } from '@/lib/api'
import { applicationsApi } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { DIRECTORY_PATH_PATTERN, DOMAIN_PATTERN } from '@/lib/patterns'
import { useSelector } from '@tanstack/react-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe, Lock, LockOpen } from 'lucide-react'
import { useState } from 'react'
import { ArrowUpRight, Copy, Edit2, Plus, Trash } from 'reicon-react'
import { z } from 'zod'

const domainSchema = z.object({
    host: z
        .string()
        .trim()
        .toLowerCase()
        .min(1, 'Domain is required')
        .max(253, 'Max 253 characters')
        .regex(DOMAIN_PATTERN, 'Invalid domain, e.g. app.example.com'),
    path: z
        .string()
        .trim()
        .min(1, 'Path is required')
        .max(255, 'Max 255 characters')
        .regex(DIRECTORY_PATH_PATTERN, "Invalid path. Must start with '/'"),
    port: z
        .string()
        .trim()
        .min(1, 'Port is required')
        .transform((v) => Number(v))
        .pipe(z.number().int('Must be a whole number').min(1, 'Min port is 1').max(65535, 'Max port is 65535')),
    https: z.boolean(),
    stripPath: z.boolean(),
})

function buildDomainUrl(domain: Pick<ApplicationDomain, 'host' | 'path' | 'https'>): string {
    const scheme = domain.https ? 'https' : 'http'
    const suffix = domain.path === '/' ? '' : domain.path
    return `${scheme}://${domain.host}${suffix}`
}

function DomainFormDialog({
    serviceId,
    open,
    onOpenChange,
    editing,
}: {
    serviceId: string
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: ApplicationDomain | null
}) {
    const queryClient = useQueryClient()
    const isEditing = editing !== null

    const saveMutation = useMutation({
        mutationFn: (payload: z.infer<typeof domainSchema>) => {
            if (isEditing) {
                return applicationsApi.updateDomain(serviceId, editing.id, payload)
            } else {
                return applicationsApi.createDomain(serviceId, payload)
            }
        },
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['service-domains', serviceId] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: isEditing ? 'Domain updated' : 'Domain added',
                description: response.data.data.host,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: isEditing ? 'Failed to update domain' : 'Failed to add domain',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            host: editing?.host ?? '',
            path: editing?.path ?? '/',
            port: editing?.port ? String(editing.port) : '',
            https: editing?.https ?? true,
            stripPath: editing?.stripPath ?? false,
        },
        validators: { onSubmit: domainSchema },
        onSubmit: async ({ value }) => {
            const parsed = domainSchema.parse(value)
            await saveMutation.mutateAsync({
                ...parsed,
                stripPath: parsed.path === '/' ? false : parsed.stripPath,
            })
        },
    })

    const pathValue = useSelector(form.store, (state) => state.values.path)
    const showStripPath = pathValue.trim() !== '' && pathValue.trim() !== '/'

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{isEditing ? 'Edit Domain' : 'Add Domain'}</DialogTitle>
                    <DialogDescription>
                        {isEditing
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
                        <form.AppField name="port">
                            {(field) => <field.FormInput type="number" min={1} max={65535} label="Container Port" placeholder="3000" />}
                        </form.AppField>

                        <form.AppField name="path">{(field) => <field.FormInput label="Path" placeholder="/" />}</form.AppField>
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
                            <form.FormSubmit label={isEditing ? 'Save Changes' : 'Add Domain'} />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function DomainsPanel({ serviceId, canManage }: { serviceId: string; canManage: boolean }) {
    const queryClient = useQueryClient()

    const {
        data: domainsData,
        isLoading,
        isError,
        refetch,
    } = useQuery({
        queryKey: ['service-domains', serviceId],
        queryFn: () => applicationsApi.domains(serviceId),
    })
    const domains = domainsData?.data.data ?? []

    const [dialogOpen, setDialogOpen] = useState(false)
    const [editing, setEditing] = useState<ApplicationDomain | null>(null)
    const [deleting, setDeleting] = useState<ApplicationDomain | null>(null)

    const deleteMutation = useMutation({
        mutationFn: (domainId: string) => applicationsApi.deleteDomain(serviceId, domainId),
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['service-domains', serviceId] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'Domain removed', description: response.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to remove domain', description: error.message })
        },
    })

    function openCreate() {
        setEditing(null)
        setDialogOpen(true)
    }

    function openEdit(domain: ApplicationDomain) {
        setEditing(domain)
        setDialogOpen(true)
    }

    function handleDelete() {
        if (!deleting) return
        deleteMutation.mutate(deleting.id)
    }

    async function copyUrl(domain: ApplicationDomain) {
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
                    {isLoading ? (
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-10 w-full rounded-lg" />
                            <Skeleton className="h-10 w-full rounded-lg" />
                        </div>
                    ) : isError ? (
                        <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                            <p className="text-muted-foreground text-sm">Unable to load domains for this application.</p>
                            <Button variant="outline" size="xs" onClick={() => void refetch()}>
                                Retry
                            </Button>
                        </div>
                    ) : domains.length === 0 ? (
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
                                    <TableHead>Created</TableHead>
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
                        Point your domain&apos;s DNS records to your server IP so Traefik can route traffic and Let&apos;s Encrypt can
                        verify ownership.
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
                key={dialogOpen ? (editing?.id ?? 'new') : 'closed'}
                serviceId={serviceId}
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                editing={editing}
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
                        <AlertDialogAction variant="destructive" disabled={deleteMutation.isPending} onClick={handleDelete}>
                            {deleteMutation.isPending ? 'Removing...' : 'Remove Domain'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
