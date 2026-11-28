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
            <div className="flex flex-col gap-4">
                <Skeleton className="h-6 w-64" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-96 w-full rounded-lg" />
            </div>
        )
    }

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

            <PageHeader title={service.name} subtitle={service.description || `Manage this ${service.kind} service.`} />

            {service.kind === 'database' ? (
                <DatabaseView service={service} onDeleted={() => void navigate({ to: '/projects/$projectId', params: { projectId } })} />
            ) : null}
        </div>
    )
}
