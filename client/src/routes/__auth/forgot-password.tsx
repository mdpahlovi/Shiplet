import { AuthShell } from '@/components/auth/auth-shell'
import { useAppForm } from '@/components/form/form-context'
import { toast } from '@/components/ui/toast'
import { auth } from '@/lib/auth'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Envelope } from 'reicon-react'
import { z } from 'zod'

const forgotSchema = z.object({
    email: z.email('Please enter a valid email'),
})

export const Route = createFileRoute('/__auth/forgot-password')({
    component: ForgotPasswordPage,
})

function ForgotPasswordPage() {
    const navigate = useNavigate()

    const form = useAppForm({
        defaultValues: { email: '' },
        validators: {
            onSubmit: forgotSchema,
        },
        onSubmit: async ({ value }) => {
            await auth.requestPasswordReset(
                {
                    email: value.email,
                    redirectTo: `${window.location.origin}/reset-password`,
                },
                {
                    onSuccess: () => {
                        toast.add({
                            type: 'success',
                            title: 'Password reset link sent',
                            description: `We've sent a password reset link to ${value.email}.`,
                        })
                        navigate({
                            to: '/verification',
                            search: { user: value.email, type: 'reset' },
                        })
                    },
                },
            )
        },
    })

    return (
        <AuthShell
            title="Forgot Password"
            subtitle="Provide the email address associated with your Shiplet account"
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
            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    void form.handleSubmit()
                }}
                className="flex flex-col gap-6"
            >
                <form.AppField name="email">
                    {(field) => <field.FormInput size="lg" type="email" label="Email" placeholder="Enter your email" prefix={Envelope} />}
                </form.AppField>

                <form.AppForm>
                    <form.FormSubmit size="lg" className="w-full" label="Send Reset Link" />
                </form.AppForm>
            </form>
        </AuthShell>
    )
}
