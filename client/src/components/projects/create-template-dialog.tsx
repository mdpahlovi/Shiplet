import { useAppForm } from '@/components/form/form-context'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse } from '@/lib/api'
import { templatesApi } from '@/lib/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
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
    values: z.string(),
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
    const [chartUrl, setChartUrl] = useState('')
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
            values: '',
        },
        validators: { onSubmit: createTemplateSchema },
        onSubmit: async ({ value }) => {
            const parsed = createTemplateSchema.parse(value)
            await createMutation.mutateAsync({
                projectId,
                name: parsed.name,
                chart: parsed.chart,
                values: parsed.values,
            })
        },
    })

    const {
        data: valuesData,
        isFetching: valuesFetching,
        error: valuesError,
        refetch: refetchValues,
    } = useQuery({
        queryKey: ['template-values', chartUrl],
        queryFn: () => templatesApi.values(chartUrl),
        enabled: open && Boolean(chartUrl),
        retry: false,
        staleTime: 5 * 60 * 1000,
    })
    const chartValues = valuesData?.data.data

    useEffect(() => {
        if (!chartUrl) {
            form.setFieldValue('values', '')
            return
        }
        if (chartValues !== undefined) {
            form.setFieldValue('values', chartValues.values)
        }
    }, [chartUrl, chartValues])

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
                    className="flex min-w-0 flex-col gap-4"
                >
                    <div className="grid gap-4 sm:grid-cols-2">
                        <form.AppField name="name">
                            {(field) => <field.FormInput label="Service Name" placeholder="e.g. Open WebUI" />}
                        </form.AppField>

                        <form.AppField
                            name="chart"
                            listeners={{
                                onChangeDebounceMs: 500,
                                onChange: ({ value }) => {
                                    const parsed = chartSchema.safeParse(value)
                                    const nextUrl = parsed.success ? parsed.data : ''
                                    if (nextUrl !== chartUrl) {
                                        form.setFieldValue('values', '')
                                        setChartUrl(nextUrl)
                                    }
                                },
                            }}
                        >
                            {(field) => <field.FormInput label="Chart URL" placeholder="e.g. oci://ghcr.io/org/charts/open-webui" />}
                        </form.AppField>
                    </div>

                    {chartUrl ? (
                        valuesFetching ? (
                            <div className="bg-muted/50 text-muted-foreground flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm">
                                <Spinner />
                                Fetching chart values…
                            </div>
                        ) : valuesError || !chartValues ? (
                            <div className="border-destructive/30 bg-destructive/5 flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm">
                                <span className="text-destructive">{valuesError?.message ?? 'Unable to load chart values.'}</span>
                                <Button type="button" variant="outline" size="xs" onClick={() => void refetchValues()}>
                                    Retry
                                </Button>
                            </div>
                        ) : !chartValues.values ? (
                            <div className="bg-muted/50 text-muted-foreground flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm">
                                This chart does not ship a values.yaml file.
                            </div>
                        ) : (
                            <form.AppField name="values">
                                {(field) => (
                                    <field.FormTextarea
                                        label="Values"
                                        placeholder="# Custom Helm values (YAML)"
                                        wrap="off"
                                        spellCheck={false}
                                        className="max-h-80 resize-none overflow-auto font-mono text-xs md:text-xs"
                                    />
                                )}
                            </form.AppField>
                        )
                    ) : null}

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
