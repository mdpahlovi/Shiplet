import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useFieldContext } from './form-context'

type FormSelectProps = {
    label?: string
    containerClass?: string
    options: { label: string; value: string }[]
    placeholder?: string
    disabled?: boolean
}

export function FormSelect({ label, containerClass, options, placeholder, disabled }: FormSelectProps) {
    const field = useFieldContext<string | null>()
    const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid

    return (
        <Field data-invalid={isInvalid} className={containerClass}>
            {label ? <FieldLabel htmlFor={field.name}>{label}</FieldLabel> : null}
            <Select items={options} value={field.state.value} onValueChange={(value) => field.handleChange(value)} disabled={disabled}>
                <SelectTrigger>
                    <SelectValue placeholder={placeholder} />
                </SelectTrigger>
                <SelectContent>
                    {options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {isInvalid && <FieldError errors={field.state.meta.errors} />}
        </Field>
    )
}
