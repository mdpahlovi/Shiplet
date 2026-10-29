import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { useFieldContext } from './form-context'

type FormCheckboxProps = {
    label: string
    containerClass?: string
}

export function FormCheckbox({ label, containerClass }: FormCheckboxProps) {
    const field = useFieldContext<boolean>()
    const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid

    return (
        <Field orientation="horizontal" data-invalid={isInvalid} className={containerClass}>
            <Checkbox
                id={field.name}
                name={field.name}
                checked={field.state.value}
                aria-invalid={field.state.meta.errors.length > 0}
                onCheckedChange={(checked) => field.handleChange(checked === true)}
            />
            <FieldLabel htmlFor={field.name} className="pb-0 font-normal">
                {label}
            </FieldLabel>
        </Field>
    )
}
