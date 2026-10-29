import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useFormContext } from './form-context'

type FormSubmitProps = Omit<React.ComponentProps<typeof Button>, 'type'> & {
    label: string
}

export function FormSubmit({ label, disabled, ...props }: FormSubmitProps) {
    const form = useFormContext()

    return (
        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
            {([canSubmit, isSubmitting]) => (
                <Button type="submit" disabled={disabled ?? !canSubmit} {...props}>
                    {isSubmitting ? <Spinner /> : label}
                </Button>
            )}
        </form.Subscribe>
    )
}
