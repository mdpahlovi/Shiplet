import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useEffect, useRef, useState } from 'react'
import { Search } from 'reicon-react'

type SearchInputProps = Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & {
    value?: string
    onValueChange: (value: string) => void
    debounceMs?: number
}

export function SearchInput({ value = '', onValueChange, debounceMs = 300, className, ...props }: SearchInputProps) {
    const [text, setText] = useState(value)
    const emitted = useRef(value)
    const onChangeRef = useRef(onValueChange)
    onChangeRef.current = onValueChange

    useEffect(() => {
        setText(value)
        emitted.current = value
    }, [value])

    useEffect(() => {
        const timer = window.setTimeout(() => {
            if (text !== emitted.current) {
                emitted.current = text
                onChangeRef.current(text)
            }
        }, debounceMs)
        return () => window.clearTimeout(timer)
    }, [text, debounceMs])

    return (
        <div className={cn('relative', className)}>
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2" />
            <Input type="search" value={text} onChange={(e) => setText(e.target.value)} className="bg-card pl-10" {...props} />
        </div>
    )
}
