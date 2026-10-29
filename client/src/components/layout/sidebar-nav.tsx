import { cn } from '@/lib/utils'
import { Link } from '@tanstack/react-router'
import { createElement } from 'react'
import type { IconComponent } from 'reicon-react'

export type NavMenuItem = {
    title: string
    url: string
    icon?: IconComponent
}

export function SidebarNav({ menu }: { menu: NavMenuItem[] }) {
    return (
        <nav aria-label="Primary navigation" className="flex flex-1 flex-col items-center gap-4 overflow-y-auto">
            {menu.map((item) => {
                return (
                    <Link key={item.title} to={item.url} title={item.title} className="group/nav-item flex items-center justify-center">
                        {({ isActive }) => (
                            <span
                                className={cn(
                                    'flex size-10 items-center justify-center rounded-full transition-colors',
                                    isActive ? 'bg-primary text-primary-foreground' : 'text-muted-foreground bg-muted',
                                )}
                            >
                                {item.icon && createElement(item.icon, { size: 16, weight: isActive ? 'Filled' : 'Outline' })}
                            </span>
                        )}
                    </Link>
                )
            })}
        </nav>
    )
}
