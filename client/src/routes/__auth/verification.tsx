import { AuthShell } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { InputOTP, InputOTPSlot } from '@/components/ui/input-otp'
import { Spinner } from '@/components/ui/spinner'
import { toast } from '@/components/ui/toast'
import { isMockMode } from '@/lib/api'
import { auth } from '@/lib/auth'
import { DEMO_OTP } from '@/lib/mock'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState, useTransition } from 'react'
import { z } from 'zod'

const RESEND_COOLDOWN_SECONDS = 60
function cooldownKey(email: string, type: 'signup' | 'reset') {
    return `Shiplet:resend:${type}:${email}`
}

const verificationSearchSchema = z.object({
    user: z.email(),
    type: z.enum(['signup', 'reset']),
})

const OTP_LENGTH = 6

export const Route = createFileRoute('/__auth/verification')({
    validateSearch: verificationSearchSchema,
    component: VerificationPage,
})

function VerificationPage() {
    const navigate = useNavigate()
    const { user, type } = Route.useSearch()
    const [isPending, startTransition] = useTransition()
    const [countdown, setCountdown] = useState(0)
    const [otp, setOtp] = useState('')

    const isCoolingDown = countdown > 0
    const canSubmit = otp.length === OTP_LENGTH && !isPending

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

    function handleVerify(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!canSubmit) return
        startTransition(async () => {
            if (type === 'reset') {
                const { error } = await auth.emailOtp.checkVerificationOtp({
                    email: user,
                    type: 'forget-password',
                    otp,
                })
                if (error) return
                await navigate({
                    to: '/reset-password',
                    search: { token: otp, email: user },
                })
            } else {
                const { error } = await auth.emailOtp.verifyEmail({
                    email: user,
                    otp,
                })
                if (error) return
                toast.add({
                    type: 'success',
                    title: 'Email verified',
                    description: 'You can now sign in to your account.',
                })
                await navigate({ to: '/signin' })
            }
        })
    }

    async function handleResend() {
        if (isCoolingDown || isPending) return
        const { error } = await auth.emailOtp.sendVerificationOtp({
            email: user,
            type: type === 'reset' ? 'forget-password' : 'email-verification',
        })
        if (!error) {
            toast.add({
                type: 'info',
                title: 'Code re-issued',
                description: `A new verification code was emailed to ${user}.`,
            })
            startCooldown()
        }
    }

    function startCooldown() {
        setCountdown(RESEND_COOLDOWN_SECONDS)
        sessionStorage.setItem(cooldownKey(user, type), String(Date.now() + RESEND_COOLDOWN_SECONDS * 1000))
    }

    return (
        <AuthShell title="Verify Account" subtitle={`Enter the 6-digit verification code sent to ${user}`}>
            <form onSubmit={handleVerify} className="flex flex-col gap-4">
                <Field>
                    <FieldLabel htmlFor="otp">Verify OTP</FieldLabel>
                    <InputOTP id="otp" value={otp} onChange={setOtp} maxLength={OTP_LENGTH}>
                        <InputOTPSlot index={0} />
                        <InputOTPSlot index={1} />
                        <InputOTPSlot index={2} />
                        <InputOTPSlot index={3} />
                        <InputOTPSlot index={4} />
                        <InputOTPSlot index={5} />
                    </InputOTP>
                </Field>

                <div className="flex items-center justify-between text-sm">
                    {isMockMode ? (
                        <button
                            type="button"
                            onClick={() => setOtp(DEMO_OTP)}
                            className="text-muted-foreground hover:text-foreground font-mono text-xs whitespace-nowrap underline-offset-4 hover:underline"
                        >
                            Fill demo OTP ({DEMO_OTP})
                        </button>
                    ) : (
                        <span />
                    )}
                    <button
                        type="button"
                        onClick={handleResend}
                        disabled={isCoolingDown || isPending}
                        className="text-primary text-sm font-medium hover:underline disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:no-underline"
                    >
                        {isCoolingDown ? `Send again in ${countdown}s` : 'Send again'}
                    </button>
                </div>

                <Button type="submit" size="lg" disabled={!canSubmit} className="w-full rounded-full">
                    {isPending ? <Spinner /> : 'Verify'}
                </Button>
            </form>
        </AuthShell>
    )
}
