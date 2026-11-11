import { useAppForm } from '@/components/form/form-context'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Card, CardContent } from '@/components/ui/card'
import { toast } from '@/components/ui/toast'
import { resolveImage } from '@/lib/api'
import { deleteImage, uploadImage } from '@/lib/api/upload'
import { auth, SessionKey, SessionQuery } from '@/lib/auth'
import { queryClient } from '@/lib/query-client'
import { useQuery } from '@tanstack/react-query'
import type { ChangeEvent } from 'react'
import { useRef, useState } from 'react'
import { Envelope, Pen, Trash, User } from 'reicon-react'
import { z } from 'zod'

const MAX_IMAGE_SIZE = 5 * 1024 * 1024 // 5 MB

const profileSchema = z.object({
    firstName: z.string().min(1, 'First name is required'),
    lastName: z.string().min(1, 'Last name is required'),
    email: z.email('Please enter a valid email'),
})

export function ProfileForm() {
    const { data } = useQuery(SessionQuery())

    const [first, ...rest] = data?.user.name.split(' ') || []
    const last = rest.join(' ')
    const initials = `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()

    const fileInputRef = useRef<HTMLInputElement>(null)
    const [isSubmittingImage, setIsSubmittingImage] = useState(false)

    const form = useAppForm({
        defaultValues: {
            firstName: first,
            lastName: last,
            email: data?.user.email,
        },
        validators: {
            onSubmit: profileSchema,
        },
        onSubmit: async ({ value }) => {
            await auth.updateUser(
                { name: `${value.firstName.trim()} ${value.lastName.trim()}`.trim() },
                {
                    onSuccess: () => {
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

    async function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]
        // Reset so selecting the same file again re-triggers onChange
        event.target.value = ''

        if (!file) return

        if (!file.type.startsWith('image/')) {
            toast.add({
                type: 'error',
                title: 'Invalid file type',
                description: 'Please select an image file.',
            })
            return
        }

        if (file.size > MAX_IMAGE_SIZE) {
            toast.add({
                type: 'error',
                title: 'Image too large',
                description: 'Profile photos must be smaller than 5 MB.',
            })
            return
        }

        const previousImage = data?.user.image

        setIsSubmittingImage(true)
        try {
            const [image] = await uploadImage([file])

            const { error } = await auth.updateUser({ image })
            if (error) {
                // Clean up the orphaned upload if the update failed
                await deleteImage([image]).catch(() => {})
                throw error
            }

            queryClient.invalidateQueries({ queryKey: SessionKey })
            toast.add({
                type: 'success',
                title: 'Profile photo updated',
                description: 'Your new photo has been saved.',
            })

            if (previousImage) {
                await deleteImage([previousImage]).catch(() => {})
            }
        } catch {
            toast.add({
                type: 'error',
                title: 'Upload failed',
                description: 'Something went wrong while uploading your photo. Please try again.',
            })
        } finally {
            setIsSubmittingImage(false)
        }
    }

    async function handleImageDelete() {
        const previousImage = data?.user.image
        if (!previousImage) return

        setIsSubmittingImage(true)
        try {
            const { error } = await auth.updateUser({ image: null })
            if (error) throw error

            queryClient.invalidateQueries({ queryKey: SessionKey })
            toast.add({
                type: 'success',
                title: 'Profile photo removed',
                description: 'Your photo has been deleted.',
            })

            await deleteImage([previousImage]).catch(() => {})
        } catch {
            toast.add({
                type: 'error',
                title: 'Delete failed',
                description: 'Something went wrong while removing your photo. Please try again.',
            })
        } finally {
            setIsSubmittingImage(false)
        }
    }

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
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleImageChange}
                        className="sr-only"
                        aria-hidden="true"
                        tabIndex={-1}
                    />

                    <div className="relative mx-auto">
                        <Avatar className="size-36">
                            <AvatarImage src={resolveImage(data?.user.image)} alt={data?.user.name} />
                            <AvatarFallback className="bg-primary text-primary-foreground text-4xl font-semibold">
                                {initials}
                            </AvatarFallback>
                        </Avatar>

                        {data?.user.image ? (
                            <button
                                type="button"
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90 absolute right-1 bottom-1 flex size-10 cursor-pointer items-center justify-center rounded-full transition-colors disabled:pointer-events-none disabled:opacity-50"
                                aria-label="Remove profile photo"
                                disabled={isSubmittingImage}
                                onClick={() => void handleImageDelete()}
                            >
                                <Trash className="size-4" />
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="bg-primary text-primary-foreground hover:bg-primary/90 absolute right-1 bottom-1 flex size-10 cursor-pointer items-center justify-center rounded-full transition-colors disabled:pointer-events-none disabled:opacity-50"
                                aria-label="Change profile photo"
                                disabled={isSubmittingImage}
                                onClick={() => fileInputRef.current?.click()}
                            >
                                <Pen className="size-4" />
                            </button>
                        )}
                    </div>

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
