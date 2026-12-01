import { PageHeader } from '@/components/layout/page-header'
import { DatabaseView } from '@/components/services/database-view'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Skeleton } from '@/components/ui/skeleton'
import { projectsApi, servicesApi } from '@/lib/api'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'

export const Route = createFileRoute('/__main/projects/$projectId/$serviceId')({
    component: ServiceDetailPage,
})

function ServiceDetailPage() {
    const { projectId, serviceId } = Route.useParams()
    const navigate = useNavigate()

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

            <PageHeader title={service.name} subtitle={service.description || `Manage this ${service.kind} service.`} />

            {service.kind === 'database' ? (
                <DatabaseView service={service} onDeleted={() => void navigate({ to: '/projects/$projectId', params: { projectId } })} />
            ) : null}
        </>
    )
}
