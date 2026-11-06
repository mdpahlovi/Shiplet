import { PageHeader } from '@/components/layout/page-header'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/__main/templates')({
    component: TemplatesRouteComponent,
})

function TemplatesRouteComponent() {
    return <PageHeader title="Templates" subtitle="One-click open-source applications and stacks." />
}
