import { AuthShell } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { InputOTP, InputOTPSlot } from '@/components/ui/input-otp'
import { Spinner } from '@/components/ui/spinner'
import { createFileRoute } from '@tanstack/react-router'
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
        startTransition(() => {
            // TODO: wire up api to verify-otp
            console.log('verify otp', { user, type, otp })
        })
    }

    function handleResend() {
        if (isCoolingDown || isPending) return
        // TODO: wire up api to resend-otp
        startCooldown()
    }

    function startCooldown() {
        setCountdown(RESEND_COOLDOWN_SECONDS)
        const expiresAt = Date.now() + RESEND_COOLDOWN_SECONDS * 1000
        sessionStorage.setItem(cooldownKey(user, type), String(expiresAt))
    }

    return (
        <AuthShell
            title="Verify Email"
            subtitle="We've sent 6 digits code on your email"
            image="/images/auth/VerifyEmail.jpg"
            imageAlt="A spread of dishes on a dining table"
        >
            <form onSubmit={handleVerify} className="space-y-4">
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

                <div className="flex justify-end">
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
