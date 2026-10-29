import { ThemeToggle } from '@/components/layout/theme-toggle'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import type { Session } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { Search } from 'reicon-react'

type HeaderProps = {
    user: Session['user']
    className?: string
}

export function Header({ user, className }: HeaderProps) {
    const initials = user.name
        .split(' ')
        .map((part) => part.charAt(0))
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase()

    return (
        <header className={cn('bg-card sticky top-4 z-20 flex items-center justify-between gap-6 rounded-lg p-4', className)}>
            <label className="relative max-w-lg flex-1">
                <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2" />
                <Input type="search" placeholder="Search Task..." className="pl-10" aria-label="Search tasks" />
            </label>

            <div className="flex items-center gap-4">
                <ThemeToggle variant="muted" size="icon" />

                <div className="flex items-center gap-3">
                    <Avatar className="size-10">
                        <AvatarImage src={user.image ?? '/placeholder.jpg'} alt={user.name} />
                        <AvatarFallback>{initials}</AvatarFallback>
                    </Avatar>
                    <div className="hidden sm:block">
                        <p className="text-foreground leading-tight font-semibold">{user.name}</p>
                        <p className="text-muted-foreground text-sm leading-tight">{user.email}</p>
                    </div>
                </div>
            </div>
        </header>
    )
}
