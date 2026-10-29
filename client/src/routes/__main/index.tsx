import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/__main/')({
    component: RouteComponent,
})

function RouteComponent() {
    return <div>Hello "/__main/"!</div>
}
