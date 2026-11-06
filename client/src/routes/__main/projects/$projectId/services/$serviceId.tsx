import { PageHeader } from '@/components/layout/page-header'
import { ApplicationView } from '@/components/services/application-view'
import { ComposeView } from '@/components/services/compose-view'
import { DatabaseView } from '@/components/services/database-view'
import { ServiceStatusBadge } from '@/components/shared/status-badge'
import { Badge } from '@/components/ui/badge'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowUpRight, Play, Refresh, Rocket2, Server, Stop } from 'reicon-react'

export const Route = createFileRoute('/__main/projects/$projectId/services/$serviceId')({
    component: ServiceDetailPage,
})

function ServiceDetailPage() {
    const { projectId, serviceId } = Route.useParams()
    const navigate = useNavigate()
    const queryClient = useQueryClient()

    const { data: project } = useQuery({
        queryKey: ['project', projectId],
        queryFn: () => api.projects.get(projectId),
    })

    const { data: service, isLoading } = useQuery({
        queryKey: ['service', serviceId],
        queryFn: () => api.services.get(serviceId),
        refetchInterval: 2000,
    })

    const { data: servers } = useQuery({
        queryKey: ['servers'],
        queryFn: () => api.servers.list(),
    })

    const actionMutation = useMutation({
        mutationFn: async (action: 'deploy' | 'start' | 'stop' | 'restart') => {
            if (action === 'deploy') return api.services.deploy(serviceId)
            if (action === 'start') return api.services.start(serviceId)
            if (action === 'stop') return api.services.stop(serviceId)
            return api.services.restart(serviceId)
        },
        onSuccess: async (_, action) => {
            await queryClient.invalidateQueries({ queryKey: ['service', serviceId] })
            await queryClient.invalidateQueries({ queryKey: ['service-deployments', serviceId] })
            await queryClient.invalidateQueries({ queryKey: ['project', projectId] })
            toast.add({
                type: 'success',
                title:
                    action === 'deploy'
                        ? 'Deployment queued'
                        : action === 'stop'
                          ? 'Service stopped'
                          : action === 'restart'
                            ? 'Service restarted'
                            : 'Service started',
            })
        },
        onError: (err: { message?: string }) => {
            toast.add({ type: 'error', title: err.message || 'Action failed' })
        },
    })

    if (isLoading || !service) {
        return (
            <div className="flex flex-col gap-4">
                <Skeleton className="h-6 w-64" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-96 w-full rounded-lg" />
            </div>
        )
    }

    const targetServer = (servers ?? []).find((s) => s.id === service.serverId)
    const primaryDomain = service.kind !== 'database' ? service.domains[0] : undefined

    return (
        <div className="flex flex-col gap-4">
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink render={<Link to="/projects" />}>Projects</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbLink render={<Link to="/projects/$projectId" params={{ projectId }} />}>
                            {project?.name ?? 'Project'}
                        </BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage>{service.name}</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            <PageHeader
                title={service.name}
                subtitle={`${service.appName} · ${service.description || `${service.kind} service`}`}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <ServiceStatusBadge status={service.status} />
                        {targetServer ? (
                            <Badge variant="outline">
                                <Server />
                                {targetServer.name}
                            </Badge>
                        ) : null}

                        {primaryDomain ? (
                            <Button
                                variant="outline"
                                size="sm"
                                render={
                                    <a
                                        href={`${primaryDomain.https ? 'https' : 'http'}://${primaryDomain.host}`}
                                        target="_blank"
                                        rel="noreferrer"
                                    />
                                }
                            >
                                Visit
                                <ArrowUpRight data-icon="inline-end" />
                            </Button>
                        ) : null}

                        {service.status === 'running' ? (
                            <>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => actionMutation.mutate('restart')}
                                    disabled={actionMutation.isPending}
                                >
                                    <Refresh data-icon="inline-start" />
                                    Restart
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => actionMutation.mutate('stop')}
                                    disabled={actionMutation.isPending}
                                >
                                    <Stop data-icon="inline-start" />
                                    Stop
                                </Button>
                            </>
                        ) : service.lastDeployedAt ? (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => actionMutation.mutate('start')}
                                disabled={actionMutation.isPending}
                            >
                                <Play data-icon="inline-start" />
                                Start
                            </Button>
                        ) : null}

                        <Button
                            size="sm"
                            onClick={() => actionMutation.mutate('deploy')}
                            disabled={service.status === 'deploying' || actionMutation.isPending}
                        >
                            <Rocket2 data-icon="inline-start" />
                            {service.status === 'deploying' ? 'Deploying...' : 'Deploy'}
                        </Button>
                    </div>
                }
            />

            {service.kind === 'application' ? (
                <ApplicationView
                    service={service}
                    projectEnv={project?.env}
                    serverIp={targetServer?.ip}
                    onDeploy={() => actionMutation.mutate('deploy')}
                    isDeploying={service.status === 'deploying' || actionMutation.isPending}
                    onDeleted={() => void navigate({ to: '/projects/$projectId', params: { projectId } })}
                />
            ) : service.kind === 'database' ? (
                <DatabaseView
                    service={service}
                    serverIp={targetServer?.ip}
                    onDeleted={() => void navigate({ to: '/projects/$projectId', params: { projectId } })}
                />
            ) : (
                <ComposeView
                    service={service}
                    projectEnv={project?.env}
                    serverIp={targetServer?.ip}
                    onDeploy={() => actionMutation.mutate('deploy')}
                    isDeploying={service.status === 'deploying' || actionMutation.isPending}
                    onDeleted={() => void navigate({ to: '/projects/$projectId', params: { projectId } })}
                />
            )}
        </div>
    )
}
