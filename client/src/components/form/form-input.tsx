import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { createElement, useState } from 'react'
import type { IconComponent } from 'reicon-react'
import { Eye, EyeOff2 } from 'reicon-react'
import { useFieldContext } from './form-context'

type FormInputProps = Omit<React.ComponentProps<typeof Input>, 'id' | 'name' | 'onBlur' | 'prefix'> & {
    label?: string
    containerClass?: string
    prefix?: IconComponent
}

export function FormInput({ type = 'text', label, containerClass, prefix, onChange, className, ...props }: FormInputProps) {
    const field = useFieldContext<string>()
    const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid
    const [showPassword, setShowPassword] = useState(false)
    const isPassword = type === 'password'
    const resolvedType = isPassword ? (showPassword ? 'text' : 'password') : type

    const input = (
        <Input
            id={field.name}
            type={resolvedType}
            name={field.name}
            value={props.value ?? field.state.value}
            onBlur={field.handleBlur}
            onChange={(e) => {
                if (onChange) {
                    onChange(e)
                } else {
                    field.handleChange(e.target.value)
                }
            }}
            aria-invalid={isInvalid}
            className={cn(isPassword && 'pr-10', prefix && 'pl-10', className)}
            {...props}
        />
    )

    return (
        <Field data-invalid={isInvalid} className={containerClass}>
            {label ? <FieldLabel htmlFor={field.name}>{label}</FieldLabel> : null}
            <div className="relative">
                {prefix ? (
                    <span className="text-muted-foreground pointer-events-none absolute inset-y-0 left-0 flex items-center justify-center px-4 [&_svg]:shrink-0">
                        {createElement(prefix, { size: 16 })}
                    </span>
                ) : null}
                {input}
                {isPassword ? (
                    <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showPassword}
                        tabIndex={-1}
                        className="text-muted-foreground hover:text-foreground absolute inset-y-0 right-0 flex items-center justify-center px-4 transition-colors focus-visible:outline-none"
                    >
                        {showPassword ? <EyeOff2 size={16} /> : <Eye size={16} />}
                    </button>
                ) : null}
            </div>
            {isInvalid && <FieldError errors={field.state.meta.errors} />}
        </Field>
    )
}
