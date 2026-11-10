import { useAppForm } from '@/components/form/form-context'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Card, CardContent } from '@/components/ui/card'
import { toast } from '@/components/ui/toast'
import { auth, SessionKey } from '@/lib/auth'
import { queryClient } from '@/lib/query-client'
import { useRouteContext } from '@tanstack/react-router'
import { Envelope, Pen, User } from 'reicon-react'
import { z } from 'zod'

const profileSchema = z.object({
    firstName: z.string().min(1, 'First name is required'),
    lastName: z.string().min(1, 'Last name is required'),
    email: z.email('Please enter a valid email'),
    phone: z.string().min(6, 'Phone number is required'),
})

export function ProfileForm() {
    const { user } = useRouteContext({ from: '/__main/settings' })

    const [first, ...rest] = user.name.split(' ')
    const last = rest.join(' ')
    const initials = `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()

    const form = useAppForm({
        defaultValues: {
            firstName: first,
            lastName: last,
            email: user.email,
        },
        validators: {
            onSubmit: profileSchema,
        },
        onSubmit: async ({ value }) => {
            await auth.updateUser(
                { name: `${value.firstName.trim()} ${value.lastName.trim()}`.trim() },
                {
                    onSuccess: ({ data }) => {
                        console.log({ data })
                        queryClient.invalidateQueries({ queryKey: SessionKey })
                        toast.add({
                            type: 'success',
                            title: 'Profile updated',
                            description: 'Your account details have been saved.',
                        })
                    },
                },
            )
        },
    })

    return (
        <Card className="[--card-spacing:--spacing(6)]">
            <CardContent className="gap-6">
                <div className="mx-auto w-fit">
                    <div className="relative">
                        <Avatar className="size-36">
                            <AvatarFallback className="bg-primary text-primary-foreground text-4xl font-semibold">
                                {initials}
                            </AvatarFallback>
                        </Avatar>
                        <button
                            type="button"
                            className="bg-primary text-primary-foreground hover:bg-primary/90 absolute right-1 bottom-1 flex size-10 cursor-pointer items-center justify-center rounded-full transition-colors"
                            aria-label="Change profile photo"
                        >
                            <Pen className="size-4" />
                        </button>
                    </div>
                </div>

                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="grid gap-4"
                >
                    <div className="grid gap-4 sm:grid-cols-2">
                        <form.AppField name="firstName">{(field) => <field.FormInput label="First Name" prefix={User} />}</form.AppField>
                        <form.AppField name="lastName">{(field) => <field.FormInput label="Last Name" prefix={User} />}</form.AppField>
                    </div>

                    <form.AppField name="email">
                        {(field) => <field.FormInput type="email" label="Email" prefix={Envelope} readOnly />}
                    </form.AppField>

                    <form.AppForm>
                        <form.FormSubmit label="Save Changes" className="mt-2 w-full" />
                    </form.AppForm>
                </form>
            </CardContent>
        </Card>
    )
}
