import { AppSidebar } from '@/components/layout/app-sidebar'
import { Header } from '@/components/layout/header'
import { MODULE_KEYS, MODULES } from '@/lib/module'
import { MODULE_ICONS } from '@/lib/module-icons'
import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/__main')({
    component: RouteComponent,
})

function RouteComponent() {
    const user = {
        id: '123',
        name: 'Sarah Jessie',
        email: 'Sarah@gmail.com',
        emailVerified: true,
        image: '',
        role: '',
        banned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
    }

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
