import { AuthShell } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { toast } from '@/components/ui/toast'
import { auth, getSessionQuery } from '@/lib/auth'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useEffect, useState, useTransition } from 'react'
import { ArrowLeft, Envelope } from 'reicon-react'
import { z } from 'zod'

const RESEND_COOLDOWN_SECONDS = 60

function cooldownKey(email: string, type: 'signup' | 'reset') {
    return `Shiplet:resend:${type}:${email}`
}

const verificationSearchSchema = z.object({
    user: z.email(),
    type: z.enum(['signup', 'reset']),
})

export const Route = createFileRoute('/__auth/verification')({
    validateSearch: verificationSearchSchema,
    beforeLoad: async () => {
        const session = await getSessionQuery().catch(() => null)

        if (!session?.user) {
            throw redirect({ to: '/signin' })
        }
        if (session.user.emailVerified) {
            throw redirect({ to: '/' })
        }
    },
    component: VerificationPage,
})

function VerificationPage() {
    const { user, type } = Route.useSearch()
    const [isPending, startTransition] = useTransition()
    const [countdown, setCountdown] = useState(0)

    const isCoolingDown = countdown > 0

    useEffect(() => {
        const key = cooldownKey(user, type)
        const expiresAt = Number(sessionStorage.getItem(key))
        if (Number.isFinite(expiresAt) && expiresAt > Date.now()) {
            setCountdown(Math.ceil((expiresAt - Date.now()) / 1000))
        } else if (expiresAt) {
            sessionStorage.removeItem(key)
        }
    }, [user, type])

    useEffect(() => {
        if (countdown <= 0) return
        const timer = setTimeout(() => setCountdown((value) => value - 1), 1000)
        return () => clearTimeout(timer)
    }, [countdown])

    function startCooldown() {
        setCountdown(RESEND_COOLDOWN_SECONDS)
        sessionStorage.setItem(cooldownKey(user, type), String(Date.now() + RESEND_COOLDOWN_SECONDS * 1000))
    }

    function handleResendEmail() {
        if (isCoolingDown || isPending) return
        startTransition(async () => {
            const onSuccess = () => {
                toast.add({
                    type: 'success',
                    title: 'Email sent',
                    description: `A new ${type === 'reset' ? 'password reset' : 'verification'} link sent to ${user}.`,
                })
                startCooldown()
            }

            if (type === 'reset') {
                await auth.requestPasswordReset(
                    {
                        email: user,
                        redirectTo: `${window.location.origin}/reset-password`,
                    },
                    { onSuccess },
                )
            } else {
                await auth.sendVerificationEmail(
                    {
                        email: user,
                        callbackURL: `${window.location.origin}/`,
                    },
                    { onSuccess },
                )
            }
        })
    }

    return (
        <AuthShell
            title="Check your email"
            subtitle={
                <>
                    We&apos;ve sent a {type === 'reset' ? 'password reset' : 'verification'} link to{' '}
                    <span className="text-foreground font-medium">{user}</span>
                </>
            }
            footer={
                <Link
                    to="/signin"
                    className="text-foreground inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline"
                >
                    <ArrowLeft size={14} />
                    Back to sign in
                </Link>
            }
        >
            <div className="flex flex-col gap-6">
                <div className="bg-primary/10 text-primary mx-auto flex size-16 items-center justify-center rounded-full">
                    <Envelope size={28} />
                </div>

                <div className="flex flex-col gap-3">
                    <p className="text-muted-foreground text-center text-sm">Didn&apos;t receive the email? Check your spam folder or</p>
                    <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        onClick={handleResendEmail}
                        disabled={isCoolingDown || isPending}
                        className="w-full"
                    >
                        {isPending ? <Spinner /> : isCoolingDown ? `Resend in ${countdown}s` : 'Resend Email'}
                    </Button>
                </div>

                <p className="text-muted-foreground text-center text-xs leading-relaxed">
                    <span className="text-foreground font-semibold">Tip:</span> The link in the email will expire in 1 hour.
                    <br />
                    Make sure to {type === 'reset' ? 'reset your password' : 'verify your account'} before then.
                </p>
            </div>
        </AuthShell>
    )
}
