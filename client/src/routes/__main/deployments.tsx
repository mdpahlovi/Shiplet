import { PageHeader } from '@/components/layout/page-header'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/__main/deployments')({
    component: DeploymentsRouteComponent,
})

function DeploymentsRouteComponent() {
    return <PageHeader title="Deployments" subtitle="Real-time deployment history and build logs across all services." />
}
