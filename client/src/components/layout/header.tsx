import { ThemeToggle } from '@/components/layout/theme-toggle'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { resolveImage } from '@/lib/api'
import { auth, SessionKey, SessionQuery } from '@/lib/auth'
import { queryClient } from '@/lib/query-client'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Folder2, Grid2, Logout6, Rocket2, Search, Server, Setting2 } from 'reicon-react'

type HeaderProps = {
    onOpenCommandPalette: () => void
}

export function Header({ onOpenCommandPalette }: HeaderProps) {
    const { data } = useQuery(SessionQuery())

    const navigate = useNavigate()
    const initials = data?.user.name
        .split(' ')
        .map((part: string) => part.charAt(0))
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase()

    async function handleSignOut() {
        await auth.signOut(
            {},
            {
                onSuccess: () => {
                    queryClient.setQueryData(SessionKey, null)
                    toast.add({ type: 'info', title: 'Signed out' })
                    navigate({ to: '/signin' })
                },
            },
        )
    }

    return (
        <header className="bg-card sticky top-4 z-20 flex items-center justify-between gap-4 rounded-lg p-4">
            <div className="relative max-w-lg flex-1">
                <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2" />
                <Input
                    type="search"
                    readOnly={Boolean(onOpenCommandPalette)}
                    onClick={onOpenCommandPalette}
                    placeholder="Jump to project, service, server or template..."
                    className="cursor-pointer pr-14 pl-10"
                    aria-label="Search Shiplet"
                />
                <kbd className="bg-background text-muted-foreground pointer-events-none absolute top-1/2 right-3 inline-flex -translate-y-1/2 items-center gap-0.5 rounded-md border px-1.5 pt-1 pb-0.5 font-mono">
                    <span className="text-[10px] leading-none">⌘</span>
                    <span className="text-sm leading-none">K</span>
                </kbd>
            </div>

            <div className="flex items-center gap-3">
                <ThemeToggle variant="muted" size="icon" />

                <DropdownMenu>
                    <DropdownMenuTrigger className="flex items-center gap-3">
                        <Avatar className="size-10">
                            <AvatarImage src={resolveImage(data?.user.image)} alt={data?.user.name} />
                            <AvatarFallback className="bg-primary text-primary-foreground font-semibold">{initials}</AvatarFallback>
                        </Avatar>
                        <div className="hidden text-left sm:block">
                            <p className="text-foreground leading-tight font-semibold">{data?.user.name}</p>
                            <p className="text-muted-foreground text-xs leading-tight">{data?.user.email}</p>
                        </div>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuGroup>
                            <DropdownMenuLabel className="font-normal">
                                <div className="flex flex-col gap-0.5">
                                    <p className="text-foreground text-sm font-semibold">{data?.user.name}</p>
                                    <p className="text-muted-foreground truncate text-xs">{data?.user.email}</p>
                                </div>
                            </DropdownMenuLabel>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                            <DropdownMenuItem render={<Link to="/projects" />}>
                                <Folder2 />
                                Projects
                            </DropdownMenuItem>
                            <DropdownMenuItem render={<Link to="/deployments" />}>
                                <Rocket2 />
                                Deployments
                            </DropdownMenuItem>
                            <DropdownMenuItem render={<Link to="/servers" />}>
                                <Server />
                                Servers
                            </DropdownMenuItem>
                            <DropdownMenuItem render={<Link to="/templates" />}>
                                <Grid2 />
                                Templates
                            </DropdownMenuItem>
                            <DropdownMenuItem render={<Link to="/settings" />}>
                                <Setting2 />
                                Settings
                            </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                            <DropdownMenuItem variant="destructive" onClick={handleSignOut}>
                                <Logout6 />
                                Sign out
                            </DropdownMenuItem>
                        </DropdownMenuGroup>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </header>
    )
}
