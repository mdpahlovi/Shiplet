import { AuthShell } from '@/components/auth/auth-shell'
import { useAppForm } from '@/components/form/form-context'
import { toast } from '@/components/ui/toast'
import { auth, getSessionQuery } from '@/lib/auth'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { Envelope, Lock, User } from 'reicon-react'
import { z } from 'zod'

const passwordSchema = z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Add at least one uppercase letter')
    .regex(/[0-9]/, 'Add at least one number')

const signUpSchema = z
    .object({
        name: z.string().min(1, 'Enter your name'),
        email: z.email('Please enter a valid email'),
        password: passwordSchema,
        confirmPassword: z.string().min(1, 'Please confirm your password'),
    })
    .refine((data) => data.password === data.confirmPassword, {
        message: "Passwords don't match",
        path: ['confirmPassword'],
    })

export const Route = createFileRoute('/__auth/signup')({
    beforeLoad: async () => {
        const session = await getSessionQuery().catch(() => null)
        if (session?.user) {
            throw redirect({ to: '/' })
        }
    },
    component: SignUpPage,
})

function SignUpPage() {
    const navigate = useNavigate()

    const form = useAppForm({
        defaultValues: { name: '', email: '', password: '', confirmPassword: '' },
        validators: {
            onSubmit: signUpSchema,
        },
        onSubmit: async ({ value }) => {
            await auth.signUp.email(
                {
                    name: value.name,
                    email: value.email,
                    password: value.password,
                    callbackURL: `${window.location.origin}/`,
                },
                {
                    onSuccess: () => {
                        toast.add({
                            type: 'success',
                            title: 'Account created',
                            description: `We've sent a verification link to ${value.email}.`,
                        })
                        navigate({
                            to: '/verification',
                            search: { user: value.email, type: 'signup' },
                        })
                    },
                },
            )
        },
    })

    return (
        <AuthShell
            title="Create Account"
            subtitle="Set up your account to deploy apps on your own servers"
            footer={
                <p>
                    Already have an account?{' '}
                    <Link to="/signin" className="text-primary font-medium hover:underline">
                        Sign In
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
                <form.AppField name="name">
                    {(field) => <field.FormInput size="lg" label="Full Name" placeholder="Enter your name" prefix={User} />}
                </form.AppField>

                <form.AppField name="email">
                    {(field) => <field.FormInput size="lg" type="email" label="Email" placeholder="Enter your email" prefix={Envelope} />}
                </form.AppField>

                <form.AppField name="password">
                    {(field) => (
                        <field.FormInput size="lg" type="password" label="Password" placeholder="At least 8 characters" prefix={Lock} />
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
                    <form.FormSubmit size="lg" className="mt-2 w-full" label="Create Account" />
                </form.AppForm>
            </form>
        </AuthShell>
    )
}
