import { useAppForm } from '@/components/form/form-context'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { toast } from '@/components/ui/toast'
import type { CreateApplicationPayload, ErrorResponse, GitProvider } from '@/lib/api'
import { gitProvidersApi, registriesApi, servicesApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useSelector } from '@tanstack/react-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Box, Check, CpuBolt } from 'reicon-react'
import { z } from 'zod'

const BUILD_TOOL_OPTIONS = [
    {
        label: 'Railpack',
        description: 'Zero-config auto-detected build',
        value: 'railpack',
        icon: <CpuBolt className="text-primary size-4 shrink-0" />,
    },
    {
        label: 'Dockerfile',
        description: 'Build from repository Dockerfile',
        value: 'dockerfile',
        icon: <Box className="text-primary size-4 shrink-0" />,
    },
] as const

const REPLICA_OPTIONS = [
    { label: '1', value: '1' },
    { label: '2', value: '2' },
    { label: '3', value: '3' },
    { label: '4', value: '4' },
    { label: '5', value: '5' },
]

const emptyToUndefined = (value: string) => value.trim() || undefined

const createApplicationSchema = z.object({
    gitProviderId: z.string().min(1, 'Select a Git provider'),
    repository: z.string().trim().min(1, 'Select a repository'),
    branch: z.string().trim().min(1, 'Select a branch'),
    buildPath: z
        .string()
        .trim()
        .min(1, 'Build path is required')
        .refine((v) => !v.split('/').includes('..'), "Build path cannot contain '..'"),
    buildTool: z.enum(['railpack', 'dockerfile']),
    dockerfilePath: z
        .string()
        .trim()
        .min(1, 'Dockerfile path is required')
        .refine((v) => !v.split('/').includes('..'), "Dockerfile path cannot contain '..'"),
    registryId: z.string().min(1, 'Select a container registry'),
    name: z.string().trim().min(1, 'Service name is required').max(100, 'Max 100 characters'),
    port: z
        .string()
        .transform((v) => Number(v))
        .pipe(z.number().int().min(1, 'Min port 1').max(65535, 'Max port 65535')),
    replica: z
        .string()
        .transform((v) => Number(v))
        .pipe(z.number().int().min(1).max(16)),
    description: z.string().max(500).transform(emptyToUndefined),
})

function isProviderReady(provider: GitProvider): boolean {
    switch (provider.type) {
        case 'github':
            return Boolean(provider.github?.installed)
        case 'gitlab':
            return Boolean(provider.gitlab?.connected && !provider.gitlab.expired)
        default:
            return false
    }
}

export function CreateApplicationDialog({
    projectId,
    open,
    onOpenChange,
}: {
    projectId: string
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    const queryClient = useQueryClient()
    const navigate = useNavigate()

    const { data: providersData, isLoading: providersLoading } = useQuery({
        queryKey: ['git-providers'],
        queryFn: gitProvidersApi.list,
        enabled: open,
    })
    const readyProviders = (providersData?.data.data ?? []).filter(isProviderReady)

    const { data: registriesData, isLoading: registriesLoading } = useQuery({
        queryKey: ['registries'],
        queryFn: registriesApi.list,
        enabled: open,
    })
    const registries = registriesData?.data.data ?? []

    const createMutation = useMutation({
        mutationFn: (payload: CreateApplicationPayload) => servicesApi.createApplication(payload),
        onSuccess: async (response) => {
            const created = response.data.data
            await queryClient.invalidateQueries({ queryKey: ['services', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: 'Application created',
                description: response.data.message,
            })
            void navigate({
                to: '/projects/$projectId/$serviceId',
                params: { projectId, serviceId: created.id },
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to create application',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            gitProviderId: '',
            repository: '',
            branch: '',
            buildPath: '/',
            buildTool: 'railpack',
            dockerfilePath: 'Dockerfile',
            registryId: '',
            name: '',
            port: '3000',
            replica: '1',
            description: '',
        },
        validators: { onSubmit: createApplicationSchema },
        onSubmit: async ({ value }) => {
            const parsed = createApplicationSchema.parse(value)
            await createMutation.mutateAsync({
                projectId,
                name: parsed.name,
                description: parsed.description,
                gitProviderId: parsed.gitProviderId,
                registryId: parsed.registryId,
                repository: parsed.repository,
                branch: parsed.branch,
                buildPath: parsed.buildPath,
                buildTool: parsed.buildTool,
                dockerfilePath: parsed.dockerfilePath,
                port: parsed.port,
                autoDeploy: true,
                replica: parsed.replica,
            })
        },
    })

    const gitProviderId = useSelector(form.store, (state) => state.values.gitProviderId)
    const repository = useSelector(form.store, (state) => state.values.repository)
    const buildTool = useSelector(form.store, (state) => state.values.buildTool)

    const { data: reposData, isLoading: reposLoading } = useQuery({
        queryKey: ['git-repositories', gitProviderId],
        queryFn: () => gitProvidersApi.repositories(gitProviderId),
        enabled: open && Boolean(gitProviderId),
    })
    const repos = reposData?.data.data ?? []

    const { data: branchesData, isLoading: branchesLoading } = useQuery({
        queryKey: ['git-branches', gitProviderId, repository],
        queryFn: () => gitProvidersApi.branches(gitProviderId, repository),
        enabled: open && Boolean(gitProviderId) && Boolean(repository),
    })
    const branches = branchesData?.data.data ?? []

    const providerOptions = readyProviders.map((p) => ({
        label: p.name,
        value: p.id,
    }))

    const repoOptions = repos.map((r) => ({
        label: r.fullName,
        value: r.fullName,
    }))

    const branchOptions = branches.map((b) => ({
        label: b.name,
        value: b.name,
    }))

    const registryOptions = registries.map((r) => ({
        label: r.name,
        value: r.id,
    }))

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>Deploy Application</DialogTitle>
                    <DialogDescription>Build and deploy an application from Git into this project.</DialogDescription>
                </DialogHeader>

                {!providersLoading && readyProviders.length === 0 ? (
                    <div className="bg-muted/50 flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm">
                        <span className="text-muted-foreground">Connect a Git provider before deploying an application.</span>
                        <Button
                            variant="outline"
                            size="xs"
                            nativeButton={false}
                            render={
                                <Link to="/settings" onClick={() => onOpenChange(false)}>
                                    Settings
                                </Link>
                            }
                        />
                    </div>
                ) : null}

                {!registriesLoading && registries.length === 0 ? (
                    <div className="bg-muted/50 flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm">
                        <span className="text-muted-foreground">Connect an image registry before deploying an application.</span>
                        <Button
                            variant="outline"
                            size="xs"
                            nativeButton={false}
                            render={
                                <Link to="/settings" onClick={() => onOpenChange(false)}>
                                    Settings
                                </Link>
                            }
                        />
                    </div>
                ) : null}

                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <div className="grid gap-4 sm:grid-cols-2">
                        <form.AppField
                            name="gitProviderId"
                            listeners={{
                                onChange: () => {
                                    form.setFieldValue('repository', '')
                                    form.setFieldValue('branch', '')
                                },
                            }}
                        >
                            {(field) => (
                                <field.FormSelect
                                    label="Git Provider"
                                    options={providerOptions}
                                    placeholder={providerOptions.length === 0 ? 'No connected provider' : 'Select provider'}
                                    disabled={providerOptions.length === 0}
                                />
                            )}
                        </form.AppField>

                        <form.AppField
                            name="repository"
                            listeners={{
                                onChange: ({ value }) => {
                                    const matched = repos.find((r) => r.fullName === value)
                                    form.setFieldValue('branch', matched?.defaultBranch ?? '')
                                },
                            }}
                        >
                            {(field) => (
                                <field.FormSelect
                                    label="Repository"
                                    options={repoOptions}
                                    placeholder={
                                        !gitProviderId
                                            ? 'Choose provider first'
                                            : reposLoading
                                              ? 'Loading repositories...'
                                              : repoOptions.length === 0
                                                ? 'No repositories found'
                                                : 'Select repository'
                                    }
                                    disabled={!gitProviderId || reposLoading || repoOptions.length === 0}
                                />
                            )}
                        </form.AppField>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <form.AppField name="branch">
                            {(field) => (
                                <field.FormSelect
                                    label="Branch"
                                    options={branchOptions}
                                    placeholder={
                                        !repository
                                            ? 'Choose repository first'
                                            : branchesLoading
                                              ? 'Loading branches...'
                                              : branchOptions.length === 0
                                                ? 'No branches found'
                                                : 'Select branch'
                                    }
                                    disabled={!repository || branchesLoading || branchOptions.length === 0}
                                />
                            )}
                        </form.AppField>

                        <form.AppField name="buildPath">
                            {(field) => <field.FormInput label="Build Path" placeholder="/ (or /apps/web)" />}
                        </form.AppField>
                    </div>

                    <form.AppField name="buildTool">
                        {(field) => {
                            const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid
                            return (
                                <Field data-invalid={isInvalid}>
                                    <FieldLabel>Build Tool</FieldLabel>
                                    <div role="radiogroup" aria-label="Build Tool" className="grid grid-cols-2 gap-2">
                                        {BUILD_TOOL_OPTIONS.map((option) => {
                                            const selected = field.state.value === option.value
                                            return (
                                                <button
                                                    key={option.value}
                                                    type="button"
                                                    role="radio"
                                                    aria-checked={selected}
                                                    onClick={() => field.handleChange(option.value)}
                                                    className={cn(
                                                        'flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors outline-none',
                                                        'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-3',
                                                        selected
                                                            ? 'border-primary bg-primary/5 ring-primary/30 ring-1'
                                                            : 'border-border bg-card hover:bg-muted/50',
                                                    )}
                                                >
                                                    <div className="flex min-w-0 items-center gap-2.5">
                                                        <span
                                                            className={cn(
                                                                'flex size-8 shrink-0 items-center justify-center rounded-md border',
                                                                selected ? 'border-primary/30 bg-primary/10' : 'border-border bg-muted/50',
                                                            )}
                                                        >
                                                            {option.icon}
                                                        </span>
                                                        <div className="flex min-w-0 flex-col">
                                                            <span className="truncate text-sm font-medium">{option.label}</span>
                                                            <span className="text-muted-foreground text-xs">{option.description}</span>
                                                        </div>
                                                    </div>
                                                    {selected && (
                                                        <span className="bg-primary text-primary-foreground flex size-4 shrink-0 items-center justify-center rounded-full">
                                                            <Check className="size-2.5" />
                                                        </span>
                                                    )}
                                                </button>
                                            )
                                        })}
                                    </div>
                                    {isInvalid && <FieldError errors={field.state.meta.errors} />}
                                </Field>
                            )
                        }}
                    </form.AppField>

                    {buildTool === 'dockerfile' ? (
                        <form.AppField name="dockerfilePath">
                            {(field) => <field.FormInput label="Dockerfile Path" placeholder="Dockerfile" />}
                        </form.AppField>
                    ) : null}

                    <div className="grid gap-4 sm:grid-cols-2">
                        <form.AppField name="name">
                            {(field) => <field.FormInput label="Service Name" placeholder="e.g. web-api" />}
                        </form.AppField>

                        <form.AppField name="registryId">
                            {(field) => (
                                <field.FormSelect
                                    label="Container Registry"
                                    options={registryOptions}
                                    placeholder={registryOptions.length === 0 ? 'No registry configured' : 'Select registry'}
                                    disabled={registryOptions.length === 0}
                                />
                            )}
                        </form.AppField>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <form.AppField name="port">
                            {(field) => <field.FormInput type="number" label="Container Port" placeholder="3000" />}
                        </form.AppField>
                        <form.AppField name="replica">
                            {(field) => <field.FormSelect label="Replicas" options={REPLICA_OPTIONS} />}
                        </form.AppField>
                    </div>

                    <form.AppField name="description">
                        {(field) => <field.FormTextarea label="Description" placeholder="Optional notes about this application" />}
                    </form.AppField>

                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label="Build & Deploy" />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
