import { AuthShell } from '@/components/auth/auth-shell'
import { useAppForm } from '@/components/form/form-context'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, Envelope } from 'reicon-react'
import { z } from 'zod'

const forgotSchema = z.object({
    email: z.email('Please enter a valid email'),
})

export const Route = createFileRoute('/__auth/forgot-password')({
    component: ForgotPasswordPage,
})

function ForgotPasswordPage() {
    const form = useAppForm({
        defaultValues: { email: '' },
        validators: {
            onSubmit: forgotSchema,
        },
        onSubmit: async ({ value }) => {
            // TODO: wire up api to forgot-password
            console.log('forgot password', value)
        },
    })

    return (
        <AuthShell
            title="Forgot Password"
            subtitle="Provide email address which you used to create account"
            image="/images/auth/ForgetPassword.jpg"
            imageAlt="A chef cooking with an open flame"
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
                className="space-y-6"
            >
                <form.AppField name="email">
                    {(field) => <field.FormInput size="lg" type="email" label="Email" placeholder="Enter your email" prefix={Envelope} />}
                </form.AppField>

                <form.AppForm>
                    <form.FormSubmit size="lg" className="w-full" label="Get Code" />
                </form.AppForm>
            </form>
        </AuthShell>
    )
}
