import { AuthShell } from '@/components/auth/auth-shell'
import { useAppForm } from '@/components/form/form-context'
import { toast } from '@/components/ui/toast'
import { auth, getSessionQuery, SessionKey } from '@/lib/auth'
import { queryClient } from '@/lib/query-client'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useRef } from 'react'
import { Building, Hashtag } from 'reicon-react'
import { z } from 'zod'

const createOrganizationSchema = z.object({
    name: z.string().min(1, 'Enter an organization name'),
    slug: z
        .string()
        .min(3, 'Slug must be at least 3 characters')
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and dashes only'),
})

function toSlug(value: string): string {
    return value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
}

export const Route = createFileRoute('/__auth/create-organization')({
    beforeLoad: async ({ location }) => {
        const session = await getSessionQuery().catch(() => null)

        if (!session?.user) {
            throw redirect({
                to: '/signin',
                search: { next: location.href },
            })
        }
        if (session.session.activeOrganizationId) {
            throw redirect({ to: '/' })
        }
    },
    component: CreateOrganizationPage,
})

function CreateOrganizationPage() {
    const navigate = useNavigate()
    const slugManuallyEdited = useRef(false)

    const form = useAppForm({
        defaultValues: { name: '', slug: '' },
        validators: {
            onSubmit: createOrganizationSchema,
        },
        onSubmit: async ({ value }) => {
            await auth.organization.create(
                {
                    name: value.name,
                    slug: value.slug,
                },
                {
                    onSuccess: () => {
                        queryClient.invalidateQueries({ queryKey: SessionKey })
                        toast.add({
                            type: 'success',
                            title: 'Organization created',
                            description: `${value.name} is ready to use.`,
                        })

                        navigate({ to: '/' })
                    },
                },
            )
        },
    })

    return (
        <AuthShell title="Create Organization" subtitle="Set up your organization to start deploying">
            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    void form.handleSubmit()
                }}
                className="flex flex-col gap-4"
            >
                <form.AppField name="name">
                    {(field) => (
                        <field.FormInput
                            size="lg"
                            label="Organization Name"
                            placeholder="Acme Inc"
                            prefix={Building}
                            onChange={(e) => {
                                field.handleChange(e.target.value)
                                if (!slugManuallyEdited.current) {
                                    form.setFieldValue('slug', toSlug(e.target.value))
                                }
                            }}
                        />
                    )}
                </form.AppField>

                <form.AppField name="slug">
                    {(field) => (
                        <field.FormInput
                            size="lg"
                            label="Slug"
                            placeholder="acme-inc"
                            prefix={Hashtag}
                            onChange={(e) => {
                                slugManuallyEdited.current = true
                                field.handleChange(toSlug(e.target.value))
                            }}
                        />
                    )}
                </form.AppField>

                <form.AppForm>
                    <form.FormSubmit size="lg" className="mt-2 w-full" label="Create Organization" />
                </form.AppForm>
            </form>
        </AuthShell>
    )
}
