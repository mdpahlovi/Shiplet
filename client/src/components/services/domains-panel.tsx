import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import type { Domain } from '@/lib/api'
import { api } from '@/lib/api'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ArrowUpRight, Globe, Lock, Magicpen, Plus, ShieldCheck, Trash } from 'reicon-react'

export function DomainsPanel({
    serviceId,
    appName,
    domains,
    serverIp = '49.12.88.201',
}: {
    serviceId: string
    appName: string
    domains: Domain[]
    serverIp?: string
}) {
    const queryClient = useQueryClient()
    const [open, setOpen] = useState(false)
    const [host, setHost] = useState('')
    const [path, setPath] = useState('/')
    const [port, setPort] = useState('3000')
    const [https, setHttps] = useState(true)
    const [certificate, setCertificate] = useState<Domain['certificate']>('letsencrypt')

    const addMutation = useMutation({
        mutationFn: (payload: Partial<Domain>) => api.services.addDomain(serviceId, payload),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['service', serviceId] })
            setOpen(false)
            setHost('')
            toast.add({
                type: 'success',
                title: 'Domain added',
                description: 'Traefik routing and SSL certificate updated.',
            })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Failed to add domain' })
        },
    })

    const removeMutation = useMutation({
        mutationFn: (domainId: string) => api.services.removeDomain(serviceId, domainId),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['service', serviceId] })
            toast.add({ type: 'info', title: 'Domain removed' })
        },
    })

    function generateSslipDomain() {
        const dashedIp = serverIp.replace(/\./g, '-')
        const generated = `${appName}.${dashedIp}.sslip.io`
        addMutation.mutate({
            host: generated,
            path: '/',
            port: 3000,
            https: true,
            certificate: 'letsencrypt',
        })
    }

    return (
        <Card>
            <CardHeader>
                <div>
                    <CardTitle className="text-base font-semibold">Domains & Routing</CardTitle>
                    <CardDescription>
                        Expose your container via Traefik reverse proxy with automatic Let&apos;s Encrypt TLS certificates.
                    </CardDescription>
                </div>
                <CardAction>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" size="xs" onClick={generateSslipDomain} disabled={addMutation.isPending}>
                            <Magicpen data-icon="inline-start" />
                            Generate sslip.io
                        </Button>
                        <Button size="xs" onClick={() => setOpen(true)}>
                            <Plus data-icon="inline-start" />
                            Add Domain
                        </Button>
                    </div>
                </CardAction>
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
                                Attach a custom domain or generate a free wildcard `.sslip.io` domain for instant HTTPS access.
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            <div className="flex gap-2">
                                <Button size="sm" variant="outline" onClick={generateSslipDomain}>
                                    <Magicpen data-icon="inline-start" />
                                    Generate sslip.io
                                </Button>
                                <Button size="sm" onClick={() => setOpen(true)}>
                                    <Plus data-icon="inline-start" />
                                    Add Custom Domain
                                </Button>
                            </div>
                        </EmptyContent>
                    </Empty>
                ) : (
                    <div className="flex flex-col gap-2.5">
                        {domains.map((dom) => {
                            const url = `${dom.https ? 'https' : 'http'}://${dom.host}${dom.path === '/' ? '' : dom.path}`
                            return (
                                <div
                                    key={dom.id}
                                    className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                                >
                                    <div className="flex min-w-0 items-center gap-3">
                                        <div className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-lg">
                                            {dom.https ? <Lock size={16} /> : <Globe size={16} />}
                                        </div>
                                        <div className="min-w-0">
                                            <a
                                                href={url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="text-foreground hover:text-primary inline-flex items-center gap-1 font-mono text-sm font-semibold hover:underline"
                                            >
                                                {url}
                                                <ArrowUpRight size={13} />
                                            </a>
                                            <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                                                <span>Container port: {dom.port}</span>
                                                <span>·</span>
                                                <span>Path: {dom.path}</span>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {dom.https ? (
                                            <Badge variant="secondary">
                                                <ShieldCheck />
                                                {dom.certificate === 'letsencrypt' ? "Let's Encrypt" : 'Custom TLS'}
                                            </Badge>
                                        ) : (
                                            <Badge variant="outline">HTTP only</Badge>
                                        )}
                                        <Button
                                            variant="ghost"
                                            size="icon-xs"
                                            aria-label="Remove domain"
                                            onClick={() => removeMutation.mutate(dom.id)}
                                        >
                                            <Trash />
                                        </Button>
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                )}
            </CardContent>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Add Domain</DialogTitle>
                        <DialogDescription>Point an A/CNAME DNS record to {serverIp} before enabling Let&apos;s Encrypt.</DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            addMutation.mutate({
                                host: host.trim(),
                                path: path.trim() || '/',
                                port: Number(port) || 3000,
                                https,
                                certificate: https ? certificate : 'none',
                            })
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <Field>
                                <FieldLabel htmlFor="dom-host">Host</FieldLabel>
                                <Input
                                    id="dom-host"
                                    value={host}
                                    onChange={(e) => setHost(e.target.value)}
                                    placeholder="app.example.com"
                                    required
                                />
                            </Field>
                            <div className="grid grid-cols-2 gap-3">
                                <Field>
                                    <FieldLabel htmlFor="dom-path">Path</FieldLabel>
                                    <Input id="dom-path" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/" />
                                </Field>
                                <Field>
                                    <FieldLabel htmlFor="dom-port">Container Port</FieldLabel>
                                    <Input
                                        id="dom-port"
                                        type="number"
                                        value={port}
                                        onChange={(e) => setPort(e.target.value)}
                                        placeholder="3000"
                                    />
                                </Field>
                            </div>
                            <div className="bg-muted/50 flex items-center justify-between rounded-xl p-3">
                                <div>
                                    <p className="text-foreground text-xs font-semibold">Enable HTTPS</p>
                                    <p className="text-muted-foreground text-xs">Redirect HTTP → HTTPS automatically</p>
                                </div>
                                <Switch checked={https} onCheckedChange={setHttps} />
                            </div>
                            {https ? (
                                <Field>
                                    <FieldLabel>Certificate Provider</FieldLabel>
                                    <Select value={certificate} onValueChange={(v) => v && setCertificate(v as Domain['certificate'])}>
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectGroup>
                                                <SelectItem value="letsencrypt">Let&apos;s Encrypt (ACME HTTP-01)</SelectItem>
                                                <SelectItem value="custom">Custom Certificate</SelectItem>
                                            </SelectGroup>
                                        </SelectContent>
                                    </Select>
                                </Field>
                            ) : null}
                        </FieldGroup>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!host.trim() || addMutation.isPending}>
                                {addMutation.isPending ? 'Adding...' : 'Save Domain'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </Card>
    )
}
