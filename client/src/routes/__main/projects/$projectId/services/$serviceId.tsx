import { PageHeader } from '@/components/layout/page-header'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/__main/projects/$projectId/services/$serviceId')({
    component: ServiceDetailPlaceholder,
})

function ServiceDetailPlaceholder() {
    const { serviceId } = Route.useParams()
    return <PageHeader title="Service" subtitle={`Service ${serviceId}`} />
}
