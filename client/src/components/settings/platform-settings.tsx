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
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import type {
    ErrorResponse,
    GitProvider,
    NotificationChannel,
    NotificationEvent,
    Registry,
    RegistryType,
    S3Backup,
    S3BackupProvider,
    SshKey,
    SshKeyType,
} from '@/lib/api'
import {
    api,
    githubApi,
    gitlabApi,
    gitlabCallbackUri,
    gitProvidersApi,
    registriesApi,
    REGISTRY_TYPE_LABELS,
    REGISTRY_TYPE_OPTIONS,
    S3_BACKUP_PROVIDER_LABELS,
    S3_BACKUP_PROVIDER_OPTIONS,
    s3BackupsApi,
    SSH_KEY_TYPE_OPTIONS,
    sshKeysApi,
    submitGithubManifestForm,
} from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ArrowUpRight, Bell, Box, CloudStorage, Code2, Copy, Edit2, Key, Plus, Refresh, ShieldCheck, Trash } from 'reicon-react'
import { z } from 'zod'

/* ------------------------------------------------------------------ */
/* Git Providers                                                       */
/* ------------------------------------------------------------------ */

const connectGithubSchema = z.object({
    name: z.string().trim().min(1, 'Connection name is required').max(100),
    organization: z.string().trim().max(100),
    url: z.string().trim().min(1, 'GitHub URL is required').max(255),
    shared: z.boolean(),
})

function ConnectGithubDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const manifestMutation = useMutation({
        mutationFn: githubApi.manifest,
        onSuccess: (response) => {
            submitGithubManifestForm(response.data.data)
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to start GitHub App registration',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            name: '',
            organization: '',
            url: 'https://github.com',
            shared: false,
        },
        validators: {
            onSubmit: connectGithubSchema,
        },
        onSubmit: async ({ value }) => {
            await manifestMutation.mutateAsync(value)
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Connect GitHub App</DialogTitle>
                    <DialogDescription>
                        Register a dedicated GitHub App via GitHub&apos;s manifest flow for repository access and automatic push webhooks.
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
                    <form.AppField name="name">
                        {(field) => <field.FormInput label="Connection Name" placeholder="Acme GitHub App" />}
                    </form.AppField>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <form.AppField name="organization">
                            {(field) => (
                                <field.FormInput label="GitHub Organization (optional)" placeholder="Leave blank for personal account" />
                            )}
                        </form.AppField>

                        <form.AppField name="url">
                            {(field) => <field.FormInput label="GitHub URL" placeholder="https://github.com" />}
                        </form.AppField>
                    </div>

                    <form.AppField name="shared">
                        {(field) => <field.FormCheckbox label="Share this GitHub App with all organization members" />}
                    </form.AppField>

                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label="Continue to GitHub" />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

const editGitProviderSchema = z.object({
    name: z.string().trim().min(1, 'Connection name is required').max(100),
    shared: z.boolean(),
})

function EditGitProviderDialog({
    provider,
    open,
    onOpenChange,
}: {
    provider: GitProvider | null
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    const queryClient = useQueryClient()

    const updateMutation = useMutation({
        mutationFn: async (values: z.infer<typeof editGitProviderSchema>) => {
            if (!provider) throw new Error('No provider selected')
            return gitProvidersApi.update(provider.id, values)
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['git-providers'] })
            onOpenChange(false)
            toast.add({ type: 'success', title: 'Git provider updated' })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to update Git provider',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            name: provider?.name ?? '',
            shared: provider?.shared ?? false,
        },
        validators: {
            onSubmit: editGitProviderSchema,
        },
        onSubmit: async ({ value }) => {
            await updateMutation.mutateAsync(value)
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Edit Git Provider</DialogTitle>
                    <DialogDescription>Update the display name or organization sharing settings for this connection.</DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <form.AppField name="name">
                        {(field) => <field.FormInput label="Connection Name" placeholder="Acme GitHub App" />}
                    </form.AppField>

                    <form.AppField name="shared">
                        {(field) => <field.FormCheckbox label="Share this Git provider with all organization members" />}
                    </form.AppField>

                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label="Save Changes" />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

function renderProviderStatus(provider: GitProvider) {
    if (provider.type === 'github') {
        const installed = provider.github?.installed
        return installed ? <Badge variant="secondary">Installed</Badge> : <Badge variant="destructive">Pending Install</Badge>
    }
    if (provider.gitlab?.expired) {
        return <Badge variant="destructive">Token Expired</Badge>
    }
    return provider.gitlab?.connected ? <Badge variant="secondary">Connected</Badge> : <Badge variant="outline">Authorization Needed</Badge>
}

function renderProviderSubtitle(provider: GitProvider) {
    if (provider.type === 'github' && provider.github) {
        const slug = provider.github.appSlug ?? provider.github.appName ?? provider.github.url
        return (
            <>
                <code>{slug}</code> ({provider.github.url}), connected {formatRelativeTime(provider.createdAt)}
            </>
        )
    }
    if (provider.type === 'gitlab' && provider.gitlab) {
        return (
            <>
                <code>{provider.gitlab.url}</code>
                {provider.gitlab.groupName ? (
                    <>
                        {' '}
                        • group <code>{provider.gitlab.groupName}</code>
                    </>
                ) : null}
                , connected {formatRelativeTime(provider.createdAt)}
            </>
        )
    }
    return <>connected {formatRelativeTime(provider.createdAt)}</>
}

const gitlabFormSchema = z.object({
    name: z.string().trim().min(1, 'Connection name is required').max(100),
    url: z.string().trim().min(1, 'GitLab URL is required').max(255),
    internalUrl: z.string().trim().max(255),
    applicationId: z.string().trim().min(1, 'Application ID is required').max(255),
    secret: z.string().max(255),
    groupName: z.string().trim().max(255),
    shared: z.boolean(),
})

const createGitlabFormSchema = gitlabFormSchema.extend({
    secret: z.string().trim().min(1, 'Application secret is required').max(255),
})

function GitlabFormDialog({
    open,
    onOpenChange,
    editing,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: GitProvider | null
}) {
    const queryClient = useQueryClient()
    const isEditing = editing !== null

    const saveMutation = useMutation({
        mutationFn: async (values: z.infer<typeof gitlabFormSchema>) => {
            const payload = {
                name: values.name.trim(),
                url: values.url.trim(),
                internalUrl: values.internalUrl.trim() || null,
                applicationId: values.applicationId.trim(),
                groupName: values.groupName.trim() || null,
                shared: values.shared,
            }
            if (isEditing) {
                return gitlabApi.update(editing.id, {
                    ...payload,
                    ...(values.secret.trim() ? { secret: values.secret.trim() } : {}),
                })
            } else {
                return gitlabApi.create({
                    ...payload,
                    secret: values.secret.trim(),
                })
            }
        },
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['git-providers'] })
            onOpenChange(false)
            if ('authorizeUrl' in response.data.data) {
                window.location.assign(response.data.data.authorizeUrl)
            } else {
                toast.add({ type: 'success', title: 'GitLab provider updated' })
            }
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: isEditing ? 'Failed to update GitLab provider' : 'Failed to connect GitLab',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            name: editing?.name ?? '',
            url: editing?.gitlab?.url ?? 'https://gitlab.com',
            internalUrl: editing?.gitlab?.internalUrl ?? '',
            applicationId: editing?.gitlab?.applicationId ?? '',
            secret: '',
            groupName: editing?.gitlab?.groupName ?? '',
            shared: editing?.shared ?? false,
        },
        validators: {
            onSubmit: isEditing ? gitlabFormSchema : createGitlabFormSchema,
        },
        onSubmit: async ({ value }) => {
            await saveMutation.mutateAsync(value)
        },
    })

    async function copyRedirectUri() {
        await navigator.clipboard.writeText(gitlabCallbackUri)
        toast.add({ type: 'info', title: 'Redirect URI copied to clipboard' })
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{isEditing ? 'Edit GitLab Provider' : 'Connect GitLab OAuth Application'}</DialogTitle>
                    <DialogDescription>
                        Create a GitLab OAuth application with scopes <code>api</code>, <code>read_user</code>, and{' '}
                        <code>read_repository</code>, then paste its Application ID and Secret below.
                    </DialogDescription>
                </DialogHeader>

                <div className="border-border bg-muted/40 flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
                    <div className="min-w-0">
                        <p className="text-muted-foreground font-medium">Redirect URI</p>
                        <code className="text-foreground block truncate font-mono">{gitlabCallbackUri}</code>
                    </div>
                    <Button type="button" variant="outline" size="xs" onClick={() => void copyRedirectUri()}>
                        <Copy data-icon="inline-start" />
                        Copy
                    </Button>
                </div>

                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <form.AppField name="name">
                            {(field) => <field.FormInput label="Connection Name" placeholder="Acme GitLab" />}
                        </form.AppField>

                        <form.AppField name="groupName">
                            {(field) => <field.FormInput label="Group / Subgroup (optional)" placeholder="acme-team" />}
                        </form.AppField>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <form.AppField name="url">
                            {(field) => <field.FormInput label="GitLab URL" placeholder="https://gitlab.com" />}
                        </form.AppField>

                        <form.AppField name="internalUrl">
                            {(field) => <field.FormInput label="Internal URL (optional)" placeholder="http://gitlab.internal:8080" />}
                        </form.AppField>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <form.AppField name="applicationId">
                            {(field) => <field.FormInput label="Application ID" placeholder="8f9c2a..." />}
                        </form.AppField>

                        <form.AppField name="secret">
                            {(field) => (
                                <field.FormInput
                                    type="password"
                                    label={isEditing ? 'New Secret (optional)' : 'Secret'}
                                    placeholder={isEditing ? 'Leave blank to keep existing' : 'gloas-...'}
                                />
                            )}
                        </form.AppField>
                    </div>

                    <form.AppField name="shared">
                        {(field) => <field.FormCheckbox label="Share this GitLab connection with all organization members" />}
                    </form.AppField>

                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label={isEditing ? 'Save Changes' : 'Save & Authorize'} />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function GitProvidersSettings() {
    const queryClient = useQueryClient()
    const [githubOpen, setGithubOpen] = useState(false)
    const [gitlabOpen, setGitlabOpen] = useState(false)
    const [editingGithub, setEditingGithub] = useState<GitProvider | null>(null)
    const [editingGitlab, setEditingGitlab] = useState<GitProvider | null>(null)
    const [deleting, setDeleting] = useState<GitProvider | null>(null)

    const { data: providerData, isLoading } = useQuery({
        queryKey: ['git-providers'],
        queryFn: gitProvidersApi.list,
    })

    const providers = providerData?.data.data ?? []

    const installGithubMutation = useMutation({
        mutationFn: githubApi.installUrl,
        onSuccess: (response) => {
            window.location.assign(response.data.data.installUrl)
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to open GitHub installation page',
                description: error.message,
            })
        },
    })

    const authorizeGitlabMutation = useMutation({
        mutationFn: gitlabApi.authorizeUrl,
        onSuccess: (response) => {
            window.location.assign(response.data.data.authorizeUrl)
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to start GitLab authorization',
                description: error.message,
            })
        },
    })

    const removeMutation = useMutation({
        mutationFn: gitProvidersApi.remove,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['git-providers'] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'Git provider disconnected' })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to disconnect Git provider',
                description: error.message,
            })
        },
    })

    function handleEdit(provider: GitProvider) {
        if (provider.type === 'gitlab') {
            setEditingGitlab(provider)
        } else {
            setEditingGithub(provider)
        }
    }

    return (
        <Card className="[--card-spacing:--spacing(6)]">
            <CardHeader>
                <CardTitle>Git Providers</CardTitle>
                <CardDescription>Connect GitHub Apps and GitLab for automatic push deployments.</CardDescription>
                <CardAction>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" variant="outline" onClick={() => setGitlabOpen(true)}>
                            <Plus data-icon="inline-start" />
                            Connect GitLab
                        </Button>
                        <Button size="sm" onClick={() => setGithubOpen(true)}>
                            <Plus data-icon="inline-start" />
                            Connect GitHub
                        </Button>
                    </div>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-4">
                {isLoading ? (
                    <div className="flex items-center justify-center py-8">
                        <Spinner />
                    </div>
                ) : providers.length === 0 ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <Code2 />
                            </EmptyMedia>
                            <EmptyTitle>No Git providers connected</EmptyTitle>
                            <EmptyDescription>
                                Connect a GitHub App or GitLab OAuth application to deploy directly from your repositories.
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                ) : (
                    providers.map((p) => (
                        <div
                            key={p.id}
                            className="border-border bg-muted/50 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
                        >
                            <div className="flex items-center gap-4">
                                <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-lg">
                                    <Code2 size={16} />
                                </div>
                                <div className="flex flex-col gap-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-foreground text-sm font-semibold">{p.name}</p>
                                        <Badge variant="outline" className="uppercase">
                                            {p.type}
                                        </Badge>
                                        {renderProviderStatus(p)}
                                        {p.shared ? <Badge variant="secondary">Shared</Badge> : null}
                                    </div>
                                    <p className="text-muted-foreground text-xs">{renderProviderSubtitle(p)}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                {p.type === 'github' && p.canManage && !p.github?.installed ? (
                                    <Button
                                        variant="outline"
                                        size="xs"
                                        disabled={installGithubMutation.isPending}
                                        onClick={() => installGithubMutation.mutate(p.id)}
                                    >
                                        <ArrowUpRight data-icon="inline-start" />
                                        Install App
                                    </Button>
                                ) : null}
                                {p.type === 'gitlab' && p.canManage && (!p.gitlab?.connected || p.gitlab.expired) ? (
                                    <Button
                                        variant="outline"
                                        size="xs"
                                        disabled={authorizeGitlabMutation.isPending}
                                        onClick={() => authorizeGitlabMutation.mutate(p.id)}
                                    >
                                        <ArrowUpRight data-icon="inline-start" />
                                        {p.gitlab?.expired ? 'Reconnect' : 'Authorize'}
                                    </Button>
                                ) : null}
                                {p.canManage ? (
                                    <>
                                        <Button variant="ghost" size="icon-xs" aria-label={`Edit ${p.name}`} onClick={() => handleEdit(p)}>
                                            <Edit2 />
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon-xs"
                                            aria-label={`Disconnect ${p.name}`}
                                            onClick={() => setDeleting(p)}
                                        >
                                            <Trash />
                                        </Button>
                                    </>
                                ) : null}
                            </div>
                        </div>
                    ))
                )}
            </CardContent>

            <ConnectGithubDialog key={githubOpen ? 'gh-open' : 'gh-closed'} open={githubOpen} onOpenChange={setGithubOpen} />

            <GitlabFormDialog
                key={editingGitlab?.id ?? (gitlabOpen ? 'gl-new' : 'gl-closed')}
                open={gitlabOpen || editingGitlab !== null}
                editing={editingGitlab}
                onOpenChange={(open) => {
                    if (!open) {
                        setGitlabOpen(false)
                        setEditingGitlab(null)
                    }
                }}
            />

            <EditGitProviderDialog
                key={editingGithub?.id ?? 'closed'}
                provider={editingGithub}
                open={editingGithub !== null}
                onOpenChange={(open) => !open && setEditingGithub(null)}
            />

            <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Disconnect {deleting?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will remove the {deleting?.type === 'github' ? 'GitHub App' : 'GitLab'} connection and stored credentials
                            from Shiplet.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={removeMutation.isPending}
                            onClick={() => deleting && removeMutation.mutate(deleting.id)}
                        >
                            {removeMutation.isPending ? 'Disconnecting...' : 'Disconnect Provider'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    )
}

/* ------------------------------------------------------------------ */
/* Container Registries                                                */
/* ------------------------------------------------------------------ */

const registryFormSchema = z.object({
    name: z.string().trim().min(1, 'Registry name is required').max(100),
    type: z.enum(['dockerhub', 'ghcr', 'gitlab', 'custom']),
    url: z.string().trim().min(1, 'Registry URL is required').max(255),
    username: z.string().trim().min(1, 'Username is required').max(255),
    password: z.string(),
    imagePrefix: z.string().max(255),
    shared: z.boolean(),
})

const createRegistryFormSchema = registryFormSchema.extend({
    password: z.string().trim().min(1, 'Token / password is required'),
})

function RegistryFormDialog({
    open,
    onOpenChange,
    editing,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: Registry | null
}) {
    const queryClient = useQueryClient()
    const isEditing = editing !== null

    const saveMutation = useMutation({
        mutationFn: async (values: z.infer<typeof registryFormSchema>) => {
            const payload = {
                name: values.name.trim(),
                type: values.type,
                url: values.url.trim(),
                username: values.username.trim(),
                imagePrefix: values.imagePrefix.trim() || null,
                shared: values.shared,
            }
            if (isEditing) {
                return registriesApi.update(editing.id, {
                    ...payload,
                    ...(values.password ? { password: values.password } : {}),
                })
            } else {
                return registriesApi.create({
                    ...payload,
                    password: values.password,
                })
            }
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['registries'] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: isEditing ? 'Container registry updated' : 'Container registry created',
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: isEditing ? 'Failed to update registry' : 'Failed to create registry',
                description: error.message,
            })
        },
    })

    const testMutation = useMutation({
        mutationFn: async (values: z.infer<typeof registryFormSchema>) => {
            if (isEditing && !values.password) {
                return registriesApi.testSaved(editing.id)
            } else {
                return registriesApi.test({
                    type: values.type,
                    url: values.url.trim(),
                    username: values.username.trim(),
                    password: values.password,
                })
            }
        },
        onSuccess: (response) => {
            toast.add({
                type: 'success',
                title: 'Connection verified',
                description: response.data.data.message,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Connection test failed',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            name: editing?.name ?? '',
            type: editing?.type ?? 'dockerhub',
            url: editing?.url ?? 'docker.io',
            username: editing?.username ?? '',
            password: '',
            imagePrefix: editing?.imagePrefix ?? '',
            shared: editing?.shared ?? false,
        },
        validators: {
            onSubmit: isEditing ? registryFormSchema : createRegistryFormSchema,
        },
        onSubmit: async ({ value }) => {
            await saveMutation.mutateAsync(value)
        },
    })

    function handleTypeChange(nextType: RegistryType) {
        const preset = REGISTRY_TYPE_OPTIONS.find((opt) => opt.value === nextType)
        if (preset && nextType !== 'custom') {
            form.setFieldValue('url', preset.defaultUrl)
        }
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{isEditing ? 'Edit Container Registry' : 'Add Container Registry'}</DialogTitle>
                    <DialogDescription>Configure OCI registry credentials for image pulls and pushes.</DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <form.AppField name="name">
                            {(field) => <field.FormInput label="Registry Name" placeholder="Docker Hub Production" />}
                        </form.AppField>

                        <form.AppField name="type" listeners={{ onChange: ({ value }) => handleTypeChange(value) }}>
                            {(field) => <field.FormSelect label="Registry Type" options={REGISTRY_TYPE_OPTIONS} />}
                        </form.AppField>
                    </div>

                    <form.Subscribe selector={(state) => state.values.type}>
                        {(currentType) => (
                            <form.AppField name="url">
                                {(field) => (
                                    <field.FormInput
                                        label="Registry URL"
                                        placeholder="registry.example.com"

                                        readOnly={currentType !== 'custom'}
                                    />
                                )}
                            </form.AppField>
                        )}
                    </form.Subscribe>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <form.AppField name="username">
                            {(field) => <field.FormInput label="Username" placeholder="octocat" />}
                        </form.AppField>
                        <form.AppField name="password">
                            {(field) => (
                                <field.FormInput
                                    type="password"
                                    label={isEditing ? 'New Token / Password (optional)' : 'Token / Password'}
                                    placeholder={isEditing ? 'Leave blank to keep existing' : 'dckr_pat_...'}
                                />
                            )}
                        </form.AppField>
                    </div>

                    <form.AppField name="imagePrefix">
                        {(field) => <field.FormInput label="Image Prefix / Namespace (optional)" placeholder="acme-org" />}
                    </form.AppField>

                    <form.AppField name="shared">
                        {(field) => <field.FormCheckbox label="Share this registry with all organization members" />}
                    </form.AppField>

                    <DialogFooter className="gap-2 sm:justify-between">
                        <form.Subscribe selector={(state) => state.values}>
                            {(values) => (
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={
                                        testMutation.isPending ||
                                        !values.url.trim() ||
                                        !values.username.trim() ||
                                        (!isEditing && !values.password)
                                    }
                                    onClick={() => testMutation.mutate(values)}
                                >
                                    {testMutation.isPending ? <Spinner /> : 'Test Connection'}
                                </Button>
                            )}
                        </form.Subscribe>

                        <div className="flex items-center gap-2">
                            <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                                Cancel
                            </Button>
                            <form.AppForm>
                                <form.FormSubmit label={isEditing ? 'Save Changes' : 'Save Registry'} />
                            </form.AppForm>
                        </div>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function RegistriesSettings() {
    const queryClient = useQueryClient()
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editing, setEditing] = useState<Registry | null>(null)
    const [deleting, setDeleting] = useState<Registry | null>(null)

    const { data: registryData, isLoading } = useQuery({
        queryKey: ['registries'],
        queryFn: registriesApi.list,
    })

    const registries = registryData?.data.data ?? []

    const testSavedMutation = useMutation({
        mutationFn: registriesApi.testSaved,
        onSuccess: (response) => {
            toast.add({
                type: 'success',
                title: 'Connection verified',
                description: response.data.data.message,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Connection test failed',
                description: error.message,
            })
        },
    })

    const removeMutation = useMutation({
        mutationFn: registriesApi.remove,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['registries'] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'Registry removed' })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to remove registry',
                description: error.message,
            })
        },
    })

    function openCreate() {
        setEditing(null)
        setDialogOpen(true)
    }

    function openEdit(reg: Registry) {
        setEditing(reg)
        setDialogOpen(true)
    }

    return (
        <Card className="[--card-spacing:--spacing(6)]">
            <CardHeader>
                <CardTitle>Container Registries</CardTitle>
                <CardDescription>
                    Pull and push container images with Docker Hub, GHCR, GitLab, or a custom OCI registry.
                </CardDescription>
                <CardAction>
                    <Button size="sm" onClick={openCreate}>
                        <Plus data-icon="inline-start" />
                        Add Registry
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-4">
                {isLoading ? (
                    <div className="flex items-center justify-center py-8">
                        <Spinner />
                    </div>
                ) : registries.length === 0 ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <Box />
                            </EmptyMedia>
                            <EmptyTitle>No container registries connected</EmptyTitle>
                            <EmptyDescription>
                                Add credentials for Docker Hub, GHCR, GitLab or a private OCI registry to pull and push images.
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                ) : (
                    registries.map((reg) => (
                        <div
                            key={reg.id}
                            className="border-border bg-muted/50 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
                        >
                            <div className="flex items-center gap-4">
                                <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-lg">
                                    <Box size={16} />
                                </div>
                                <div className="flex flex-col gap-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-foreground text-sm font-semibold">{reg.name}</p>
                                        <Badge variant="outline">{REGISTRY_TYPE_LABELS[reg.type]}</Badge>
                                        {reg.shared ? <Badge variant="secondary">Shared</Badge> : null}
                                    </div>
                                    <p className="text-muted-foreground text-xs">
                                        <code>{reg.url}</code>
                                        {reg.imagePrefix ? (
                                            <>
                                                {' '}
                                                / <code>{reg.imagePrefix}</code>
                                            </>
                                        ) : null}
                                        , user: <code>{reg.username}</code>, connected {formatRelativeTime(reg.createdAt)}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <Button
                                    variant="outline"
                                    size="xs"
                                    onClick={() => testSavedMutation.mutate(reg.id)}
                                    disabled={testSavedMutation.isPending && testSavedMutation.variables === reg.id}
                                >
                                    {testSavedMutation.isPending && testSavedMutation.variables === reg.id ? <Spinner /> : 'Test'}
                                </Button>
                                {reg.canManage ? (
                                    <>
                                        <Button
                                            variant="ghost"
                                            size="icon-xs"
                                            aria-label={`Edit ${reg.name}`}
                                            onClick={() => openEdit(reg)}
                                        >
                                            <Edit2 />
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon-xs"
                                            aria-label={`Delete ${reg.name}`}
                                            onClick={() => setDeleting(reg)}
                                        >
                                            <Trash />
                                        </Button>
                                    </>
                                ) : null}
                            </div>
                        </div>
                    ))
                )}
            </CardContent>

            <RegistryFormDialog
                key={editing?.id ?? (dialogOpen ? 'new' : 'closed')}
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                editing={editing}
            />

            <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will remove the saved credentials for <code className="font-mono">{deleting?.url}</code>. Services using
                            this registry may no longer be able to pull private images.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={removeMutation.isPending}
                            onClick={() => deleting && removeMutation.mutate(deleting.id)}
                        >
                            {removeMutation.isPending ? 'Deleting...' : 'Delete Registry'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    )
}

/* ------------------------------------------------------------------ */
/* SSH Keys                                                            */
/* ------------------------------------------------------------------ */

const sshKeyFormSchema = z.object({
    name: z.string().trim().min(1, 'Key name is required').max(100),
    description: z.string().trim().max(500),
    type: z.enum(['ed25519', 'rsa']),
    publicKey: z.string().trim(),
    privateKey: z.string().trim(),
    shared: z.boolean(),
})

function SshKeyFormDialog({
    open,
    onOpenChange,
    editing,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: SshKey | null
}) {
    const queryClient = useQueryClient()
    const isEditing = editing !== null

    const saveMutation = useMutation({
        mutationFn: async (values: z.infer<typeof sshKeyFormSchema>) => {
            const payload = {
                name: values.name.trim(),
                description: values.description.trim() || null,
                shared: values.shared,
                ...(values.publicKey.trim() ? { publicKey: values.publicKey.trim() } : {}),
                ...(values.privateKey.trim() ? { privateKey: values.privateKey.trim() } : {}),
            }

            if (isEditing) {
                return sshKeysApi.update(editing.id, payload)
            } else {
                return sshKeysApi.create({ ...payload, type: values.type })
            }
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['ssh-keys'] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: isEditing ? 'SSH key updated' : 'SSH key created',
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: isEditing ? 'Failed to update SSH key' : 'Failed to create SSH key',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            name: editing?.name ?? '',
            description: editing?.description ?? '',
            type: 'ed25519' as SshKeyType,
            publicKey: '',
            privateKey: '',
            shared: editing?.shared ?? false,
        },
        validators: {
            onSubmit: sshKeyFormSchema,
        },
        onSubmit: async ({ value }) => {
            await saveMutation.mutateAsync(value)
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{isEditing ? 'Edit SSH Key' : 'Add or Generate SSH Key'}</DialogTitle>
                    <DialogDescription>
                        {isEditing
                            ? 'Update the SSH key metadata, sharing settings, or provide new key material to rotate it.'
                            : 'Leave key fields blank to auto-generate a keypair, or paste an existing key.'}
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
                    <div className={isEditing ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 gap-3 sm:grid-cols-2'}>
                        <form.AppField name="name">
                            {(field) => <field.FormInput label="Key Name" placeholder="hetzner-production" />}
                        </form.AppField>

                        {!isEditing ? (
                            <form.AppField name="type">
                                {(field) => <field.FormSelect label="Generated Key Type" options={SSH_KEY_TYPE_OPTIONS} />}
                            </form.AppField>
                        ) : null}
                    </div>

                    <form.AppField name="description">
                        {(field) => <field.FormInput label="Description (optional)" placeholder="Production cluster nodes" />}
                    </form.AppField>

                    <form.AppField name="privateKey">
                        {(field) => (
                            <field.FormTextarea
                                label={isEditing ? 'New Private Key (optional)' : 'Private Key (optional)'}
                                rows={3}
                                placeholder={
                                    isEditing
                                        ? 'Leave blank to keep existing private key'
                                        : '-----BEGIN PRIVATE KEY-----\n... (leave blank to auto-generate)'
                                }
                            />
                        )}
                    </form.AppField>

                    <form.AppField name="publicKey">
                        {(field) => (
                            <field.FormTextarea
                                label={isEditing ? 'New Public Key (optional)' : 'Public Key (optional)'}
                                rows={3}
                                placeholder={
                                    isEditing
                                        ? 'Leave blank to keep existing public key'
                                        : 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI... (derived or generated automatically)'
                                }
                            />
                        )}
                    </form.AppField>

                    <form.AppField name="shared">
                        {(field) => <field.FormCheckbox label="Share this SSH key with all organization members" />}
                    </form.AppField>

                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label={isEditing ? 'Save Changes' : 'Save Key'} />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function SshKeysSettings() {
    const queryClient = useQueryClient()
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editing, setEditing] = useState<SshKey | null>(null)
    const [deleting, setDeleting] = useState<SshKey | null>(null)

    const { data: keyData, isLoading } = useQuery({
        queryKey: ['ssh-keys'],
        queryFn: sshKeysApi.list,
    })
    const keys = keyData?.data.data ?? []

    const removeMutation = useMutation({
        mutationFn: sshKeysApi.remove,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['ssh-keys'] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'SSH key deleted' })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to delete SSH key',
                description: error.message,
            })
        },
    })

    function openCreate() {
        setEditing(null)
        setDialogOpen(true)
    }

    function openEdit(key: SshKey) {
        setEditing(key)
        setDialogOpen(true)
    }

    return (
        <Card className="[--card-spacing:--spacing(6)]">
            <CardHeader>
                <CardTitle>SSH Keys</CardTitle>
                <CardDescription>Create and manage SSH keys to authenticate with your remote servers.</CardDescription>
                <CardAction>
                    <Button size="sm" onClick={openCreate}>
                        <Plus data-icon="inline-start" />
                        Add / Generate Key
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-4">
                {isLoading ? (
                    <div className="flex items-center justify-center py-8">
                        <Spinner />
                    </div>
                ) : keys.length === 0 ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <Key />
                            </EmptyMedia>
                            <EmptyTitle>No SSH keys configured</EmptyTitle>
                            <EmptyDescription>
                                Generate a new Ed25519 or RSA keypair or import an existing SSH key to authenticate with remote servers.
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                ) : (
                    keys.map((k) => (
                        <div
                            key={k.id}
                            className="border-border bg-muted/50 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
                        >
                            <div className="flex min-w-0 items-center gap-4">
                                <div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
                                    <Key size={16} />
                                </div>
                                <div className="flex min-w-0 flex-col gap-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-foreground text-sm font-semibold">{k.name}</p>
                                        <Badge variant="outline">{k.hasPrivateKey ? 'Keypair' : 'Public Only'}</Badge>
                                        {k.shared ? <Badge variant="secondary">Shared</Badge> : null}
                                    </div>
                                    <p className="text-muted-foreground truncate text-xs">
                                        <code className="font-mono">{k.fingerprint}</code>
                                        {k.description ? <> • {k.description}</> : null}, added {formatRelativeTime(k.createdAt)}
                                    </p>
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
                                {k.canManage ? (
                                    <>
                                        <Button variant="ghost" size="icon-xs" aria-label={`Edit ${k.name}`} onClick={() => openEdit(k)}>
                                            <Edit2 />
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon-xs"
                                            aria-label={`Delete ${k.name}`}
                                            onClick={() => setDeleting(k)}
                                        >
                                            <Trash />
                                        </Button>
                                    </>
                                ) : null}
                            </div>
                        </div>
                    ))
                )}
            </CardContent>

            <SshKeyFormDialog
                key={editing?.id ?? (dialogOpen ? 'new' : 'closed')}
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                editing={editing}
            />

            <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently remove the SSH key <code className="font-mono">{deleting?.fingerprint}</code> from
                            Shiplet. Servers relying on this key may no longer be accessible.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={removeMutation.isPending}
                            onClick={() => deleting && removeMutation.mutate(deleting.id)}
                        >
                            {removeMutation.isPending ? 'Deleting...' : 'Delete SSH Key'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    )
}

/* ------------------------------------------------------------------ */
/* S3 Backup Destinations                                              */
/* ------------------------------------------------------------------ */

const s3BackupBaseSchema = z.object({
    name: z.string().trim().min(1, 'Destination name is required').max(100),
    description: z.string().trim().max(500),
    provider: z.enum(['s3', 'r2', 'b2', 'minio', 'custom']),
    bucket: z.string().trim().min(1, 'Bucket name is required').max(255),
    region: z.string().trim().max(100),
    endpoint: z.string().trim().max(500),
    accessKeyId: z.string().trim().min(1, 'Access key ID is required').max(255),
    secretAccessKey: z.string(),
    shared: z.boolean(),
})

const validateEndpointByProvider = (values: { provider: S3BackupProvider; endpoint: string }, ctx: z.RefinementCtx) => {
    if (values.provider !== 's3' && !values.endpoint.trim()) {
        ctx.addIssue({
            code: 'custom',
            path: ['endpoint'],
            message: 'S3 endpoint URL is required for this provider',
        })
    }
}

const s3BackupFormSchema = s3BackupBaseSchema.superRefine(validateEndpointByProvider)

const createS3BackupFormSchema = s3BackupBaseSchema
    .extend({
        secretAccessKey: z.string().trim().min(1, 'Secret access key is required'),
    })
    .superRefine(validateEndpointByProvider)

function S3BackupFormDialog({
    open,
    onOpenChange,
    editing,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: S3Backup | null
}) {
    const queryClient = useQueryClient()
    const isEditing = editing !== null

    const saveMutation = useMutation({
        mutationFn: async (values: z.infer<typeof s3BackupBaseSchema>) => {
            const payload = {
                name: values.name.trim(),
                description: values.description.trim() || null,
                provider: values.provider,
                bucket: values.bucket.trim(),
                region: values.region.trim() || undefined,
                endpoint: values.endpoint.trim() || undefined,
                accessKeyId: values.accessKeyId.trim(),
                shared: values.shared,
            }

            if (isEditing) {
                return s3BackupsApi.update(editing.id, {
                    ...payload,
                    ...(values.secretAccessKey ? { secretAccessKey: values.secretAccessKey } : {}),
                })
            } else {
                return s3BackupsApi.create({
                    ...payload,
                    secretAccessKey: values.secretAccessKey,
                })
            }
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['s3-backups'] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: isEditing ? 'S3 backup destination updated' : 'S3 backup destination added',
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: isEditing ? 'Failed to update backup destination' : 'Failed to add backup destination',
                description: error.message,
            })
        },
    })

    const testMutation = useMutation({
        mutationFn: async (values: z.infer<typeof s3BackupBaseSchema>) => {
            if (isEditing && !values.secretAccessKey) {
                return s3BackupsApi.testSaved(editing.id)
            } else {
                return s3BackupsApi.test({
                    provider: values.provider,
                    bucket: values.bucket.trim(),
                    region: values.region.trim() || undefined,
                    endpoint: values.endpoint.trim() || undefined,
                    accessKeyId: values.accessKeyId.trim(),
                    secretAccessKey: values.secretAccessKey,
                })
            }
        },
        onSuccess: (response) => {
            toast.add({
                type: 'success',
                title: 'Bucket connection verified',
                description: `${response.data.data.message} (${response.data.data.latencyMs}ms)`,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Connection test failed',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            name: editing?.name ?? '',
            description: editing?.description ?? '',
            provider: editing?.provider ?? 's3',
            bucket: editing?.bucket ?? '',
            region: editing?.region ?? 'us-east-1',
            endpoint: editing?.endpoint ?? '',
            accessKeyId: editing?.accessKeyId ?? '',
            secretAccessKey: '',
            shared: editing?.shared ?? false,
        },
        validators: {
            onSubmit: isEditing ? s3BackupFormSchema : createS3BackupFormSchema,
        },
        onSubmit: async ({ value }) => {
            await saveMutation.mutateAsync(value)
        },
    })

    function handleProviderChange(nextProvider: S3BackupProvider) {
        const preset = S3_BACKUP_PROVIDER_OPTIONS.find((opt) => opt.value === nextProvider)
        if (preset) {
            form.setFieldValue('region', preset.defaultRegion)
        }
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{isEditing ? 'Edit S3 Backup Destination' : 'Add S3 Backup Destination'}</DialogTitle>
                    <DialogDescription>
                        Supports AWS S3, Cloudflare R2, Backblaze B2, MinIO, and custom S3-compatible storage.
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
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <form.AppField name="name">{(field) => <field.FormInput label="Name" placeholder="Production R2" />}</form.AppField>

                        <form.AppField name="provider" listeners={{ onChange: ({ value }) => handleProviderChange(value) }}>
                            {(field) => <field.FormSelect label="Provider" options={S3_BACKUP_PROVIDER_OPTIONS} />}
                        </form.AppField>
                    </div>

                    <form.AppField name="description">
                        {(field) => <field.FormInput label="Description (optional)" placeholder="Daily encrypted database backups" />}
                    </form.AppField>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <form.AppField name="bucket">
                            {(field) => <field.FormInput label="Bucket Name" placeholder="shiplet-db-backups" />}
                        </form.AppField>

                        <form.AppField name="region">{(field) => <field.FormInput label="Region" placeholder="us-east-1" />}</form.AppField>
                    </div>

                    <form.Subscribe selector={(state) => state.values.provider}>
                        {(currentProvider) => (
                            <form.AppField name="endpoint">
                                {(field) => (
                                    <field.FormInput
                                        label={currentProvider === 's3' ? 'S3 Endpoint URL (optional)' : 'S3 Endpoint URL'}
                                        placeholder={
                                            currentProvider === 's3'
                                                ? 'https://s3.us-east-1.amazonaws.com (auto)'
                                                : currentProvider === 'r2'
                                                  ? 'https://<account-id>.r2.cloudflarestorage.com'
                                                  : 'https://s3.example.com'
                                        }
                                    />
                                )}
                            </form.AppField>
                        )}
                    </form.Subscribe>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <form.AppField name="accessKeyId">
                            {(field) => <field.FormInput label="Access Key ID" placeholder="AKIA..." />}
                        </form.AppField>

                        <form.AppField name="secretAccessKey">
                            {(field) => (
                                <field.FormInput
                                    type="password"
                                    label={isEditing ? 'New Secret Access Key (optional)' : 'Secret Access Key'}
                                    placeholder={isEditing ? 'Leave blank to keep existing' : 'Enter secret key'}
                                />
                            )}
                        </form.AppField>
                    </div>

                    <form.AppField name="shared">
                        {(field) => <field.FormCheckbox label="Share this backup destination with all organization members" />}
                    </form.AppField>

                    <DialogFooter className="gap-2 sm:justify-between">
                        <form.Subscribe selector={(state) => state.values}>
                            {(values) => (
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={
                                        testMutation.isPending ||
                                        !values.bucket.trim() ||
                                        !values.accessKeyId.trim() ||
                                        (values.provider !== 's3' && !values.endpoint.trim()) ||
                                        (!isEditing && !values.secretAccessKey)
                                    }
                                    onClick={() => testMutation.mutate(values)}
                                >
                                    {testMutation.isPending ? <Spinner /> : 'Test Connection'}
                                </Button>
                            )}
                        </form.Subscribe>

                        <div className="flex items-center gap-2">
                            <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                                Cancel
                            </Button>
                            <form.AppForm>
                                <form.FormSubmit label={isEditing ? 'Save Changes' : 'Save Destination'} />
                            </form.AppForm>
                        </div>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function DestinationsSettings() {
    const queryClient = useQueryClient()
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editing, setEditing] = useState<S3Backup | null>(null)
    const [deleting, setDeleting] = useState<S3Backup | null>(null)

    const { data: destinationData, isLoading } = useQuery({
        queryKey: ['s3-backups'],
        queryFn: s3BackupsApi.list,
    })
    const destinations = destinationData?.data.data ?? []

    const testSavedMutation = useMutation({
        mutationFn: s3BackupsApi.testSaved,
        onSuccess: (response) => {
            toast.add({
                type: 'success',
                title: 'Bucket connection verified',
                description: `${response.data.data.message} (${response.data.data.latencyMs}ms)`,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Connection test failed',
                description: error.message,
            })
        },
    })

    const removeMutation = useMutation({
        mutationFn: s3BackupsApi.remove,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['s3-backups'] })
            setDeleting(null)
            toast.add({ type: 'info', title: 'Backup destination removed' })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to remove backup destination',
                description: error.message,
            })
        },
    })

    function openCreate() {
        setEditing(null)
        setDialogOpen(true)
    }

    function openEdit(destination: S3Backup) {
        setEditing(destination)
        setDialogOpen(true)
    }

    return (
        <Card className="[--card-spacing:--spacing(6)]">
            <CardHeader>
                <CardTitle>S3 Backup Destinations</CardTitle>
                <CardDescription>
                    Connect S3-compatible buckets like AWS S3, Cloudflare R2, Backblaze B2, or MinIO for automated backups.
                </CardDescription>
                <CardAction>
                    <Button size="sm" onClick={openCreate}>
                        <Plus data-icon="inline-start" />
                        Add S3 Bucket
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-4">
                {isLoading ? (
                    <div className="flex items-center justify-center py-8">
                        <Spinner />
                    </div>
                ) : destinations.length === 0 ? (
                    <Empty className="border">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <CloudStorage />
                            </EmptyMedia>
                            <EmptyTitle>No S3 backup destinations configured</EmptyTitle>
                            <EmptyDescription>
                                Connect AWS S3, Cloudflare R2, Backblaze B2, MinIO, or any S3-compatible bucket for automated backups.
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                ) : (
                    destinations.map((d) => (
                        <div
                            key={d.id}
                            className="border-border bg-muted/50 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
                        >
                            <div className="flex min-w-0 items-center gap-4">
                                <div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
                                    <CloudStorage size={16} />
                                </div>
                                <div className="flex min-w-0 flex-col gap-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-foreground text-sm font-semibold">{d.name}</p>
                                        <Badge variant="outline">{S3_BACKUP_PROVIDER_LABELS[d.provider]}</Badge>
                                        {d.shared ? <Badge variant="secondary">Shared</Badge> : null}
                                    </div>
                                    <p className="text-muted-foreground truncate text-xs">
                                        <code className="font-mono">
                                            s3://{d.bucket} ({d.region})
                                        </code>
                                        {d.description ? <> • {d.description}</> : null}, added {formatRelativeTime(d.createdAt)}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <Button
                                    variant="outline"
                                    size="xs"
                                    onClick={() => testSavedMutation.mutate(d.id)}
                                    disabled={testSavedMutation.isPending && testSavedMutation.variables === d.id}
                                >
                                    {testSavedMutation.isPending && testSavedMutation.variables === d.id ? (
                                        <Spinner />
                                    ) : (
                                        <>
                                            <ShieldCheck data-icon="inline-start" />
                                            Test Connection
                                        </>
                                    )}
                                </Button>
                                {d.canManage ? (
                                    <>
                                        <Button variant="ghost" size="icon-xs" aria-label={`Edit ${d.name}`} onClick={() => openEdit(d)}>
                                            <Edit2 />
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon-xs"
                                            aria-label={`Delete ${d.name}`}
                                            onClick={() => setDeleting(d)}
                                        >
                                            <Trash />
                                        </Button>
                                    </>
                                ) : null}
                            </div>
                        </div>
                    ))
                )}
            </CardContent>

            <S3BackupFormDialog
                key={editing?.id ?? (dialogOpen ? 'new' : 'closed')}
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                editing={editing}
            />

            <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently remove the saved S3 credentials for{' '}
                            <code className="font-mono">s3://{deleting?.bucket}</code> from Shiplet.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={removeMutation.isPending}
                            onClick={() => deleting && removeMutation.mutate(deleting.id)}
                        >
                            {removeMutation.isPending ? 'Deleting...' : 'Delete Destination'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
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
    const [type, setType] = useState<NotificationChannel['type']>('email')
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
        <Card className="[--card-spacing:--spacing(6)]">
            <CardHeader>
                <CardTitle>Notifications & Webhooks</CardTitle>
                <CardDescription>
                    Receive real-time alerts via Slack, Discord, Telegram, Email, or webhooks for deployment, backup, and server events.
                </CardDescription>
                <CardAction>
                    <Button size="sm" onClick={() => setOpen(true)}>
                        <Plus data-icon="inline-start" />
                        Add Channel
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="gap-4">
                {channels.map((ch) => (
                    <div
                        key={ch.id}
                        className="border-border bg-muted/50 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
                    >
                        <div className="flex items-center gap-4">
                            <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-lg">
                                <Bell size={16} />
                            </div>
                            <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-2">
                                    <p className="text-foreground text-sm font-semibold">{ch.name}</p>
                                    <Badge variant="outline" className="capitalize">
                                        {ch.type}
                                    </Badge>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                    {ch.events.map((ev) => (
                                        <Badge key={ev} variant="secondary" className="font-mono text-[10px]">
                                            {ev}
                                        </Badge>
                                    ))}
                                </div>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <Switch checked={ch.enabled} onCheckedChange={(enabled) => toggleMutation.mutate({ id: ch.id, enabled })} />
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
                        className="flex flex-col gap-4"
                    >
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
                                <Select value={type} onValueChange={(v) => v && setType(v)}>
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

                                required
                            />
                        </Field>
                        <Field>
                            <FieldLabel>Subscribed Events</FieldLabel>
                            <div className="grid gap-2 sm:grid-cols-2">
                                {ALL_EVENTS.map((ev) => (
                                    <label
                                        key={ev.value}
                                        className="border-border bg-muted/30 flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs"
                                    >
                                        <Checkbox checked={events.includes(ev.value)} onCheckedChange={() => toggleEvent(ev.value)} />
                                        <span>{ev.label}</span>
                                    </label>
                                ))}
                            </div>
                        </Field>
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
                    <CardTitle>Shiplet Instance & Demo Sandbox</CardTitle>
                    <CardDescription>Version v1.4.0, Traefik v3.2, Nixpacks v1.29, Mock REST adapter active</CardDescription>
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
