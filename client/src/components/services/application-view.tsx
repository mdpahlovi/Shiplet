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
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, GitProvider, Service } from '@/lib/api'
import { gitProvidersApi, registriesApi, servicesApi } from '@/lib/api'
import { formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useSelector } from '@tanstack/react-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Server } from 'lucide-react'
import { useState } from 'react'
import { Box, Check, CpuBolt, Trash } from 'reicon-react'
import { z } from 'zod'
import { DeploymentsPanel } from './deployments-panel'
import { ServiceLogs } from './logs/service-logs'
import { podStatusBadgeClass } from './logs/utils'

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
        .refine((v) => !v.split('/').includes('..'), "Build path cannot contain '..'"),
    buildTool: z.enum(['railpack', 'dockerfile']),
    dockerfilePath: z
        .string()
        .trim()
        .min(1, 'Dockerfile path is required')
        .refine((v) => !v.split('/').includes('..'), "Dockerfile path cannot contain '..'"),
    registryId: z.string().min(1, 'Select a container registry'),
    port: z
        .string()
        .transform((v) => Number(v))
        .pipe(z.number().int().min(1, 'Min port 1').max(65535, 'Max port 65535')),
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
        queryFn: () => servicesApi.getApplication(service.id),
    })
    const app = appData?.data.data

    const { data: providersData } = useQuery({
        queryKey: ['git-providers'],
        queryFn: gitProvidersApi.list,
    })
    const readyProviders = (providersData?.data.data ?? []).filter(isProviderReady)

    const { data: registriesData } = useQuery({
        queryKey: ['registries'],
        queryFn: registriesApi.list,
    })
    const registries = registriesData?.data.data ?? []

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

    const updateMutation = useMutation({
        mutationFn: async (values: z.infer<typeof updateApplicationSchema>) => {
            return await servicesApi.updateApplication(service.id, values)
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
            dockerfilePath: app?.dockerfilePath ?? 'Dockerfile',
            registryId: app?.registryId ?? '',
            port: String(app?.port ?? 3000),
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

    const registryOptions = registries.map((r) => ({
        label: r.name,
        value: r.id,
    }))

    return (
        <>
            <Tabs value={tab} onValueChange={onTabChange}>
                <TabsList>
                    <TabsTrigger value="general">General</TabsTrigger>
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
                                            {(field) => <field.FormInput label="Dockerfile Path" placeholder="Dockerfile" />}
                                        </form.AppField>
                                    ) : null}

                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <form.AppField name="registryId">
                                            {(field) => (
                                                <field.FormSelect
                                                    label="Container Registry"
                                                    options={registryOptions}
                                                    placeholder={
                                                        registryOptions.length === 0 ? 'No registry configured' : 'Select registry'
                                                    }
                                                    disabled={registryOptions.length === 0}
                                                />
                                            )}
                                        </form.AppField>

                                        <form.AppField name="port">
                                            {(field) => <field.FormInput type="number" label="Container Port" placeholder="3000" />}
                                        </form.AppField>
                                    </div>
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

                <TabsContent value="deployments">
                    <DeploymentsPanel serviceId={service.id} canManage={service.canManage} />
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
                                </div>
                            ) : resourcesError ? (
                                <div className="bg-muted flex items-center justify-between rounded-xl px-4 py-3">
                                    <p className="text-muted-foreground text-sm">Unable to load pods for this application.</p>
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
                                            No running or pending pods were found. Trigger a deployment to roll out this application.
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
