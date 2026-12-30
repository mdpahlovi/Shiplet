import { useAppForm } from '@/components/form/form-context'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse } from '@/lib/api'
import { templatesApi } from '@/lib/api'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

const CHART_URL_PROTOCOLS = new Set(['oci:', 'https:'])

function isValidChartUrl(value: string): boolean {
    if (/\s/.test(value)) return false
    try {
        const parsed = new URL(value)
        return CHART_URL_PROTOCOLS.has(parsed.protocol) && Boolean(parsed.hostname)
    } catch {
        return false
    }
}

const chartSchema = z
    .string()
    .trim()
    .min(1, 'Chart URL is required')
    .max(2048, 'Max 2048 characters')
    .refine(isValidChartUrl, 'Enter a valid oci:// or https:// chart URL')

const createTemplateSchema = z.object({
    name: z.string().trim().min(1, 'Service name is required').max(100, 'Max 100 characters'),
    chart: chartSchema,
})

export function CreateTemplateDialog({
    projectId,
    open,
    onOpenChange,
}: {
    projectId: string
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    const queryClient = useQueryClient()

    const createMutation = useMutation({
        mutationFn: templatesApi.create,
        onSuccess: async (response) => {
            await queryClient.invalidateQueries({ queryKey: ['services', projectId] })
            onOpenChange(false)
            toast.add({
                type: 'success',
                title: 'Template created',
                description: response.data.message,
            })
        },
        onError: (error: ErrorResponse) => {
            toast.add({
                type: 'error',
                title: 'Failed to create template',
                description: error.message,
            })
        },
    })

    const form = useAppForm({
        defaultValues: {
            name: '',
            chart: '',
        },
        validators: { onSubmit: createTemplateSchema },
        onSubmit: async ({ value }) => {
            const parsed = createTemplateSchema.parse(value)
            await createMutation.mutateAsync({
                projectId,
                name: parsed.name,
                chart: parsed.chart,
            })
        },
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Create Template</DialogTitle>
                    <DialogDescription>Deploy a Helm chart template into this project.</DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void form.handleSubmit()
                    }}
                    className="flex flex-col gap-4"
                >
                    <div className="grid gap-4 sm:grid-cols-2">
                        <form.AppField name="name">
                            {(field) => <field.FormInput label="Service Name" placeholder="e.g. Open WebUI" />}
                        </form.AppField>

                        <form.AppField name="chart">
                            {(field) => <field.FormInput label="Chart URL" placeholder="e.g. oci://ghcr.io/org/charts/open-webui" />}
                        </form.AppField>
                    </div>

                    <DialogFooter>
                        <Button type="button" variant="muted" onClick={() => onOpenChange(false)}>
                            Cancel
                        </Button>
                        <form.AppForm>
                            <form.FormSubmit label="Create Template" />
                        </form.AppForm>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
