import { cn } from '@/lib/utils'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { TerminalLine } from './terminal-line'
import type { LogLine } from './utils'

const VERTICAL_PADDING = 16

interface VirtualLogListProps {
    logs: LogLine[]
    className?: string
    noTimestamp?: boolean
    searchTerm?: string
    children?: ReactNode
}

export function VirtualLogList({ logs, className, noTimestamp, searchTerm, children }: VirtualLogListProps) {
    const scrollRef = useRef<HTMLDivElement>(null)
    const [autoScroll, setAutoScroll] = useState(true)

    const virtualizer = useVirtualizer({
        count: logs.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => 20,
        overscan: 8,
        paddingStart: VERTICAL_PADDING,
        paddingEnd: VERTICAL_PADDING,
        scrollPaddingEnd: VERTICAL_PADDING,
    })

    function handleScroll() {
        if (!scrollRef.current) return
        const { scrollTop, scrollHeight, clientHeight } = scrollRef.current
        const isAtBottom = Math.abs(scrollHeight - scrollTop - clientHeight) < 16
        setAutoScroll(isAtBottom)
    }

    useEffect(() => {
        if (!autoScroll || logs.length === 0) return
        virtualizer.scrollToIndex(logs.length - 1, { align: 'end' })
    }, [logs, autoScroll, virtualizer])

    return (
        <div ref={scrollRef} onScroll={handleScroll} className={cn('border-border overflow-y-auto rounded-xl border px-4', className)}>
            {logs.length > 0 ? (
                <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
                    {virtualizer.getVirtualItems().map((item) => (
                        <div
                            key={item.key}
                            data-index={item.index}
                            ref={virtualizer.measureElement}
                            className="absolute top-0 left-0 w-full"
                            style={{ transform: `translateY(${item.start}px)` }}
                        >
                            <TerminalLine log={logs[item.index]} noTimestamp={noTimestamp} searchTerm={searchTerm} />
                        </div>
                    ))}
                </div>
            ) : (
                children
            )}
        </div>
    )
}
