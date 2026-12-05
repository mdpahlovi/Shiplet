import { PageHeader } from '@/components/layout/page-header'
import { ApplicationView } from '@/components/services/application-view'
import { DatabaseView } from '@/components/services/database-view'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse } from '@/lib/api'
import { projectsApi, servicesApi } from '@/lib/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Rocket } from 'lucide-react'
import { useState } from 'react'

export const Route = createFileRoute('/__main/projects/$projectId/$serviceId')({
    component: ServiceDetailPage,
})

function ServiceDetailPage() {
    const { projectId, serviceId } = Route.useParams()
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const [appTab, setAppTab] = useState('general')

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

    const deployMutation = useMutation({
        mutationFn: () => servicesApi.deploy(serviceId),
        onSuccess: async (res) => {
            await queryClient.invalidateQueries({ queryKey: ['service-deployments', serviceId] })
            await queryClient.invalidateQueries({ queryKey: ['service-resource', serviceId] })
            setAppTab('deployments')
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
                    tab={appTab}
                    onTabChange={setAppTab}
                />
            ) : service.kind === 'database' ? (
                <DatabaseView service={service} onDeleted={() => void navigate({ to: '/projects/$projectId', params: { projectId } })} />
            ) : null}
        </>
    )
}
