import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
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
        <TooltipProvider>
            <nav aria-label="Primary navigation" className="flex flex-1 flex-col items-center gap-3 overflow-y-auto py-1">
                {menu.map((item) => {
                    return (
                        <Tooltip key={item.title}>
                            <TooltipTrigger
                                render={
                                    <Link
                                        to={item.url}
                                        activeOptions={{ exact: item.url === '/' }}
                                        aria-label={item.title}
                                        className="group/nav-item flex items-center justify-center outline-none"
                                    >
                                        {({ isActive }) => (
                                            <span
                                                className={cn(
                                                    'flex size-10 items-center justify-center rounded-full transition-colors',
                                                    isActive
                                                        ? 'bg-primary text-primary-foreground shadow-xs'
                                                        : 'text-muted-foreground bg-muted hover:text-foreground',
                                                )}
                                            >
                                                {item.icon &&
                                                    createElement(item.icon, {
                                                        size: 16,
                                                        weight: isActive ? 'Filled' : 'Outline',
                                                    })}
                                            </span>
                                        )}
                                    </Link>
                                }
                            />
                            <TooltipContent side="right">{item.title}</TooltipContent>
                        </Tooltip>
                    )
                })}
            </nav>
        </TooltipProvider>
    )
}
