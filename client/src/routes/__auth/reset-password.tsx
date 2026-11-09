import { AuthShell } from '@/components/auth/auth-shell'
import { useAppForm } from '@/components/form/form-context'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { auth } from '@/lib/auth'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Lock, ShieldAlert } from 'reicon-react'
import { z } from 'zod'

const resetSchema = z
    .object({
        password: z
            .string()
            .min(8, 'Password must be at least 8 characters')
            .regex(/[A-Z]/, 'Add at least one uppercase letter')
            .regex(/[0-9]/, 'Add at least one number'),
        confirmPassword: z.string().min(1, 'Please confirm your password'),
    })
    .refine((data) => data.password === data.confirmPassword, {
        message: "Passwords don't match",
        path: ['confirmPassword'],
    })

const searchSchema = z.object({
    token: z.string().optional(),
    error: z.string().optional(),
})

const ERROR_MESSAGES: Partial<Record<string, string>> = {
    INVALID_TOKEN: 'This password reset link is invalid or has expired.',
    EXPIRED_TOKEN: 'This password reset link has expired.',
}

export const Route = createFileRoute('/__auth/reset-password')({
    validateSearch: searchSchema,
    component: ResetPasswordPage,
})

function ResetPasswordPage() {
    const navigate = useNavigate()
    const { token, error } = Route.useSearch()

    const errorMessage = error ? (ERROR_MESSAGES[error] ?? 'This password reset link is invalid.') : null
    const isInvalid = !token || !!errorMessage

    const form = useAppForm({
        defaultValues: { password: '', confirmPassword: '' },
        validators: {
            onSubmit: resetSchema,
        },
        onSubmit: async ({ value }) => {
            if (!token) return
            await auth.resetPassword(
                {
                    token,
                    newPassword: value.password,
                },
                {
                    onSuccess: () => {
                        toast.add({
                            type: 'success',
                            title: 'Password updated',
                            description: 'Sign in with your new password.',
                        })
                        navigate({ to: '/signin' })
                    },
                },
            )
        },
    })

    return (
        <AuthShell title="Create New Password" subtitle="Choose a strong password for your Shiplet account">
            {isInvalid ? (
                <InvalidLinkState message={errorMessage ?? 'Missing reset token. Please request a new link.'} />
            ) : (
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <form.AppField name="password">
                        {(field) => (
                            <field.FormInput
                                size="lg"
                                type="password"
                                label="New Password"
                                placeholder="Enter your password"
                                prefix={Lock}
                            />
                        )}
                    </form.AppField>

                    <form.AppField name="confirmPassword">
                        {(field) => (
                            <field.FormInput
                                size="lg"
                                type="password"
                                label="Confirm Password"
                                placeholder="Re-enter your password"
                                prefix={Lock}
                            />
                        )}
                    </form.AppField>

                    <form.AppForm>
                        <form.FormSubmit size="lg" className="mt-2 w-full" label="Update" />
                    </form.AppForm>
                </form>
            )}
        </AuthShell>
    )
}

function InvalidLinkState({ message }: { message: string }) {
    return (
        <div className="flex flex-col gap-6">
            <div className="border-destructive/30 bg-destructive/5 flex items-start gap-3 rounded-lg border p-4">
                <div className="bg-destructive/10 text-destructive flex size-9 shrink-0 items-center justify-center rounded-md">
                    <ShieldAlert size={16} />
                </div>
                <div className="min-w-0 flex-1">
                    <p className="text-foreground text-sm font-medium">Reset link unavailable</p>
                    <p className="text-muted-foreground text-xs leading-relaxed">{message}</p>
                </div>
            </div>

            <Button size="lg" className="w-full" render={<Link to="/forgot-password">Request a new reset link</Link>} />
        </div>
    )
}
