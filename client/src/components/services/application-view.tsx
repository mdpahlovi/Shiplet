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
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, GitProvider, Service } from '@/lib/api'
import { applicationsApi, gitProvidersApi, servicesApi } from '@/lib/api'
import { DIRECTORY_PATH_PATTERN, FILE_PATH_PATTERN } from '@/lib/patterns'
import { cn } from '@/lib/utils'
import { useSelector } from '@tanstack/react-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Box, Check, CpuBolt, Trash } from 'reicon-react'
import { z } from 'zod'
import { DeploymentsPanel } from './deployments-panel'
import { DomainsPanel } from './domains-panel'
import { EnvPanel } from './env-panel'
import { InstancePanel } from './instance-panel'
import { ServiceLogs } from './logs/service-logs'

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

const updateApplicationSchema = z.object({
    gitProviderId: z.string().min(1, 'Select a Git provider'),
    repository: z.string().trim().min(1, 'Select a repository'),
    branch: z.string().trim().min(1, 'Select a branch'),
    buildPath: z
        .string()
        .trim()
        .min(1, 'Build path is required')
        .max(255, 'Max 255 characters')
        .regex(DIRECTORY_PATH_PATTERN, "Invalid build path. Must start with '/'"),
    buildTool: z.enum(['railpack', 'dockerfile']),
    dockerfilePath: z
        .string()
        .trim()
        .min(1, 'Dockerfile path is required')
        .max(255, 'Max 255 characters')
        .regex(FILE_PATH_PATTERN, "Invalid Dockerfile path. Must start with '/'"),
    autoDeploy: z.boolean(),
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

export function ApplicationView({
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

    const [deleteOpen, setDeleteOpen] = useState(false)

    const { data: appData, isLoading: appLoading } = useQuery({
        queryKey: ['service-application', service.id],
        queryFn: () => applicationsApi.get(service.id),
    })
    const app = appData?.data.data

    const { data: providersData } = useQuery({
        queryKey: ['git-providers'],
        queryFn: gitProvidersApi.list,
    })
    const readyProviders = (providersData?.data.data ?? []).filter(isProviderReady)

    const updateMutation = useMutation({
        mutationFn: async (values: z.infer<typeof updateApplicationSchema>) => {
            return await applicationsApi.update(service.id, values)
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['service', service.id] })
            await queryClient.invalidateQueries({ queryKey: ['service-application', service.id] })
            await queryClient.invalidateQueries({ queryKey: ['services', service.projectId] })
            toast.add({ type: 'success', title: 'Application configuration saved' })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to save configuration', description: error.message })
        },
    })

    const deleteMutation = useMutation({
        mutationFn: () => servicesApi.remove(service.id),
        onSuccess: async (res) => {
            await queryClient.invalidateQueries({ queryKey: ['services', service.projectId] })
            await queryClient.invalidateQueries({ queryKey: ['project', service.projectId] })
            await queryClient.invalidateQueries({ queryKey: ['projects'] })
            setDeleteOpen(false)
            toast.add({ type: 'info', title: 'Application deleted', description: res.data.message })
            onDeleted()
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to delete application', description: error.message })
        },
    })

    const form = useAppForm({
        defaultValues: {
            gitProviderId: app?.gitProviderId ?? '',
            repository: app?.repository ?? '',
            branch: app?.branch ?? 'main',
            buildPath: app?.buildPath ?? '/',
            buildTool: app?.buildTool ?? 'railpack',
            dockerfilePath: app?.dockerfilePath ?? '/Dockerfile',
            autoDeploy: app?.autoDeploy ?? true,
        },
        validators: { onSubmit: updateApplicationSchema },
        onSubmit: async ({ value }) => {
            await updateMutation.mutateAsync(updateApplicationSchema.parse(value))
        },
    })

    const gitProviderId = useSelector(form.store, (state) => state.values.gitProviderId)
    const repository = useSelector(form.store, (state) => state.values.repository)
    const buildTool = useSelector(form.store, (state) => state.values.buildTool)

    const { data: reposData, isLoading: reposLoading } = useQuery({
        queryKey: ['git-repositories', gitProviderId],
        queryFn: () => gitProvidersApi.repositories(gitProviderId),
        enabled: Boolean(gitProviderId),
    })
    const repos = reposData?.data.data ?? []

    const { data: branchesData, isLoading: branchesLoading } = useQuery({
        queryKey: ['git-branches', gitProviderId, repository],
        queryFn: () => gitProvidersApi.branches(gitProviderId, repository),
        enabled: Boolean(gitProviderId) && Boolean(repository),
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

    return (
        <>
            <Tabs value={tab} onValueChange={onTabChange}>
                <TabsList>
                    <TabsTrigger value="general">General</TabsTrigger>
                    <TabsTrigger value="environment">Environment</TabsTrigger>
                    <TabsTrigger value="domains">Domains</TabsTrigger>
                    <TabsTrigger value="deployments">Deployments</TabsTrigger>
                    <TabsTrigger value="instance">Instance</TabsTrigger>
                    <TabsTrigger value="logs">Logs</TabsTrigger>
                    <TabsTrigger value="advanced">Advanced</TabsTrigger>
                </TabsList>

                <TabsContent value="general">
                    {appLoading ? (
                        <Card>
                            <CardHeader>
                                <Skeleton className="h-5 w-44" />
                                <Skeleton className="h-4 w-72" />
                            </CardHeader>
                            <CardContent className="gap-4">
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <Skeleton className="h-14 w-full rounded-xl" />
                                    <Skeleton className="h-14 w-full rounded-xl" />
                                    <Skeleton className="h-14 w-full rounded-xl" />
                                    <Skeleton className="h-14 w-full rounded-xl" />
                                </div>
                                <Skeleton className="h-16 w-full rounded-xl" />
                            </CardContent>
                        </Card>
                    ) : (
                        <form
                            onSubmit={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                void form.handleSubmit()
                            }}
                            className="flex flex-col gap-4"
                        >
                            <Card>
                                <CardHeader>
                                    <CardTitle>Application Configuration</CardTitle>
                                    <CardDescription>
                                        Configure source repository, build pipeline, and runtime settings for{' '}
                                        <code className="font-mono">{service.releaseName}</code>.
                                    </CardDescription>
                                </CardHeader>
                                <CardContent className="gap-4">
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
                                                                                selected
                                                                                    ? 'border-primary/30 bg-primary/10'
                                                                                    : 'border-border bg-muted/50',
                                                                            )}
                                                                        >
                                                                            {option.icon}
                                                                        </span>
                                                                        <div className="flex min-w-0 flex-col">
                                                                            <span className="truncate text-sm font-medium">
                                                                                {option.label}
                                                                            </span>
                                                                            <span className="text-muted-foreground text-xs">
                                                                                {option.description}
                                                                            </span>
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
                                            {(field) => <field.FormInput label="Dockerfile Path" placeholder="/Dockerfile" />}
                                        </form.AppField>
                                    ) : null}
                                </CardContent>
                                {service.canManage ? (
                                    <CardFooter className="border-border justify-end border-t">
                                        <form.AppForm>
                                            <form.FormSubmit label="Save Configuration" />
                                        </form.AppForm>
                                    </CardFooter>
                                ) : null}
                            </Card>
                        </form>
                    )}
                </TabsContent>

                <TabsContent value="environment">
                    <EnvPanel serviceId={service.id} canManage={service.canManage} />
                </TabsContent>

                <TabsContent value="domains">
                    <DomainsPanel serviceId={service.id} canManage={service.canManage} />
                </TabsContent>

                <TabsContent value="deployments">
                    <DeploymentsPanel serviceId={service.id} canManage={service.canManage} />
                </TabsContent>

                <TabsContent value="instance">
                    <InstancePanel service={service} />
                </TabsContent>

                <TabsContent value="logs">
                    <ServiceLogs service={service} />
                </TabsContent>

                <TabsContent value="advanced">
                    {service.canManage ? (
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-destructive">Danger Zone</CardTitle>
                                <CardDescription>
                                    Deleting this application permanently destroys its Deployment, Service, credentials, and build jobs.
                                </CardDescription>
                                <CardAction>
                                    <Button variant="destructive" size="sm" className="my-1" onClick={() => setDeleteOpen(true)}>
                                        <Trash data-icon="inline-start" />
                                        Delete Application
                                    </Button>
                                </CardAction>
                            </CardHeader>
                        </Card>
                    ) : null}
                </TabsContent>
            </Tabs>

            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {service.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            All deployments, build history, and running instances for{' '}
                            <code className="font-mono">{service.releaseName}</code> will be permanently deleted.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() => deleteMutation.mutate()}
                            disabled={deleteMutation.isPending}
                        >
                            {deleteMutation.isPending ? 'Deleting...' : 'Delete Application'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
