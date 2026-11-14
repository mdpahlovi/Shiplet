import type { NavMenuItem } from '@/components/layout/sidebar-nav'
import { SidebarNav } from '@/components/layout/sidebar-nav'
import { SidebarSignOut } from '@/components/layout/sidebar-sign-out'
import { cn } from '@/lib/utils'
import { Link } from '@tanstack/react-router'

export function AppSidebar({ menu, className }: { menu: NavMenuItem[]; className?: string }) {
    return (
        <aside
            aria-label="Primary"
            className={cn(
                'bg-card sticky top-4 hidden h-[calc(100dvh-2rem)] w-24 shrink-0 flex-col items-center rounded-lg md:flex',
                className,
            )}
        >
            <Brand />
            <div className="flex flex-1 flex-col items-center p-4 pt-0">
                <SidebarNav menu={menu} />
                <SidebarSignOut />
            </div>
        </aside>
    )
}

function Brand() {
    return (
        <div className="flex h-18 items-center justify-center">
            <Link to="/" className="flex items-center">
                <img src="/logo-light.png" alt="Shiplet" className="dark:hidden" />
                <img src="/logo-dark.png" alt="Shiplet" className="hidden dark:block" />
            </Link>
        </div>
    )
}
