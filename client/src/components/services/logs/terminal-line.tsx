import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { FancyAnsi } from 'fancy-ansi'
import type { LogLine } from './utils'
import { escapeRegExp, getLogType } from './utils'

interface TerminalLineProps {
    log: LogLine
    noTimestamp?: boolean
    searchTerm?: string
}

const fancyAnsi = new FancyAnsi()

function renderMessageHtml(text: string, term: string): string {
    const htmlContent = fancyAnsi.toHtml(text)
    if (!term) return htmlContent

    const pattern = new RegExp(`(<[^>]+>)|(${escapeRegExp(term)})`, 'gi')
    return htmlContent.replace(pattern, (full, tag: string | undefined, matchedText: string | undefined) => {
        if (tag) return tag
        return `<mark class="rounded-xs bg-amber-300/80 px-0.5 font-semibold text-foreground dark:bg-amber-600/60">${matchedText ?? full}</mark>`
    })
}

export function TerminalLine({ log, noTimestamp, searchTerm }: TerminalLineProps) {
    const { timestamp, message, rawTimestamp } = log
    const { type, badgeClass, barClass, rowClass } = getLogType(message)

    const formattedTime = timestamp
        ? timestamp.toLocaleString([], {
              month: '2-digit',
              day: '2-digit',
              year: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
          })
        : '--- No time found ---'

    const square = <div className={cn('h-full min-h-4 w-1 shrink-0 rounded-full', barClass)} />

    return (
        <div className={cn('group flex flex-col gap-1 rounded-xs p-1 font-mono text-xs sm:flex-row sm:gap-2 sm:py-0.5', rowClass)}>
            <div className="flex shrink-0 items-start gap-x-2">
                {rawTimestamp ? (
                    <TooltipProvider delay={0}>
                        <Tooltip>
                            <TooltipTrigger render={square} />
                            <TooltipContent sideOffset={5}>{rawTimestamp}</TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                ) : (
                    square
                )}

                {!noTimestamp ? <span className="text-muted-foreground w-auto shrink-0 select-none">{formattedTime}</span> : null}

                <Badge variant="outline" className={cn('h-4 w-14 px-1 py-0 text-[10px] capitalize select-none', badgeClass)}>
                    {type}
                </Badge>
            </div>

            <span
                className="text-foreground font-mono break-all whitespace-pre-wrap transition-colors"
                dangerouslySetInnerHTML={{ __html: renderMessageHtml(message, searchTerm ?? '') }}
            />
        </div>
    )
}
