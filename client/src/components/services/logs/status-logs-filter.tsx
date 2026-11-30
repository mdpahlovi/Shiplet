import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { Check } from 'lucide-react'
import type { LogType } from './utils'
import { LOG_STYLES } from './utils'

export const LOG_PRIORITIES: Array<{ label: string; value: LogType }> = [
    { label: 'Info', value: 'info' },
    { label: 'Success', value: 'success' },
    { label: 'Warning', value: 'warning' },
    { label: 'Debug', value: 'debug' },
    { label: 'Error', value: 'error' },
]

interface StatusLogsFilterProps {
    value: LogType[]
    onValueChange: (value: LogType[]) => void
    title?: string
}

export function StatusLogsFilter({ value, onValueChange, title = 'Log type' }: StatusLogsFilterProps) {
    const selectedSet = new Set(value)
    const allSelected = selectedSet.size === 0
    const firstSelected = LOG_PRIORITIES.find((opt) => selectedSet.has(opt.value))

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button variant="outline" size="sm">
                        <span>{title}</span>
                        <Separator orientation="vertical" className="mx-1 my-auto h-4" />
                        <div className="flex items-center gap-1">
                            {allSelected || !firstSelected ? (
                                <Badge variant="secondary">All</Badge>
                            ) : (
                                <>
                                    <Badge variant="outline" className={LOG_STYLES[firstSelected.value].badgeClass}>
                                        {firstSelected.label}
                                    </Badge>
                                    {selectedSet.size > 1 ? <Badge variant="secondary">+{selectedSet.size - 1}</Badge> : null}
                                </>
                            )}
                        </div>
                    </Button>
                }
            />
            <DropdownMenuContent>
                <DropdownMenuGroup>
                    <DropdownMenuItem closeOnClick={false} onClick={() => onValueChange([])}>
                        <span
                            className={cn(
                                'border-primary flex size-4 items-center justify-center rounded border',
                                allSelected ? 'bg-primary text-primary-foreground' : 'opacity-40 [&_svg]:invisible',
                            )}
                        >
                            <Check className="size-3" />
                        </span>
                        <Badge variant="secondary">All</Badge>
                    </DropdownMenuItem>
                    {LOG_PRIORITIES.map((option) => {
                        const isSelected = selectedSet.has(option.value)
                        return (
                            <DropdownMenuItem
                                key={option.value}
                                closeOnClick={false}
                                onClick={() => {
                                    const next = new Set(selectedSet)
                                    if (isSelected) {
                                        next.delete(option.value)
                                    } else {
                                        next.add(option.value)
                                    }
                                    onValueChange(Array.from(next))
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
                                <Badge variant="outline" className={cn(LOG_STYLES[option.value].badgeClass)}>
                                    {option.label}
                                </Badge>
                            </DropdownMenuItem>
                        )
                    })}
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
