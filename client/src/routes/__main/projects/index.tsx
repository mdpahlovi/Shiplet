import { PageHeader } from '@/components/layout/page-header'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/__main/projects/')({
    component: ProjectsRouteComponent,
})

function ProjectsRouteComponent() {
    return <PageHeader title="Projects" subtitle="Group applications, databases and compose stacks." />
}
