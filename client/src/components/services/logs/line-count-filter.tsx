import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { Check, Hash } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

const LINE_COUNT_OPTIONS = [
    { label: '100 lines', value: 100 },
    { label: '300 lines', value: 300 },
    { label: '500 lines', value: 500 },
    { label: '1000 lines', value: 1000 },
    { label: '5000 lines', value: 5000 },
] as const

interface LineCountFilterProps {
    value: number
    onValueChange: (value: number) => void
    title?: string
}

function clampLines(num: number): number {
    return Math.min(10000, Math.max(1, num))
}

export function LineCountFilter({ value, onValueChange, title = 'Limit to' }: LineCountFilterProps) {
    const [open, setOpen] = useState(false)
    const [inputValue, setInputValue] = useState('')
    const timerRef = useRef<number | null>(null)

    useEffect(() => {
        return () => {
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current)
            }
        }
    }, [])

    function applyCustomValue(raw: string, closeMenu: boolean) {
        const parsed = Number.parseInt(raw.replace(/[^0-9]/g, ''), 10)
        if (!Number.isNaN(parsed) && parsed > 0) {
            const clamped = clampLines(parsed)
            if (clamped !== value) {
                onValueChange(clamped)
            }
            if (closeMenu) {
                setInputValue('')
                setOpen(false)
            }
        }
    }

    function handleInputChange(next: string) {
        setInputValue(next)
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current)
        }
        timerRef.current = window.setTimeout(() => {
            applyCustomValue(next, false)
        }, 500)
    }

    const displayValue = LINE_COUNT_OPTIONS.find((opt) => opt.value === value)?.label ?? `${value} lines`

    return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger
                render={
                    <Button variant="outline" size="sm">
                        <span>{title}</span>
                        <Separator orientation="vertical" className="mx-1 my-auto h-4" />
                        <Badge variant="secondary">{displayValue}</Badge>
                    </Button>
                }
            />
            <DropdownMenuContent>
                <div className="flex items-center gap-2 px-2 py-1.5">
                    <Hash className="text-muted-foreground size-3.5 shrink-0" />
                    <input
                        type="text"
                        inputMode="numeric"
                        placeholder="Custom lines (1–10000)"
                        value={inputValue}
                        onChange={(e) => handleInputChange(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key !== 'Escape') {
                                e.stopPropagation()
                            }
                            if (e.key === 'Enter') {
                                e.preventDefault()
                                if (timerRef.current !== null) {
                                    window.clearTimeout(timerRef.current)
                                }
                                applyCustomValue(inputValue, true)
                            }
                        }}
                        className="placeholder:text-muted-foreground w-full bg-transparent text-sm outline-none"
                    />
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    {LINE_COUNT_OPTIONS.map((option) => {
                        const isSelected = value === option.value
                        return (
                            <DropdownMenuItem
                                key={option.value}
                                onClick={() => {
                                    if (option.value !== value) {
                                        onValueChange(option.value)
                                    }
                                    setInputValue('')
                                    setOpen(false)
                                }}
                            >
                                <span
                                    className={cn(
                                        'border-primary flex size-4 items-center justify-center rounded border',
                                        isSelected ? 'bg-primary text-primary-foreground' : 'opacity-40 [&_svg]:invisible',
                                    )}
                                >
                                    <Check className="size-3" />
                                </span>
                                <span>{option.label}</span>
                            </DropdownMenuItem>
                        )
                    })}
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
