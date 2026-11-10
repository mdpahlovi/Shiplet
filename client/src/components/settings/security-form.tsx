import { useAppForm } from '@/components/form/form-context'
import { Card, CardContent } from '@/components/ui/card'
import { toast } from '@/components/ui/toast'
import { auth } from '@/lib/auth'
import { Lock } from 'reicon-react'
import { z } from 'zod'

const securitySchema = z
    .object({
        currentPassword: z.string().min(1, 'Enter your current password'),
        newPassword: z
            .string()
            .min(8, 'Password must be at least 8 characters')
            .regex(/[A-Z]/, 'Add at least one uppercase letter')
            .regex(/[0-9]/, 'Add at least one number'),
        confirmPassword: z.string().min(1, 'Please confirm your password'),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
        message: "Passwords don't match",
        path: ['confirmPassword'],
    })

export function SecurityForm() {
    const form = useAppForm({
        defaultValues: {
            currentPassword: '',
            newPassword: '',
            confirmPassword: '',
        },
        validators: {
            onSubmit: securitySchema,
        },
        onSubmit: async ({ value }) => {
            await auth.changePassword(
                {
                    currentPassword: value.currentPassword,
                    newPassword: value.newPassword,
                    revokeOtherSessions: true,
                },
                {
                    onSuccess: () => {
                        form.reset()
                        toast.add({
                            type: 'success',
                            title: 'Password changed',
                            description: 'Your account password has been updated.',
                        })
                    },
                },
            )
        },
    })

    return (
        <Card className="[--card-spacing:--spacing(6)]">
            <CardContent>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="grid gap-4"
                >
                    <form.AppField name="currentPassword">
                        {(field) => <field.FormInput type="password" label="Current Password" prefix={Lock} />}
                    </form.AppField>

                    <div className="grid gap-6 sm:grid-cols-2">
                        <form.AppField name="newPassword">
                            {(field) => <field.FormInput type="password" label="New Password" prefix={Lock} />}
                        </form.AppField>
                        <form.AppField name="confirmPassword">
                            {(field) => <field.FormInput type="password" label="Confirm Password" prefix={Lock} />}
                        </form.AppField>
                    </div>

                    <form.AppForm>
                        <form.FormSubmit label="Save Changes" className="mt-2 w-full" />
                    </form.AppForm>
                </form>
            </CardContent>
        </Card>
    )
}
