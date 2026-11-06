import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Toaster } from '@/components/ui/toast'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { createRootRoute, Link, Outlet } from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { Rocket2 } from 'reicon-react'

import '../styles.css'

export const Route = createRootRoute({
    component: RootComponent,
    notFoundComponent: NotFoundComponent,
})

function RootComponent() {
    return (
        <>
            <Outlet />
            <Toaster />
            <TanStackDevtools
                config={{
                    position: 'bottom-right',
                }}
                plugins={[
                    {
                        name: 'TanStack Router',
                        render: <TanStackRouterDevtoolsPanel />,
                    },
                ]}
            />
        </>
    )
}

function NotFoundComponent() {
    return (
        <div className="flex min-h-dvh items-center justify-center p-6">
            <Empty>
                <EmptyHeader>
                    <EmptyMedia variant="icon">
                        <Rocket2 />
                    </EmptyMedia>
                    <EmptyTitle>404 — Page Not Found</EmptyTitle>
                    <EmptyDescription>The route or resource you requested does not exist on this Shiplet instance.</EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                    <Button render={<Link to="/" />}>Back to Dashboard</Button>
                </EmptyContent>
            </Empty>
        </div>
    )
}
