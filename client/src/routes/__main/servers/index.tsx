import { PageHeader } from '@/components/layout/page-header'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/__main/servers/')({
    component: ServersRouteComponent,
})

function ServersRouteComponent() {
    return <PageHeader title="Servers" subtitle="Manage local and remote Docker nodes and monitor resources." />
}
