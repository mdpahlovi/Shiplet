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
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { Check } from 'lucide-react'
import type { TimeFilter } from './utils'

const TIME_RANGES: Array<{ label: string; value: TimeFilter }> = [
    { label: 'All time', value: 'all' },
    { label: 'Last hour', value: '1h' },
    { label: 'Last 6 hours', value: '6h' },
    { label: 'Last 24 hours', value: '24h' },
    { label: 'Last 7 days', value: '168h' },
    { label: 'Last 30 days', value: '720h' },
]

interface SinceLogsFilterProps {
    value: TimeFilter
    onValueChange: (value: TimeFilter) => void
    showTimestamp: boolean
    onTimestampChange: (show: boolean) => void
    title?: string
}

export function SinceLogsFilter({ value, onValueChange, showTimestamp, onTimestampChange, title = 'Time range' }: SinceLogsFilterProps) {
    const selectedLabel = TIME_RANGES.find((range) => range.value === value)?.label ?? 'All time'

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button variant="outline" size="sm">
                        <span>{title}</span>
                        <Separator orientation="vertical" className="mx-1 my-auto h-4" />
                        <Badge variant="secondary">{selectedLabel}</Badge>
                    </Button>
                }
            />
            <DropdownMenuContent>
                <DropdownMenuGroup>
                    {TIME_RANGES.map((range) => {
                        const isSelected = value === range.value
                        return (
                            <DropdownMenuItem
                                key={range.value}
                                onClick={() => {
                                    if (!isSelected) {
                                        onValueChange(range.value)
                                    }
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
                                <span>{range.label}</span>
                            </DropdownMenuItem>
                        )
                    })}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <div
                    className="flex items-center justify-between px-2 py-1.5"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                >
                    <span className="text-sm font-medium">Show timestamps</span>
                    <Switch checked={showTimestamp} onCheckedChange={onTimestampChange} />
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
