import { AppSidebar } from '@/components/layout/app-sidebar'
import { CommandPalette } from '@/components/layout/command-palette'
import { Header } from '@/components/layout/header'
import { auth, getSessionQuery, SessionKey } from '@/lib/auth'
import { MODULE_KEYS, MODULES } from '@/lib/module'
import { MODULE_ICONS } from '@/lib/module-icons'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { useState } from 'react'

export const Route = createFileRoute('/__main')({
    beforeLoad: async ({ location }) => {
        const session = await getSessionQuery().catch(() => null)

        if (!session?.user) {
            throw redirect({
                to: '/signin',
                search: { next: location.href },
            })
        }
        if (!session.user.emailVerified) {
            throw redirect({
                to: '/verification',
                search: { user: session.user.email, type: 'signup' },
            })
        }

        return { user: session.user }
    },
    component: RouteComponent,
})

function RouteComponent() {
    const context = Route.useRouteContext()
    const [paletteOpen, setPaletteOpen] = useState(false)

    const { data: session } = useQuery({
        queryKey: SessionKey,
        queryFn: async () => {
            const { data } = await auth.getSession()
            return data
        },
    })

    const user = session?.user ?? context.user

    const menu = MODULE_KEYS.map((key) => ({
        title: MODULES[key].title,
        url: MODULES[key].path,
        icon: MODULE_ICONS[key],
    }))

    return (
        <div className="flex min-h-dvh w-full p-4">
            <AppSidebar menu={menu} />
            <div className="flex min-w-0 flex-1 flex-col gap-4 md:ml-4">
                <Header user={user} onOpenCommandPalette={() => setPaletteOpen(true)} />
                <main className="flex w-full min-w-0 flex-1 flex-col gap-4">
                    <Outlet />
                </main>
            </div>
            <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
        </div>
    )
}
