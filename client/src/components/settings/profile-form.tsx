import { useAppForm } from '@/components/form/form-context'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Card, CardContent } from '@/components/ui/card'
import { Envelope, Pen, Phone, User } from 'reicon-react'
import { z } from 'zod'

const profileSchema = z.object({
    firstName: z.string().min(1, 'Enter your first name'),
    lastName: z.string().min(1, 'Enter your last name'),
    email: z.email('Please enter a valid email'),
    phone: z.string().min(1, 'Enter your phone number'),
})

export function ProfileForm() {
    const form = useAppForm({
        defaultValues: {
            firstName: 'Sarah Jessie',
            lastName: 'Sarah Jessie',
            email: 'Sarah@gmail.com',
            phone: '+00888888',
        },
        validators: {
            onSubmit: profileSchema,
        },
        onSubmit: async ({ value }) => {
            // TODO: wire up api to update profile
            console.log('update profile', value)
        },
    })

    return (
        <Card className="[--card-spacing:--spacing(6)]">
            <CardContent className="gap-6">
                <div className="mx-auto w-fit">
                    <div className="relative">
                        <Avatar className="size-36">
                            <AvatarFallback className="bg-amber-400 text-4xl font-semibold text-white">SJ</AvatarFallback>
                        </Avatar>
                        <button
                            type="button"
                            className="absolute right-1 bottom-1 flex size-10 cursor-pointer items-center justify-center rounded-full bg-orange-400 text-white transition-colors hover:bg-orange-500"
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
                        {(field) => <field.FormInput type="email" label="Email" prefix={Envelope} />}
                    </form.AppField>

                    <form.AppField name="phone">
                        {(field) => <field.FormInput type="tel" label="Phone Number" prefix={Phone} />}
                    </form.AppField>

                    <form.AppForm>
                        <form.FormSubmit label="Save Changes" className="mt-2 w-full" />
                    </form.AppForm>
                </form>
            </CardContent>
        </Card>
    )
}
