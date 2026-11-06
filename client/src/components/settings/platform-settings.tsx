import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import type { Destination, GitProvider, NotificationChannel, NotificationEvent } from '@/lib/api'
import { api } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import {
    Bell,
    Box,
    CloudStorage,
    Code2,
    Copy,
    Key,
    Plus,
    Refresh,
    ShieldCheck,
    Trash,
} from 'reicon-react'

/* ------------------------------------------------------------------ */
/* Git Providers                                                       */
/* ------------------------------------------------------------------ */

export function GitProvidersSettings() {
    const queryClient = useQueryClient()
    const [open, setOpen] = useState(false)
    const [type, setType] = useState<GitProvider['type']>('github')
    const [name, setName] = useState('')
    const [account, setAccount] = useState('')

    const { data: providers = [] } = useQuery({
        queryKey: ['git-providers'],
        queryFn: () => api.settings.gitProviders.list(),
    })

    const createMutation = useMutation({
        mutationFn: () => api.settings.gitProviders.create({ type, name: name.trim(), account: account.trim() }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['git-providers'] })
            setOpen(false)
            setName('')
            setAccount('')
            toast.add({ type: 'success', title: 'Git provider connected' })
        },
    })

    const removeMutation = useMutation({
        mutationFn: (id: string) => api.settings.gitProviders.remove(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['git-providers'] })
            toast.add({ type: 'info', title: 'Git provider disconnected' })
        },
    })

    return (
        <Card>
            <CardHeader>
                <div>
                    <CardTitle className="text-base font-semibold">Git Providers</CardTitle>
                    <CardDescription>
                        Connect GitHub Apps, GitLab, Bitbucket or self-hosted Gitea for automatic push deployments.
                    </CardDescription>
                </div>
                <CardAction>
                    <Button size="xs" onClick={() => setOpen(true)}>
                        <Plus data-icon="inline-start" />
                        Connect Provider
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-2.5">
                {providers.map((p) => (
                    <div
                        key={p.id}
                        className="border-border bg-muted/40 flex items-center justify-between gap-3 rounded-xl border p-3.5"
                    >
                        <div className="flex items-center gap-3">
                            <div className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
                                <Code2 size={16} />
                            </div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <p className="text-foreground text-sm font-semibold">{p.name}</p>
                                    <Badge variant="outline" className="uppercase">
                                        {p.type}
                                    </Badge>
                                </div>
                                <p className="text-muted-foreground font-mono text-xs">
                                    @{p.account} · Connected {formatRelativeTime(p.createdAt)}
                                </p>
                            </div>
                        </div>
                        <Button variant="ghost" size="icon-xs" onClick={() => removeMutation.mutate(p.id)}>
                            <Trash />
                        </Button>
                    </div>
                ))}
            </CardContent>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Connect Git Provider</DialogTitle>
                        <DialogDescription>Authorize repository access and webhook registration.</DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            createMutation.mutate()
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <Field>
                                <FieldLabel>Provider Type</FieldLabel>
                                <Select value={type} onValueChange={(v) => v && setType(v as GitProvider['type'])}>
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectGroup>
                                            <SelectItem value="github">GitHub App</SelectItem>
                                            <SelectItem value="gitlab">GitLab</SelectItem>
                                            <SelectItem value="bitbucket">Bitbucket</SelectItem>
                                            <SelectItem value="gitea">Gitea (Self-hosted)</SelectItem>
                                        </SelectGroup>
                                    </SelectContent>
                                </Select>
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="git-name">Connection Name</FieldLabel>
                                <Input
                                    id="git-name"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="Acme GitHub Org"
                                    required
                                />
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="git-acc">Organization / Account</FieldLabel>
                                <Input
                                    id="git-acc"
                                    value={account}
                                    onChange={(e) => setAccount(e.target.value)}
                                    placeholder="acme-inc"
                                    required
                                />
                            </Field>
                        </FieldGroup>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!name.trim() || !account.trim() || createMutation.isPending}>
                                Connect
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </Card>
    )
}

/* ------------------------------------------------------------------ */
/* SSH Keys                                                            */
/* ------------------------------------------------------------------ */

export function SshKeysSettings() {
    const queryClient = useQueryClient()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [publicKey, setPublicKey] = useState('')

    const { data: keys = [] } = useQuery({
        queryKey: ['ssh-keys'],
        queryFn: () => api.settings.sshKeys.list(),
    })

    const createMutation = useMutation({
        mutationFn: () => api.settings.sshKeys.create({ name: name.trim(), publicKey: publicKey.trim() || undefined }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['ssh-keys'] })
            setOpen(false)
            setName('')
            setPublicKey('')
            toast.add({ type: 'success', title: 'SSH key added' })
        },
    })

    const removeMutation = useMutation({
        mutationFn: (id: string) => api.settings.sshKeys.remove(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['ssh-keys'] })
            toast.add({ type: 'info', title: 'SSH key deleted' })
        },
    })

    return (
        <Card>
            <CardHeader>
                <div>
                    <CardTitle className="text-base font-semibold">SSH Keys</CardTitle>
                    <CardDescription>
                        Used for authenticating with remote Docker servers and cloning private Git repositories.
                    </CardDescription>
                </div>
                <CardAction>
                    <Button size="xs" onClick={() => setOpen(true)}>
                        <Plus data-icon="inline-start" />
                        Add / Generate Key
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-2.5">
                {keys.map((k) => (
                    <div
                        key={k.id}
                        className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                    >
                        <div className="flex min-w-0 items-center gap-3">
                            <div className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-lg">
                                <Key size={16} />
                            </div>
                            <div className="min-w-0">
                                <p className="text-foreground text-sm font-semibold">{k.name}</p>
                                <p className="text-muted-foreground truncate font-mono text-xs">{k.fingerprint}</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <Button
                                variant="outline"
                                size="xs"
                                onClick={async () => {
                                    await navigator.clipboard.writeText(k.publicKey)
                                    toast.add({ type: 'success', title: 'Public key copied' })
                                }}
                            >
                                <Copy data-icon="inline-start" />
                                Copy Public Key
                            </Button>
                            <Button variant="ghost" size="icon-xs" onClick={() => removeMutation.mutate(k.id)}>
                                <Trash />
                            </Button>
                        </div>
                    </div>
                ))}
            </CardContent>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Add or Generate SSH Key</DialogTitle>
                        <DialogDescription>Leave Public Key blank to auto-generate a new Ed25519 keypair.</DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            createMutation.mutate()
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <Field>
                                <FieldLabel htmlFor="ssh-name">Key Name</FieldLabel>
                                <Input
                                    id="ssh-name"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="hetzner-production"
                                    required
                                />
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="ssh-pub">Public Key (optional)</FieldLabel>
                                <Textarea
                                    id="ssh-pub"
                                    value={publicKey}
                                    onChange={(e) => setPublicKey(e.target.value)}
                                    rows={3}
                                    placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI..."
                                    className="font-mono text-xs"
                                />
                            </Field>
                        </FieldGroup>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!name.trim() || createMutation.isPending}>
                                Save Key
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </Card>
    )
}

/* ------------------------------------------------------------------ */
/* Container Registries                                                */
/* ------------------------------------------------------------------ */

export function RegistriesSettings() {
    const queryClient = useQueryClient()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [url, setUrl] = useState('ghcr.io')
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')

    const { data: registries = [] } = useQuery({
        queryKey: ['registries'],
        queryFn: () => api.settings.registries.list(),
    })

    const createMutation = useMutation({
        mutationFn: () =>
            api.settings.registries.create({
                name: name.trim(),
                url: url.trim(),
                username: username.trim(),
                password,
            }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['registries'] })
            setOpen(false)
            setName('')
            setUsername('')
            setPassword('')
            toast.add({ type: 'success', title: 'Container registry added' })
        },
    })

    const removeMutation = useMutation({
        mutationFn: (id: string) => api.settings.registries.remove(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['registries'] })
            toast.add({ type: 'info', title: 'Registry removed' })
        },
    })

    return (
        <Card>
            <CardHeader>
                <div>
                    <CardTitle className="text-base font-semibold">Container Registries</CardTitle>
                    <CardDescription>
                        Store built images and pull private images from GHCR, Docker Hub, AWS ECR or self-hosted Registry.
                    </CardDescription>
                </div>
                <CardAction>
                    <Button size="xs" onClick={() => setOpen(true)}>
                        <Plus data-icon="inline-start" />
                        Add Registry
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-2.5">
                {registries.map((reg) => (
                    <div
                        key={reg.id}
                        className="border-border bg-muted/40 flex items-center justify-between gap-3 rounded-xl border p-3.5"
                    >
                        <div className="flex items-center gap-3">
                            <div className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
                                <Box size={16} />
                            </div>
                            <div>
                                <p className="text-foreground text-sm font-semibold">{reg.name}</p>
                                <p className="text-muted-foreground font-mono text-xs">
                                    {reg.url} · user: {reg.username}
                                </p>
                            </div>
                        </div>
                        <Button variant="ghost" size="icon-xs" onClick={() => removeMutation.mutate(reg.id)}>
                            <Trash />
                        </Button>
                    </div>
                ))}
            </CardContent>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Add Container Registry</DialogTitle>
                        <DialogDescription>Configure OCI registry credentials for image pulls and pushes.</DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            createMutation.mutate()
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <Field>
                                <FieldLabel htmlFor="reg-name">Registry Name</FieldLabel>
                                <Input
                                    id="reg-name"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="Docker Hub Production"
                                    required
                                />
                            </Field>
                            <Field>
                                <FieldLabel htmlFor="reg-url">Registry URL</FieldLabel>
                                <Input
                                    id="reg-url"
                                    value={url}
                                    onChange={(e) => setUrl(e.target.value)}
                                    placeholder="index.docker.io"
                                    className="font-mono text-xs"
                                    required
                                />
                            </Field>
                            <div className="grid grid-cols-2 gap-3">
                                <Field>
                                    <FieldLabel htmlFor="reg-user">Username</FieldLabel>
                                    <Input id="reg-user" value={username} onChange={(e) => setUsername(e.target.value)} required />
                                </Field>
                                <Field>
                                    <FieldLabel htmlFor="reg-pass">Token / Password</FieldLabel>
                                    <Input
                                        id="reg-pass"
                                        type="password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        required
                                    />
                                </Field>
                            </div>
                        </FieldGroup>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!name.trim() || !url.trim() || createMutation.isPending}>
                                Save Registry
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </Card>
    )
}

/* ------------------------------------------------------------------ */
/* S3 Backup Destinations                                              */
/* ------------------------------------------------------------------ */

export function DestinationsSettings() {
    const queryClient = useQueryClient()
    const [open, setOpen] = useState(false)
    const [name, setName] = useState('')
    const [provider, setProvider] = useState<Destination['provider']>('r2')
    const [bucket, setBucket] = useState('')
    const [region, setRegion] = useState('auto')
    const [endpoint, setEndpoint] = useState('')

    const { data: destinations = [] } = useQuery({
        queryKey: ['destinations'],
        queryFn: () => api.settings.destinations.list(),
    })

    const createMutation = useMutation({
        mutationFn: () =>
            api.settings.destinations.create({
                name: name.trim(),
                provider,
                bucket: bucket.trim(),
                region: region.trim() || 'auto',
                endpoint: endpoint.trim(),
            }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['destinations'] })
            setOpen(false)
            setName('')
            setBucket('')
            setEndpoint('')
            toast.add({ type: 'success', title: 'Backup destination added' })
        },
    })

    const testMutation = useMutation({
        mutationFn: (id: string) => api.settings.destinations.test(id),
        onSuccess: (res) => {
            toast.add({
                type: 'success',
                title: 'Bucket connection verified',
                description: `Read/write access to ${res.bucket} succeeded.`,
            })
        },
    })

    const removeMutation = useMutation({
        mutationFn: (id: string) => api.settings.destinations.remove(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['destinations'] })
            toast.add({ type: 'info', title: 'Destination removed' })
        },
    })

    return (
        <Card>
            <CardHeader>
                <div>
                    <CardTitle className="text-base font-semibold">S3 Backup Destinations</CardTitle>
                    <CardDescription>
                        Object storage buckets for automated PostgreSQL, MySQL, MariaDB, MongoDB and Redis backups.
                    </CardDescription>
                </div>
                <CardAction>
                    <Button size="xs" onClick={() => setOpen(true)}>
                        <Plus data-icon="inline-start" />
                        Add S3 Bucket
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-2.5">
                {destinations.map((d) => (
                    <div
                        key={d.id}
                        className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                    >
                        <div className="flex items-center gap-3">
                            <div className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
                                <CloudStorage size={16} />
                            </div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <p className="text-foreground text-sm font-semibold">{d.name}</p>
                                    <Badge variant="outline" className="uppercase">
                                        {d.provider}
                                    </Badge>
                                </div>
                                <p className="text-muted-foreground font-mono text-xs">
                                    s3://{d.bucket} ({d.region})
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <Button variant="outline" size="xs" onClick={() => testMutation.mutate(d.id)}>
                                <ShieldCheck data-icon="inline-start" />
                                Test Connection
                            </Button>
                            <Button variant="ghost" size="icon-xs" onClick={() => removeMutation.mutate(d.id)}>
                                <Trash />
                            </Button>
                        </div>
                    </div>
                ))}
            </CardContent>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Add S3 Storage Destination</DialogTitle>
                        <DialogDescription>Supports AWS S3, Cloudflare R2, Backblaze B2 and MinIO.</DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            createMutation.mutate()
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <div className="grid grid-cols-2 gap-3">
                                <Field>
                                    <FieldLabel htmlFor="dst-name">Name</FieldLabel>
                                    <Input
                                        id="dst-name"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder="Backblaze Offsite"
                                        required
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel>Provider</FieldLabel>
                                    <Select value={provider} onValueChange={(v) => v && setProvider(v as Destination['provider'])}>
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectGroup>
                                                <SelectItem value="r2">Cloudflare R2</SelectItem>
                                                <SelectItem value="s3">Amazon S3</SelectItem>
                                                <SelectItem value="b2">Backblaze B2</SelectItem>
                                                <SelectItem value="minio">MinIO</SelectItem>
                                            </SelectGroup>
                                        </SelectContent>
                                    </Select>
                                </Field>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <Field>
                                    <FieldLabel htmlFor="dst-bucket">Bucket Name</FieldLabel>
                                    <Input
                                        id="dst-bucket"
                                        value={bucket}
                                        onChange={(e) => setBucket(e.target.value)}
                                        placeholder="shiplet-db-backups"
                                        className="font-mono text-xs"
                                        required
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel htmlFor="dst-region">Region</FieldLabel>
                                    <Input
                                        id="dst-region"
                                        value={region}
                                        onChange={(e) => setRegion(e.target.value)}
                                        placeholder="us-east-1"
                                        className="font-mono text-xs"
                                    />
                                </Field>
                            </div>
                            <Field>
                                <FieldLabel htmlFor="dst-endpoint">S3 Endpoint URL</FieldLabel>
                                <Input
                                    id="dst-endpoint"
                                    value={endpoint}
                                    onChange={(e) => setEndpoint(e.target.value)}
                                    placeholder="https://s3.us-east-1.amazonaws.com"
                                    className="font-mono text-xs"
                                />
                            </Field>
                        </FieldGroup>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!name.trim() || !bucket.trim() || createMutation.isPending}>
                                Save Destination
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </Card>
    )
}

/* ------------------------------------------------------------------ */
/* Notifications & Alerts                                              */
/* ------------------------------------------------------------------ */

const ALL_EVENTS: { value: NotificationEvent; label: string }[] = [
    { value: 'deploy.success', label: 'Deployment succeeded' },
    { value: 'deploy.failed', label: 'Deployment failed' },
    { value: 'backup.success', label: 'Database backup succeeded' },
    { value: 'backup.failed', label: 'Database backup failed' },
    { value: 'server.down', label: 'Server unreachable' },
]

export function NotificationsSettings() {
    const queryClient = useQueryClient()
    const [open, setOpen] = useState(false)
    const [type, setType] = useState<NotificationChannel['type']>('slack')
    const [name, setName] = useState('')
    const [target, setTarget] = useState('')
    const [events, setEvents] = useState<NotificationEvent[]>(['deploy.failed', 'server.down'])

    const { data: channels = [] } = useQuery({
        queryKey: ['notifications'],
        queryFn: () => api.settings.notifications.list(),
    })

    const createMutation = useMutation({
        mutationFn: () =>
            api.settings.notifications.create({
                type,
                name: name.trim(),
                target: target.trim(),
                events,
            }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['notifications'] })
            setOpen(false)
            setName('')
            setTarget('')
            toast.add({ type: 'success', title: 'Alert channel added' })
        },
    })

    const toggleMutation = useMutation({
        mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api.settings.notifications.update(id, { enabled }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['notifications'] })
        },
    })

    const testMutation = useMutation({
        mutationFn: (id: string) => api.settings.notifications.test(id),
        onSuccess: (res) => {
            toast.add({
                type: 'success',
                title: 'Test alert delivered',
                description: `Dispatched test message to ${res.channel}.`,
            })
        },
    })

    const removeMutation = useMutation({
        mutationFn: (id: string) => api.settings.notifications.remove(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['notifications'] })
            toast.add({ type: 'info', title: 'Channel removed' })
        },
    })

    function toggleEvent(ev: NotificationEvent) {
        setEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]))
    }

    return (
        <Card>
            <CardHeader>
                <div>
                    <CardTitle className="text-base font-semibold">Notifications & Webhooks</CardTitle>
                    <CardDescription>
                        Receive real-time alerts on Slack, Discord, Telegram, Email or custom Webhook when deployments or servers fail.
                    </CardDescription>
                </div>
                <CardAction>
                    <Button size="xs" onClick={() => setOpen(true)}>
                        <Plus data-icon="inline-start" />
                        Add Channel
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-2.5">
                {channels.map((ch) => (
                    <div
                        key={ch.id}
                        className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                    >
                        <div className="flex items-center gap-3">
                            <div className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
                                <Bell size={16} />
                            </div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <p className="text-foreground text-sm font-semibold">{ch.name}</p>
                                    <Badge variant="outline" className="capitalize">
                                        {ch.type}
                                    </Badge>
                                </div>
                                <div className="mt-1 flex flex-wrap gap-1">
                                    {ch.events.map((ev) => (
                                        <Badge key={ev} variant="secondary" className="font-mono text-[10px]">
                                            {ev}
                                        </Badge>
                                    ))}
                                </div>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <Switch
                                checked={ch.enabled}
                                onCheckedChange={(enabled) => toggleMutation.mutate({ id: ch.id, enabled })}
                            />
                            <Button variant="outline" size="xs" onClick={() => testMutation.mutate(ch.id)}>
                                Send Test
                            </Button>
                            <Button variant="ghost" size="icon-xs" onClick={() => removeMutation.mutate(ch.id)}>
                                <Trash />
                            </Button>
                        </div>
                    </div>
                ))}
            </CardContent>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Add Notification Channel</DialogTitle>
                        <DialogDescription>Choose where Shiplet sends deployment and server health alerts.</DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            createMutation.mutate()
                        }}
                        className="flex flex-col gap-4 pt-2"
                    >
                        <FieldGroup>
                            <div className="grid grid-cols-2 gap-3">
                                <Field>
                                    <FieldLabel htmlFor="ntf-name">Channel Name</FieldLabel>
                                    <Input
                                        id="ntf-name"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder="#ops-alerts"
                                        required
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel>Provider</FieldLabel>
                                    <Select value={type} onValueChange={(v) => v && setType(v as NotificationChannel['type'])}>
                                        <SelectTrigger>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectGroup>
                                                <SelectItem value="slack">Slack Webhook</SelectItem>
                                                <SelectItem value="discord">Discord Webhook</SelectItem>
                                                <SelectItem value="telegram">Telegram Bot</SelectItem>
                                                <SelectItem value="email">Email (SMTP)</SelectItem>
                                                <SelectItem value="webhook">Custom HTTP Webhook</SelectItem>
                                            </SelectGroup>
                                        </SelectContent>
                                    </Select>
                                </Field>
                            </div>

                            <Field>
                                <FieldLabel htmlFor="ntf-target">Webhook URL / Target</FieldLabel>
                                <Input
                                    id="ntf-target"
                                    value={target}
                                    onChange={(e) => setTarget(e.target.value)}
                                    placeholder="https://hooks.slack.com/services/..."
                                    className="font-mono text-xs"
                                    required
                                />
                            </Field>

                            <div className="flex flex-col gap-2">
                                <span className="text-foreground text-xs font-medium">Subscribed Events</span>
                                <div className="grid gap-2 sm:grid-cols-2">
                                    {ALL_EVENTS.map((ev) => (
                                        <label
                                            key={ev.value}
                                            className="border-border bg-muted/30 flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs"
                                        >
                                            <Checkbox
                                                checked={events.includes(ev.value)}
                                                onCheckedChange={() => toggleEvent(ev.value)}
                                            />
                                            <span>{ev.label}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        </FieldGroup>
                        <DialogFooter>
                            <Button type="button" variant="muted" onClick={() => setOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={!name.trim() || !target.trim() || createMutation.isPending}>
                                Save Channel
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </Card>
    )
}

/* ------------------------------------------------------------------ */
/* System & Demo Reset                                                 */
/* ------------------------------------------------------------------ */

export function SystemSettings() {
    const queryClient = useQueryClient()

    const resetMutation = useMutation({
        mutationFn: () => api.settings.resetDemoData(),
        onSuccess: async () => {
            await queryClient.invalidateQueries()
            toast.add({
                type: 'success',
                title: 'Demo dataset restored',
                description: 'Projects, services, servers and deployment history have been reset to defaults.',
            })
        },
    })

    return (
        <Card>
            <CardHeader>
                <div>
                    <CardTitle className="text-base font-semibold">Shiplet Instance & Demo Sandbox</CardTitle>
                    <CardDescription>
                        Version v1.4.0 · Traefik v3.2 · Nixpacks v1.29 · Mock REST adapter active
                    </CardDescription>
                </div>
                <CardAction>
                    <Button variant="outline" size="xs" onClick={() => resetMutation.mutate()} disabled={resetMutation.isPending}>
                        <Refresh data-icon="inline-start" />
                        Reset Demo Data
                    </Button>
                </CardAction>
            </CardHeader>
        </Card>
    )
}
