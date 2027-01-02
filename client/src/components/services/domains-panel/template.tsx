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
import type { ErrorResponse, KubernetesService, ServicePort, TemplateDomain } from '@/lib/api'
import { servicesApi, templatesApi } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { DIRECTORY_PATH_PATTERN, DOMAIN_PATTERN } from '@/lib/patterns'
import { cn } from '@/lib/utils'
import { useSelector } from '@tanstack/react-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe, Lock, LockOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ArrowUpRight, Copy, Edit2, Plus, Trash } from 'reicon-react'
import { z } from 'zod'

const MISSING_BADGE_CLASS = 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20'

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
    service: z.string().trim().min(1, 'Select a service'),
    port: z
        .string()
        .trim()
        .min(1, 'Select a port')
        .transform((v) => Number(v))
        .pipe(z.number().int('Must be a whole number').min(1, 'Min port is 1').max(65535, 'Max port is 65535')),
    https: z.boolean(),
    stripPath: z.boolean(),
})

function buildDomainUrl(domain: Pick<TemplateDomain, 'host' | 'path' | 'https'>): string {
    const scheme = domain.https ? 'https' : 'http'
    const suffix = domain.path === '/' ? '' : domain.path
    return `${scheme}://${domain.host}${suffix}`
}

function getTcpPorts(service: KubernetesService): ServicePort[] {
    const seen = new Set<number>()
    return service.ports.filter((p) => {
        if (p.protocol.toUpperCase() !== 'TCP' || seen.has(p.port)) return false
        seen.add(p.port)
        return true
    })
}

function getRoutableServices(services: KubernetesService[]): KubernetesService[] {
    return services.filter((s) => s.type !== 'ExternalName' && getTcpPorts(s).length > 0)
}

function resolveDefaultTarget(editing: TemplateDomain | null, routableServices: KubernetesService[]) {
    if (editing) {
        return {
            service: editing.service,
            port: String(editing.port),
        }
    }

    const nonHeadless = routableServices.filter((s) => s.clusterIp !== 'None')
    const defaultService = nonHeadless.length === 1 ? nonHeadless[0] : routableServices.length === 1 ? routableServices[0] : undefined
    if (!defaultService) {
        return { service: '', port: '' }
    }

    const tcpPorts = getTcpPorts(defaultService)
    return {
        service: defaultService.name,
        port: tcpPorts.length === 1 ? String(tcpPorts[0].port) : '',
    }
}

function DomainFormDialog({
    serviceId,
    open,
    onOpenChange,
    editing,
    routableServices,
    resourcesLoading,
}: {
    serviceId: string
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: TemplateDomain | null
    routableServices: KubernetesService[]
    resourcesLoading: boolean
}) {
    const queryClient = useQueryClient()
    const isEditing = editing !== null

    const saveMutation = useMutation({
        mutationFn: (payload: z.infer<typeof domainSchema>) => {
            if (isEditing) {
                return templatesApi.updateDomain(serviceId, editing.id, payload)
            } else {
                return templatesApi.createDomain(serviceId, payload)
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

    const initialTarget = resolveDefaultTarget(editing, routableServices)

    const form = useAppForm({
        defaultValues: {
            host: editing?.host ?? '',
            path: editing?.path ?? '/',
            service: initialTarget.service,
            port: initialTarget.port,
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

    const serviceValue = useSelector(form.store, (state) => state.values.service)
    const pathValue = useSelector(form.store, (state) => state.values.path)
    const showStripPath = pathValue.trim() !== '' && pathValue.trim() !== '/'

    useEffect(() => {
        if (!open || isEditing || serviceValue) return
        const resolved = resolveDefaultTarget(null, routableServices)
        if (resolved.service) {
            form.setFieldValue('service', resolved.service)
            if (resolved.port) {
                form.setFieldValue('port', resolved.port)
            }
        }
    }, [open, isEditing, serviceValue, routableServices])

    const serviceOptions = routableServices.map((s) => ({
        label: s.clusterIp === 'None' ? `${s.name} (Headless)` : s.name,
        value: s.name,
    }))
    if (editing && !serviceOptions.some((option) => option.value === editing.service)) {
        serviceOptions.push({
            label: `${editing.service} (missing)`,
            value: editing.service,
        })
    }

    const selectedService = routableServices.find((s) => s.name === serviceValue)
    const portOptions = (selectedService ? getTcpPorts(selectedService) : []).map((port) => ({
        label: port.name ? `${port.port} (${port.name})` : String(port.port),
        value: String(port.port),
    }))
    if (editing && editing.service === serviceValue && !portOptions.some((option) => option.value === String(editing.port))) {
        portOptions.push({
            label: `${editing.port} (missing)`,
            value: String(editing.port),
        })
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{isEditing ? 'Edit Domain' : 'Add Domain'}</DialogTitle>
                    <DialogDescription>
                        {isEditing
                            ? 'Update routing, service, and TLS settings for this domain.'
                            : 'Map a custom domain or subdomain to a service in this template.'}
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
                    {!resourcesLoading && routableServices.length === 0 ? (
                        <div className="bg-muted text-muted-foreground rounded-xl px-4 py-3 text-xs">
                            No attachable services found for this template yet. Wait for the chart to deploy or create a service manually.
                        </div>
                    ) : null}

                    <form.AppField name="host">
                        {(field) => <field.FormInput label="Host" placeholder="app.example.com" autoComplete="off" />}
                    </form.AppField>

                    <form.AppField
                        name="service"
                        listeners={{
                            onChange: ({ value }) => {
                                const matched = routableServices.find((s) => s.name === value)
                                const tcpPorts = matched ? getTcpPorts(matched) : []
                                form.setFieldValue('port', tcpPorts.length === 1 ? String(tcpPorts[0].port) : '')
                            },
                        }}
                    >
                        {(field) => (
                            <field.FormSelect
                                label="Service"
                                options={serviceOptions}
                                placeholder={
                                    resourcesLoading
                                        ? 'Loading services...'
                                        : serviceOptions.length === 0
                                          ? 'No services available'
                                          : 'Select service'
                                }
                                disabled={resourcesLoading || serviceOptions.length === 0}
                            />
                        )}
                    </form.AppField>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <form.AppField name="port">
                            {(field) => (
                                <field.FormSelect
                                    label="Port"
                                    options={portOptions}
                                    placeholder={
                                        !serviceValue ? 'Choose service first' : portOptions.length === 0 ? 'No TCP ports' : 'Select port'
                                    }
                                    disabled={!serviceValue || portOptions.length === 0}
                                />
                            )}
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
                                            Remove <code className="font-mono">{pathValue}</code> before forwarding to the service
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
        queryFn: () => templatesApi.domains(serviceId),
    })
    const domains = domainsData?.data.data ?? []

    const { data: resourceData, isLoading: resourcesLoading } = useQuery({
        queryKey: ['service-resource', serviceId],
        queryFn: () => servicesApi.resource(serviceId),
        refetchInterval: 5000,
    })
    const routableServices = getRoutableServices(resourceData?.data.data.services ?? [])
    const hasLoadedResources = Boolean(resourceData)

    const [dialogOpen, setDialogOpen] = useState(false)
    const [editing, setEditing] = useState<TemplateDomain | null>(null)
    const [deleting, setDeleting] = useState<TemplateDomain | null>(null)

    const deleteMutation = useMutation({
        mutationFn: (domainId: string) => templatesApi.deleteDomain(serviceId, domainId),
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

    function openEdit(domain: TemplateDomain) {
        setEditing(domain)
        setDialogOpen(true)
    }

    function handleDelete() {
        if (!deleting) return
        deleteMutation.mutate(deleting.id)
    }

    async function copyUrl(domain: TemplateDomain) {
        const url = buildDomainUrl(domain)
        await navigator.clipboard.writeText(url)
        toast.add({ type: 'success', title: 'URL copied', description: url })
    }

    return (
        <div className="flex flex-col gap-4">
            <Card>
                <CardHeader>
                    <CardTitle>Domains</CardTitle>
                    <CardDescription>Route HTTP and HTTPS traffic to this template with automatic TLS certificates.</CardDescription>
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
                            <p className="text-muted-foreground text-sm">Unable to load domains for this template.</p>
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
                                    Attach a custom domain or subdomain to a service to expose this chart to the internet.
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
                                    <TableHead>Service</TableHead>
                                    <TableHead>Port</TableHead>
                                    <TableHead>TLS</TableHead>
                                    <TableHead>Created</TableHead>
                                    {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {domains.map((domain) => {
                                    const url = buildDomainUrl(domain)
                                    const matchedService = routableServices.find((s) => s.name === domain.service)
                                    const serviceMissing = hasLoadedResources && !matchedService
                                    const portMissing =
                                        hasLoadedResources &&
                                        Boolean(matchedService) &&
                                        !getTcpPorts(matchedService!).some((p) => p.port === domain.port)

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
                                                <div className="flex items-center gap-2">
                                                    <code className="font-mono">{domain.service}</code>
                                                    {serviceMissing ? (
                                                        <Badge variant="outline" className={MISSING_BADGE_CLASS}>
                                                            Missing
                                                        </Badge>
                                                    ) : null}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant="outline" className={cn('font-mono', portMissing && MISSING_BADGE_CLASS)}>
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
                routableServices={routableServices}
                resourcesLoading={resourcesLoading}
            />

            <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove {deleting?.host}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Traffic to <code className="font-mono">{deleting ? buildDomainUrl(deleting) : ''}</code> will no longer route to
                            this template.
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
