import { AuthShell } from '@/components/auth/auth-shell'
import { useAppForm } from '@/components/form/form-context'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Envelope, Lock } from 'reicon-react'
import { z } from 'zod'

const signInSchema = z.object({
    email: z.email('Please enter a valid email'),
    password: z.string().min(1, 'Enter your password'),
})

type SignInSearch = {
    next?: string
}

export const Route = createFileRoute('/__auth/signin')({
    validateSearch: (search: Record<string, unknown>): SignInSearch => ({
        next: typeof search.next === 'string' ? search.next : undefined,
    }),
    component: SignInPage,
})

function SignInPage() {
    const form = useAppForm({
        defaultValues: { email: '', password: '' },
        validators: {
            onSubmit: signInSchema,
        },
        onSubmit: async ({ value }) => {
            // TODO: wire up api to signIn
            console.log('sign in', value)
        },
    })

    return (
        <AuthShell
            title="Sign In"
            subtitle="Access your account with correct information"
            image="/images/auth/Signin.jpg"
            imageAlt="A customer being served at a restaurant"
        >
            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    void form.handleSubmit()
                }}
                className="space-y-4"
            >
                <form.AppField name="email">
                    {(field) => <field.FormInput size="lg" type="email" label="Email" placeholder="Enter your email" prefix={Envelope} />}
                </form.AppField>

                <form.AppField name="password">
                    {(field) => (
                        <field.FormInput size="lg" type="password" label="Password" placeholder="Enter your password" prefix={Lock} />
                    )}
                </form.AppField>

                <div className="flex justify-end">
                    <Link to="/forgot-password" className="text-primary text-sm font-medium hover:underline">
                        Forgot password?
                    </Link>
                </div>

                <form.AppForm>
                    <form.FormSubmit size="lg" className="w-full" label="Sign In" />
                </form.AppForm>
            </form>
        </AuthShell>
    )
}
