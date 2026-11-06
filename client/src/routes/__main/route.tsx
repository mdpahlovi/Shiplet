import { AppSidebar } from '@/components/layout/app-sidebar'
import { Header } from '@/components/layout/header'
import { isMockMode } from '@/lib/api'
import { auth, getSessionQuery, SessionKey } from '@/lib/auth'
import { DEMO_EMAIL, DEMO_PASSWORD } from '@/lib/mock'
import { MODULE_KEYS, MODULES } from '@/lib/module'
import { MODULE_ICONS } from '@/lib/module-icons'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/__main')({
    beforeLoad: async ({ location }) => {
        let session = await getSessionQuery().catch(() => null)
        // In mock mode, auto-establish a session on first visit if none exists yet so evaluation works out-of-the-box,
        // while explicit sign-out takes you to /signin cleanly.
        if (!session?.user && isMockMode && typeof sessionStorage !== 'undefined' && !sessionStorage.getItem('shiplet:signed-out')) {
            await auth.signIn.email({ email: DEMO_EMAIL, password: DEMO_PASSWORD })
            session = await getSessionQuery().catch(() => null)
        }
        if (!session?.user) {
            throw redirect({
                to: '/signin',
                search: { next: location.href },
            })
        }
        return { user: session.user }
    },
    component: RouteComponent,
})

function RouteComponent() {
    const context = Route.useRouteContext()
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
            <div className="ml-4 flex min-w-0 flex-1 flex-col gap-4">
                <Header user={user} />
                <main className="flex w-full min-w-0 flex-1 flex-col gap-4">
                    <Outlet />
                </main>
            </div>
        </div>
    )
}
