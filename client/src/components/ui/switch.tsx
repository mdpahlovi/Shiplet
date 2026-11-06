'use client'

import { Switch as SwitchPrimitive } from '@base-ui/react/switch'

import { cn } from '@/lib/utils'

function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
    return (
        <SwitchPrimitive.Root
            data-slot="switch"
            className={cn(
                'group/switch focus-visible:border-ring focus-visible:ring-ring/50 data-[checked]:bg-success data-[unchecked]:bg-input dark:data-[unchecked]:bg-input/80 inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent p-px shadow-xs transition-colors outline-none focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-50',
                className,
            )}
            {...props}
        >
            <SwitchPrimitive.Thumb
                data-slot="switch-thumb"
                className={cn(
                    'bg-background pointer-events-none block size-4 rounded-full ring-0 transition-transform group-data-[checked]/switch:translate-x-4 group-data-[unchecked]/switch:translate-x-0',
                )}
            />
        </SwitchPrimitive.Root>
    )
}

export { Switch }
