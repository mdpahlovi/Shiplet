import type { ReactNode } from 'react'

type AuthShellProps = {
    children: ReactNode
    title: string
    subtitle?: ReactNode
    footer?: ReactNode
    image: string
    imageAlt?: string
}

export function AuthShell({ children, title, subtitle, footer, image, imageAlt = '' }: AuthShellProps) {
    return (
        <div className="bg-card flex min-h-screen flex-col lg:flex-row">
            {/* Image panel — desktop only */}
            <aside className="hidden lg:block lg:w-1/2">
                <div className="m-3 h-[calc(100vh-1.5rem)] overflow-hidden rounded-lg">
                    <img src={image} alt={imageAlt} className="h-full w-full object-cover" />
                </div>
            </aside>

            {/* Form panel */}
            <main className="flex flex-1 items-center justify-center px-6 py-8 sm:px-8 lg:px-16">
                <div className="w-full max-w-md">
                    <div className="mb-8 space-y-2 text-center">
                        <h1 className="text-foreground font-heading text-3xl font-bold tracking-tight">{title}</h1>
                        {subtitle ? <p className="text-muted-foreground text-sm leading-relaxed">{subtitle}</p> : null}
                    </div>

                    {children}

                    {footer ? <div className="text-muted-foreground mt-8 text-center text-sm">{footer}</div> : null}
                </div>
            </main>
        </div>
    )
}
