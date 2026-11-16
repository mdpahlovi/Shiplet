import * as React from 'react'
import { Input as InputPrimitive } from '@base-ui/react/input'

import { cn } from '@/lib/utils'

function Input({
    className,
    type,
    size = 'default',
    ...props
}: Omit<React.ComponentProps<'input'>, 'size'> & {
    size?: 'xs' | 'sm' | 'default' | 'lg'
}) {
    return (
        <InputPrimitive
            type={type}
            data-slot="input"
            data-size={size}
            className={cn(
                'border-input file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring aria-invalid:border-destructive bg-muted w-full min-w-0 rounded-full border px-4 py-1 text-sm shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-10 data-[size=lg]:h-11 data-[size=sm]:h-9 data-[size=xs]:h-7 data-[size=xs]:text-xs',
                className,
            )}
            {...props}
        />
    )
}

export { Input }
