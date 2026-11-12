import { AuthShell } from '@/components/auth/auth-shell'
import { useAppForm } from '@/components/form/form-context'
import { toast } from '@/components/ui/toast'
import { auth, getSessionQuery, SessionKey } from '@/lib/auth'
import { queryClient } from '@/lib/query-client'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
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
    beforeLoad: async () => {
        const session = await getSessionQuery().catch(() => null)
        if (session?.user) {
            throw redirect({ to: '/' })
        }
    },
    component: SignInPage,
})

function SignInPage() {
    const navigate = useNavigate()
    const { next } = Route.useSearch()

    function resolveRedirect(): string {
        if (next && next.startsWith('/')) {
            return next
        }
        return '/'
    }

    const form = useAppForm({
        defaultValues: { email: '', password: '' },
        validators: {
            onSubmit: signInSchema,
        },
        onSubmit: async ({ value }) => {
            await auth.signIn.email(
                {
                    email: value.email,
                    password: value.password,
                    rememberMe: true,
                },
                {
                    onSuccess: ({ data }) => {
                        if (!data.user.emailVerified) {
                            navigate({ to: '/verification', search: { user: value.email, type: 'signup' } })
                            return
                        }

                        queryClient.invalidateQueries({ queryKey: SessionKey })
                        toast.add({
                            type: 'success',
                            title: 'Welcome back',
                            description: 'Signed in to your Shiplet instance.',
                        })

                        navigate({ to: resolveRedirect() as '/' })
                    },
                },
            )
        },
    })

    return (
        <AuthShell
            title="Sign In"
            subtitle="Access your self-hosted Shiplet instance"
            footer={
                <p>
                    Don&apos;t have an account?{' '}
                    <Link to="/signup" className="text-primary font-medium hover:underline">
                        Create one
                    </Link>
                </p>
            }
        >
            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    void form.handleSubmit()
                }}
                className="flex flex-col gap-4"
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
                    <Link to="/forgot-password" className="text-primary my-1 text-sm font-medium hover:underline">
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
