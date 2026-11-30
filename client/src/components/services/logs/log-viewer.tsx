import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import type { LogLine } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useEffect, useRef, useState } from 'react'
import { Copy, Pause, Play, Search } from 'reicon-react'

type LogViewerProps = {
    lines: LogLine[]
    title?: string
    isStreaming?: boolean
    emptyMessage?: string
    className?: string
}

const LEVEL_COLORS: Record<LogLine['level'], string> = {
    info: 'text-primary',
    debug: 'text-muted-foreground',
    warn: 'text-foreground font-medium',
    error: 'text-destructive font-semibold',
}

export function LogViewer({
    lines,
    title = 'Container Output',
    isStreaming = false,
    emptyMessage = 'No log lines available.',
    className,
}: LogViewerProps) {
    const [search, setSearch] = useState('')
    const [levelFilter, setLevelFilter] = useState<'all' | LogLine['level']>('all')
    const [follow, setFollow] = useState(true)
    const scrollRef = useRef<HTMLDivElement>(null)

    const filtered = lines.filter((line) => {
        if (levelFilter !== 'all' && line.level !== levelFilter) return false
        if (search && !line.message.toLowerCase().includes(search.toLowerCase())) return false
        return true
    })

    useEffect(() => {
        if (follow && scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight
        }
    }, [filtered.length, follow])

    async function handleCopy() {
        const text = filtered.map((l) => `[${l.ts}] [${l.level.toUpperCase()}] ${l.message}`).join('\n')
        await navigator.clipboard.writeText(text)
        toast.add({ type: 'success', title: 'Logs copied to clipboard' })
    }

    return (
        <div className={cn('border-border bg-card text-card-foreground flex flex-col overflow-hidden rounded-lg border', className)}>
            <div className="border-border bg-muted/50 flex flex-wrap items-center gap-2 border-b p-4">
                <div className="bg-background flex items-center gap-1 rounded-full p-0.75">
                    {(['all', 'info', 'warn', 'error', 'debug'] as const).map((lvl) => (
                        <button
                            key={lvl}
                            type="button"
                            onClick={() => setLevelFilter(lvl)}
                            className={cn(
                                'flex h-5.5 items-center rounded-full px-3 text-xs font-medium transition-colors',
                                levelFilter === lvl
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {lvl}
                        </button>
                    ))}
                </div>

                <div className="relative w-44">
                    <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
                    <Input
                        size="xs"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Filter logs..."
                        className="bg-background pl-7.5"
                    />
                </div>

                <Button type="button" variant="ghost" size="xs" onClick={() => setFollow((f) => !f)}>
                    {follow ? <Pause data-icon="inline-start" /> : <Play data-icon="inline-start" />}
                    {follow ? 'Following' : 'Paused'}
                </Button>

                <Button type="button" variant="ghost" size="xs" onClick={handleCopy}>
                    <Copy data-icon="inline-start" />
                    Copy
                </Button>
            </div>

            <div ref={scrollRef} className="max-h-104 min-h-64 overflow-y-auto p-4 font-mono text-xs leading-relaxed">
                {filtered.length === 0 ? (
                    <p className="text-muted-foreground py-12 text-center">{emptyMessage}</p>
                ) : (
                    <div className="flex flex-col gap-1">
                        {filtered.map((line, idx) => (
                            <div key={`${line.ts}-${idx}`} className="hover:bg-muted/60 flex items-start gap-3 rounded px-1.5 py-0.5">
                                <span className="text-muted-foreground shrink-0 select-none">{line.ts.slice(11, 19)}</span>
                                <span className={cn('w-11 shrink-0 select-none', LEVEL_COLORS[line.level])}>{line.level}</span>
                                <span className="text-foreground break-all whitespace-pre-wrap">{line.message}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}
