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
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, ShipletDomain } from '@/lib/api'
import { shipletApi } from '@/lib/api'
import { auth } from '@/lib/auth'
import { formatRelativeTime } from '@/lib/format'
import { DOMAIN_PATTERN } from '@/lib/patterns'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe, Lock, LockOpen } from 'lucide-react'
import { useState } from 'react'
import { ArrowUpRight, Copy, Trash } from 'reicon-react'
import { z } from 'zod'

const shipletDomainSchema = z.object({
    host: z
        .string()
        .trim()
        .toLowerCase()
        .min(1, 'Domain is required')
        .max(253, 'Max 253 characters')
        .regex(DOMAIN_PATTERN, 'Invalid domain, e.g. shiplet.example.com'),
    https: z.boolean(),
})

function buildDomainUrl(domain: Pick<ShipletDomain, 'host' | 'https'>): string {
    return `${domain.https ? 'https' : 'http'}://${domain.host}`
}

function ShipletDomainForm({
    domain,
    canManage,
    onRequestRemove,
}: {
    domain: ShipletDomain | null
    canManage: boolean
    onRequestRemove: () => void
}) {
    const queryClient = useQueryClient()

    const saveMutation = useMutation({
        mutationFn: (payload: z.infer<typeof shipletDomainSchema>) => shipletApi.updateDomain(payload),
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['shiplet-domain'] })
            toast.add({
                type: 'success',
                title: 'Shiplet domain saved',
                description: buildDomainUrl(response.data.data),
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to save domain',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            host: domain?.host ?? '',
            https: domain?.https ?? true,
        },
        validators: {
            onSubmit: shipletDomainSchema,
        },
        onSubmit: async ({ value }) => {
            await saveMutation.mutateAsync(shipletDomainSchema.parse(value))
        },
    })

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void form.handleSubmit()
            }}
            className="flex flex-col gap-4"
        >
            <form.AppField name="host">
                {(field) => <field.FormInput label="Domain" placeholder="shiplet.example.com" autoComplete="off" disabled={!canManage} />}
            </form.AppField>

            <form.AppField name="https">
                {(field) => (
                    <div className="bg-muted flex items-center justify-between gap-4 rounded-xl px-4 py-3">
                        <div>
                            <p className="text-foreground text-xs font-semibold">Enable HTTPS (TLS)</p>
                            <p className="text-muted-foreground text-xs">
                                Automatically provision and renew a Let&apos;s Encrypt certificate
                            </p>
                        </div>
                        <Switch checked={field.state.value} onCheckedChange={field.handleChange} disabled={!canManage} />
                    </div>
                )}
            </form.AppField>

            {canManage ? (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    {domain ? (
                        <Button
                            type="button"
                            variant="outline"
                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={onRequestRemove}
                        >
                            <Trash data-icon="inline-start" />
                            Remove Domain
                        </Button>
                    ) : (
                        <div />
                    )}
                    <form.AppForm>
                        <form.FormSubmit label={domain ? 'Save Changes' : 'Save Domain'} />
                    </form.AppForm>
                </div>
            ) : null}
        </form>
    )
}

export function DomainSettings() {
    const queryClient = useQueryClient()
    const [confirmRemove, setConfirmRemove] = useState(false)

    const { data: activeMemberRole, isPending: isRolePending } = auth.useActiveMemberRole()
    const canManage = activeMemberRole?.role.split(',').some((role) => role.trim() === 'owner' || role.trim() === 'admin') ?? false

    const {
        data,
        isLoading: isDomainLoading,
        isError,
        refetch,
    } = useQuery({
        queryKey: ['shiplet-domain'],
        queryFn: shipletApi.domain,
    })

    const isLoading = isDomainLoading || isRolePending
    const domain = data?.data.data ?? null

    const deleteMutation = useMutation({
        mutationFn: shipletApi.deleteDomain,
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['shiplet-domain'] })
            setConfirmRemove(false)
            toast.add({
                type: 'info',
                title: 'Shiplet domain removed',
                description: response.data.message,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to remove domain',
                description: error.message,
            })
        },
    })

    async function copyUrl(target: ShipletDomain) {
        const url = buildDomainUrl(target)
        await navigator.clipboard.writeText(url)
        toast.add({ type: 'success', title: 'URL copied', description: url })
    }

    const url = domain ? buildDomainUrl(domain) : null

    return (
        <div className="flex flex-col gap-4">
            <Card className="[--card-spacing:--spacing(6)]">
                <CardHeader>
                    <CardTitle>Shiplet Domain</CardTitle>
                    <CardDescription>
                        Configure a custom domain and automatic HTTPS certificate to access your Shiplet dashboard.
                    </CardDescription>
                    {domain ? (
                        <CardAction>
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
                        </CardAction>
                    ) : null}
                </CardHeader>

                <CardContent className="gap-4">
                    {isLoading ? (
                        <div className="flex flex-col gap-3">
                            <Skeleton className="h-10 w-full rounded-lg" />
                            <Skeleton className="h-14 w-full rounded-xl" />
                        </div>
                    ) : isError ? (
                        <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                            <p className="text-muted-foreground text-sm">Unable to load Shiplet&apos;s domain configuration.</p>
                            <Button variant="outline" size="xs" onClick={() => void refetch()}>
                                Retry
                            </Button>
                        </div>
                    ) : (
                        <>
                            {domain && url ? (
                                <div className="bg-muted/50 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4">
                                    <div className="flex min-w-0 items-center gap-4">
                                        <div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
                                            <Globe className="size-4" />
                                        </div>
                                        <div className="flex min-w-0 flex-col gap-1">
                                            <a
                                                href={url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="hover:text-primary inline-flex items-center gap-1 truncate font-mono text-sm font-semibold transition-colors"
                                            >
                                                <span className="truncate">{url}</span>
                                                <ArrowUpRight size={14} className="text-muted-foreground shrink-0" />
                                            </a>
                                            <p className="text-muted-foreground text-xs">
                                                Configured {formatRelativeTime(domain.createdAt)}
                                            </p>
                                        </div>
                                    </div>
                                    <Button variant="outline" size="xs" onClick={() => void copyUrl(domain)}>
                                        <Copy data-icon="inline-start" />
                                        Copy URL
                                    </Button>
                                </div>
                            ) : null}

                            <ShipletDomainForm
                                key={`${domain?.host ?? ''}:${domain?.https ?? true}`}
                                domain={domain}
                                canManage={canManage}
                                onRequestRemove={() => setConfirmRemove(true)}
                            />
                        </>
                    )}
                </CardContent>
            </Card>

            <Card className="[--card-spacing:--spacing(6)]">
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

            <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove {domain?.host}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Traffic to <code className="font-mono">{url ?? ''}</code> will no longer route to Shiplet. Make sure you have
                            another way to access the dashboard (such as <code className="font-mono">kubectl port-forward</code>).
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={deleteMutation.isPending}
                            onClick={() => deleteMutation.mutate()}
                        >
                            {deleteMutation.isPending ? 'Removing...' : 'Remove Domain'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
