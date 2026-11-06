import { AuthShell } from '@/components/auth/auth-shell'
import { useAppForm } from '@/components/form/form-context'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { isMockMode } from '@/lib/api'
import { auth, getSessionQuery, SessionKey } from '@/lib/auth'
import { DEMO_EMAIL, DEMO_PASSWORD } from '@/lib/mock'
import { queryClient } from '@/lib/query-client'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { Envelope, Key, Lock } from 'reicon-react'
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

    const form = useAppForm({
        defaultValues: { email: isMockMode ? DEMO_EMAIL : '', password: isMockMode ? DEMO_PASSWORD : '' },
        validators: {
            onSubmit: signInSchema,
        },
        onSubmit: async ({ value }) => {
            const { error } = await auth.signIn.email({
                email: value.email,
                password: value.password,
            })
            if (error) return

            await queryClient.invalidateQueries({ queryKey: SessionKey })
            toast.add({
                type: 'success',
                title: 'Welcome back',
                description: 'Signed in to your Shiplet instance.',
            })
            await navigate({ to: next || '/' })
        },
    })

    function fillDemoCredentials() {
        form.setFieldValue('email', DEMO_EMAIL)
        form.setFieldValue('password', DEMO_PASSWORD)
    }

    return (
        <AuthShell title="Sign In" subtitle="Access your self-hosted Shiplet instance">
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
                    <Link to="/forgot-password" className="text-primary text-sm font-medium hover:underline">
                        Forgot password?
                    </Link>
                </div>

                <form.AppForm>
                    <form.FormSubmit size="lg" className="w-full" label="Sign In" />
                </form.AppForm>

                {isMockMode ? (
                    <div className="bg-muted/70 border-border flex items-center justify-between gap-3 rounded-xl border p-3 text-xs">
                        <div className="min-w-0">
                            <p className="text-foreground font-medium">Demo instance credentials</p>
                            <p className="text-muted-foreground truncate font-mono">
                                {DEMO_EMAIL} / {DEMO_PASSWORD}
                            </p>
                        </div>
                        <Button type="button" variant="outline" size="xs" onClick={fillDemoCredentials}>
                            <Key data-icon="inline-start" />
                            Autofill
                        </Button>
                    </div>
                ) : null}
            </form>
        </AuthShell>
    )
}
