import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { useFieldContext } from './form-context'

type FormTextareaProps = Omit<React.ComponentProps<typeof Textarea>, 'id' | 'name' | 'onBlur'> & {
    label?: string
    containerClass?: string
}

export function FormTextarea({ label, containerClass, ...props }: FormTextareaProps) {
    const field = useFieldContext<string>()
    const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid

    return (
        <Field data-invalid={isInvalid} className={containerClass}>
            {label ? <FieldLabel htmlFor={field.name}>{label}</FieldLabel> : null}
            <Textarea
                id={field.name}
                name={field.name}
                value={props.value ?? field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => {
                    if (props.onChange) {
                        props.onChange(e)
                    } else {
                        field.handleChange(e.target.value)
                    }
                }}
                aria-invalid={isInvalid}
                {...props}
            />
            {isInvalid && <FieldError errors={field.state.meta.errors} />}
        </Field>
    )
}
