import { PageHeader } from '@/components/layout/page-header'
import { ApplicationView } from '@/components/services/application-view'
import { DatabaseView } from '@/components/services/database-view'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse } from '@/lib/api'
import { applicationsApi, projectsApi, servicesApi } from '@/lib/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Rocket } from 'lucide-react'
import { z } from 'zod'

const VALID_TABS = ['general', 'environment', 'domains', 'deployments', 'connection', 'instance', 'logs', 'backups', 'advanced'] as const
const APP_TABS = new Set<string>(['general', 'environment', 'domains', 'deployments', 'instance', 'logs', 'advanced'])
const DB_TABS = new Set<string>(['connection', 'instance', 'logs', 'backups', 'advanced'])

type ServiceTab = (typeof VALID_TABS)[number]

const serviceSearchSchema = z.object({
    tab: z.enum(VALID_TABS).optional().catch(undefined),
})

export const Route = createFileRoute('/__main/projects/$projectId/$serviceId')({
    validateSearch: serviceSearchSchema,
    component: ServiceDetailPage,
})

function ServiceDetailPage() {
    const { projectId, serviceId } = Route.useParams()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const queryClient = useQueryClient()

    const { data: projectData } = useQuery({
        queryKey: ['project', projectId],
        queryFn: () => projectsApi.get(projectId),
    })
    const project = projectData?.data.data

    const { data: serviceData, isLoading } = useQuery({
        queryKey: ['service', serviceId],
        queryFn: () => servicesApi.get(serviceId),
    })
    const service = serviceData?.data.data

    const defaultTab = service?.kind === 'application' ? 'general' : 'connection'
    const validTabs = service?.kind === 'application' ? APP_TABS : DB_TABS
    const tab = search.tab && validTabs.has(search.tab) ? search.tab : defaultTab

    function setTab(nextTab: string) {
        if (!validTabs.has(nextTab)) return
        void navigate({
            search: nextTab === defaultTab ? {} : { tab: nextTab as ServiceTab },
            replace: true,
        })
    }

    const deployMutation = useMutation({
        mutationFn: () => applicationsApi.deploy(serviceId),
        onSuccess: async (res) => {
            await queryClient.invalidateQueries({ queryKey: ['service-deployments', serviceId] })
            await queryClient.invalidateQueries({ queryKey: ['service-resource', serviceId] })
            setTab('deployments')
            toast.add({
                type: 'success',
                title: 'Deployment started',
                description: res.data.message,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to trigger deployment',
                description: error.message,
            })
        },
    })

    if (isLoading || !service) {
        return (
            <>
                <Skeleton className="h-5 w-48" />
                <div className="flex h-12 flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex flex-col gap-2">
                        <Skeleton className="h-5 w-32" />
                        <Skeleton className="h-3.5 w-64" />
                    </div>
                </div>
                <div className="flex flex-1 flex-col gap-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="flex-1" />
                </div>
            </>
        )
    }

    return (
        <>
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
                subtitle={service.description || `Manage this ${service.kind} service.`}
                actions={
                    service.kind === 'application' && service.canManage ? (
                        <Button onClick={() => deployMutation.mutate()} disabled={deployMutation.isPending}>
                            {deployMutation.isPending ? <Spinner data-icon="inline-start" /> : <Rocket data-icon="inline-start" />}
                            {deployMutation.isPending ? 'Deploying...' : 'Deploy'}
                        </Button>
                    ) : null
                }
            />

            {service.kind === 'application' ? (
                <ApplicationView
                    service={service}
                    onDeleted={() => void navigate({ to: '/projects/$projectId', params: { projectId } })}
                    tab={tab}
                    onTabChange={setTab}
                />
            ) : service.kind === 'database' ? (
                <DatabaseView
                    service={service}
                    onDeleted={() => void navigate({ to: '/projects/$projectId', params: { projectId } })}
                    tab={tab}
                    onTabChange={setTab}
                />
            ) : null}
        </>
    )
}
