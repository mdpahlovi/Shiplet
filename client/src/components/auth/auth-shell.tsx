import type { ReactNode } from 'react'
import { useState } from 'react'
import { CheckCircle, CloudCheck, CpuBolt, Database, Rocket2, Server, ShieldCheck } from 'reicon-react'

type AuthShellProps = {
    children: ReactNode
    title: string
    subtitle?: ReactNode
    footer?: ReactNode
    image?: string
    imageAlt?: string
}

export function AuthShell({ children, title, subtitle, footer, image, imageAlt = '' }: AuthShellProps) {
    const [imgError, setImgError] = useState(false)

    return (
        <div className="bg-card flex min-h-screen flex-col lg:flex-row">
            {/* Brand showcase panel - desktop only */}
            <aside className="hidden lg:block lg:w-1/2">
                <div className="bg-muted/60 border-border relative m-3 flex h-[calc(100vh-1.5rem)] flex-col justify-between overflow-hidden rounded-2xl border p-10">
                    {image && !imgError ? (
                        <img
                            src={image}
                            alt={imageAlt}
                            onError={() => setImgError(true)}
                            className="absolute inset-0 h-full w-full object-cover opacity-15"
                        />
                    ) : null}

                    <div className="relative z-10 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <img src="/logo-light.png" alt="Shiplet" className="h-9 w-auto dark:hidden" />
                            <img src="/logo-dark.png" alt="Shiplet" className="hidden h-9 w-auto dark:block" />
                            <div>
                                <p className="text-foreground text-lg font-bold tracking-tight">Shiplet</p>
                                <p className="text-muted-foreground text-xs">Self-Hosted Deployment Platform</p>
                            </div>
                        </div>
                        <span className="bg-primary/10 text-primary rounded-full px-3 py-1 text-xs font-medium">Open Source PaaS</span>
                    </div>

                    <div className="relative z-10 my-auto flex flex-col gap-6">
                        <div className="flex flex-col gap-2">
                            <h2 className="text-foreground text-3xl leading-tight font-bold tracking-tight">
                                Deploy apps, databases & Docker stacks on your own servers.
                            </h2>
                            <p className="text-muted-foreground text-sm leading-relaxed">
                                Full control of your infrastructure with zero vendor lock-in. Automatic HTTPS via Traefik, Nixpacks &
                                Dockerfile builds, managed database backups, and multi-server orchestration.
                            </p>
                        </div>

                        <div className="bg-card/90 border-border flex flex-col gap-3 rounded-xl border p-4 shadow-xs backdrop-blur-xs">
                            <div className="flex items-center justify-between border-b pb-2.5">
                                <div className="flex items-center gap-2">
                                    <span className="bg-success size-2.5 rounded-full" />
                                    <span className="text-foreground font-mono text-xs font-semibold">hetzner-fsn1 · 49.12.88.201</span>
                                </div>
                                <span className="text-muted-foreground font-mono text-xs">Docker 27.3 · Traefik v3</span>
                            </div>

                            <div className="grid grid-cols-3 gap-2.5">
                                <div className="bg-muted/60 flex items-center gap-2.5 rounded-lg p-2.5">
                                    <div className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-md">
                                        <Rocket2 size={16} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-foreground truncate text-xs font-semibold">acme-web</p>
                                        <p className="text-success flex items-center gap-1 text-[11px]">
                                            <CheckCircle size={11} /> Running
                                        </p>
                                    </div>
                                </div>

                                <div className="bg-muted/60 flex items-center gap-2.5 rounded-lg p-2.5">
                                    <div className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-md">
                                        <Database size={16} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-foreground truncate text-xs font-semibold">postgres-16</p>
                                        <p className="text-success flex items-center gap-1 text-[11px]">
                                            <CheckCircle size={11} /> Healthy
                                        </p>
                                    </div>
                                </div>

                                <div className="bg-muted/60 flex items-center gap-2.5 rounded-lg p-2.5">
                                    <div className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-md">
                                        <Server size={16} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-foreground truncate text-xs font-semibold">redis-cache</p>
                                        <p className="text-success flex items-center gap-1 text-[11px]">
                                            <CheckCircle size={11} /> 6379/tcp
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-3 gap-3 pt-1">
                            <div className="flex items-center gap-2 text-xs">
                                <CloudCheck size={16} className="text-primary shrink-0" />
                                <span className="text-muted-foreground">Zero-config Let&apos;s Encrypt SSL</span>
                            </div>
                            <div className="flex items-center gap-2 text-xs">
                                <CpuBolt size={16} className="text-primary shrink-0" />
                                <span className="text-muted-foreground">Git push & webhook deploys</span>
                            </div>
                            <div className="flex items-center gap-2 text-xs">
                                <ShieldCheck size={16} className="text-primary shrink-0" />
                                <span className="text-muted-foreground">Automated S3/R2 backups</span>
                            </div>
                        </div>
                    </div>

                    <div className="text-muted-foreground relative z-10 flex items-center justify-between text-xs">
                        <span>Shiplet Engine v1.4 · Self-hosted</span>
                        <span>Built for developers & teams</span>
                    </div>
                </div>
            </aside>

            {/* Form panel */}
            <main className="flex flex-1 items-center justify-center px-6 py-8 sm:px-8 lg:px-16">
                <div className="w-full max-w-md">
                    <div className="mb-8 flex flex-col gap-2 text-center">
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
