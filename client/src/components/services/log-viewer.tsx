import { Badge } from '@/components/ui/badge'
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
    info: 'text-sky-400',
    debug: 'text-zinc-400',
    warn: 'text-amber-400',
    error: 'text-rose-400 font-semibold',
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
        <div className={cn('border-border flex flex-col overflow-hidden rounded-xl border bg-zinc-950 text-zinc-100', className)}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/90 px-4 py-2.5">
                <div className="flex items-center gap-2.5">
                    <div className="flex items-center gap-1.5">
                        <span className="size-2.5 rounded-full bg-rose-500/80" />
                        <span className="size-2.5 rounded-full bg-amber-500/80" />
                        <span className="size-2.5 rounded-full bg-emerald-500/80" />
                    </div>
                    <span className="font-mono text-xs font-medium text-zinc-200">{title}</span>
                    {isStreaming ? (
                        <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-400">
                            <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
                            Live
                        </Badge>
                    ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 rounded-lg bg-zinc-950 p-0.5">
                        {(['all', 'info', 'warn', 'error', 'debug'] as const).map((lvl) => (
                            <button
                                key={lvl}
                                type="button"
                                onClick={() => setLevelFilter(lvl)}
                                className={cn(
                                    'rounded-md px-2 py-0.5 font-mono text-[11px] uppercase transition-colors',
                                    levelFilter === lvl ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200',
                                )}
                            >
                                {lvl}
                            </button>
                        ))}
                    </div>

                    <div className="relative w-44">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-zinc-500" />
                        <Input
                            size="sm"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Filter logs..."
                            className="h-7 rounded-lg border-zinc-800 bg-zinc-950 pl-8 text-xs text-zinc-100 placeholder:text-zinc-500"
                        />
                    </div>

                    <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => setFollow((f) => !f)}
                        className="text-zinc-300 hover:bg-zinc-800 hover:text-white"
                    >
                        {follow ? <Pause data-icon="inline-start" /> : <Play data-icon="inline-start" />}
                        {follow ? 'Following' : 'Paused'}
                    </Button>

                    <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={handleCopy}
                        className="text-zinc-300 hover:bg-zinc-800 hover:text-white"
                    >
                        <Copy data-icon="inline-start" />
                        Copy
                    </Button>
                </div>
            </div>

            <div ref={scrollRef} className="max-h-104 min-h-64 overflow-y-auto p-4 font-mono text-xs leading-relaxed">
                {filtered.length === 0 ? (
                    <p className="py-12 text-center text-zinc-500">{emptyMessage}</p>
                ) : (
                    <div className="flex flex-col gap-1">
                        {filtered.map((line, idx) => (
                            <div key={`${line.ts}-${idx}`} className="flex items-start gap-3 rounded px-1.5 py-0.5 hover:bg-zinc-900/70">
                                <span className="shrink-0 text-zinc-600 select-none">{line.ts.slice(11, 19)}</span>
                                <span className={cn('w-11 shrink-0 uppercase select-none', LEVEL_COLORS[line.level])}>
                                    {line.level}
                                </span>
                                <span className="break-all whitespace-pre-wrap text-zinc-200">{line.message}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}
