import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { toast } from '@/components/ui/toast'
import { servicesApi } from '@/lib/api'
import { Check, Copy, Download, RefreshCw, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { LineCountFilter } from './line-count-filter'
import { SinceLogsFilter } from './since-logs-filter'
import { StatusLogsFilter } from './status-logs-filter'
import type { LogType, TimeFilter } from './utils'
import { getLogType, parseLogs, sinceToSeconds } from './utils'
import { VirtualLogList } from './virtual-log-list'

interface PodLogsProps {
    serviceId: string
    releaseName: string
    podName?: string
    container?: string
    podStatus?: string
}

export function PodLogs({ serviceId, releaseName, podName, container, podStatus }: PodLogsProps) {
    const hasPod = Boolean(podName && container)

    const [rawLogs, setRawLogs] = useState('')
    const [lines, setLines] = useState<number>(100)
    const [search, setSearch] = useState<string>('')
    const [showTimestamp, setShowTimestamp] = useState(true)
    const [since, setSince] = useState<TimeFilter>('all')
    const [typeFilter, setTypeFilter] = useState<LogType[]>([])
    const [isLoading, setIsLoading] = useState(false)
    const [copied, setCopied] = useState(false)
    const [reconnectCount, setReconnectCount] = useState(0)

    const prevPodStatusRef = useRef<string | undefined>(podStatus)

    // Auto-reconnect if the pod transitions into Running while stream was inactive (e.g. after PodInitializing)
    useEffect(() => {
        if (prevPodStatusRef.current !== 'Running' && podStatus === 'Running' && hasPod) {
            setReconnectCount((c) => c + 1)
        }
        prevPodStatusRef.current = podStatus
    }, [podStatus, hasPod])

    function handleLinesChange(nextLines: number) {
        setRawLogs('')
        setLines(nextLines)
    }

    function handleSinceChange(nextSince: TimeFilter) {
        setRawLogs('')
        setSince(nextSince)
    }

    function handleReconnect() {
        setReconnectCount((c) => c + 1)
    }

    useEffect(() => {
        if (!podName || !container) {
            setRawLogs('')
            setIsLoading(false)
            return
        }

        let isCurrentConnection = true
        let noDataTimeout: NodeJS.Timeout | undefined

        setIsLoading(true)
        setRawLogs('')

        const streamUrl = servicesApi.logsStreamUrl(serviceId, {
            pod: podName,
            container,
            tail: lines,
            sinceSeconds: sinceToSeconds(since),
        })

        const eventSource = new EventSource(streamUrl, { withCredentials: true })

        const clearNoDataTimer = () => {
            if (noDataTimeout !== undefined) {
                clearTimeout(noDataTimeout)
                noDataTimeout = undefined
            }
        }

        const handleClose = () => {
            if (!isCurrentConnection) return
            eventSource.close()
            setIsLoading(false)
            clearNoDataTimer()
        }

        eventSource.onopen = () => {
            if (!isCurrentConnection) {
                eventSource.close()
                return
            }

            clearNoDataTimer()
            noDataTimeout = setTimeout(() => {
                if (isCurrentConnection) {
                    setIsLoading(false)
                }
            }, 2000)
        }

        eventSource.onmessage = (e) => {
            if (!isCurrentConnection) return

            setRawLogs((prev) => {
                const updated = prev + e.data
                const splitLines = updated.split('\n')
                if (splitLines.length > lines) {
                    return splitLines.slice(-lines).join('\n')
                }
                return updated
            })

            setIsLoading(false)
            clearNoDataTimer()
        }

        eventSource.addEventListener('done', handleClose)
        eventSource.onerror = handleClose

        return () => {
            isCurrentConnection = false
            clearNoDataTimer()
            eventSource.removeEventListener('done', handleClose)
            eventSource.close()
        }
    }, [serviceId, podName, container, lines, since, reconnectCount])

    const filteredLogs = useMemo(() => {
        const parsed = parseLogs(rawLogs)
        const lowerSearch = search.trim().toLowerCase()

        return parsed.filter((log) => {
            if (typeFilter.length > 0 && !typeFilter.includes(getLogType(log.message).type)) {
                return false
            }
            if (lowerSearch && !log.message.toLowerCase().includes(lowerSearch)) {
                return false
            }
            return true
        })
    }, [rawLogs, typeFilter, search])

    async function handleCopy() {
        if (filteredLogs.length === 0) return
        const logs = filteredLogs
            .map(({ timestamp, message }) => (showTimestamp ? `${timestamp?.toISOString() ?? 'No timestamp'} ${message}` : message))
            .join('\n')

        await navigator.clipboard.writeText(logs)
        setCopied(true)
        toast.add({ type: 'success', title: 'Logs copied to clipboard' })
        setTimeout(() => setCopied(false), 2000)
    }

    function handleDownload() {
        if (filteredLogs.length === 0) return
        const logs = filteredLogs.map(({ timestamp, message }) => `${timestamp?.toISOString() ?? 'No timestamp'} ${message}`).join('\n')

        const blob = new Blob([logs], { type: 'text/plain;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        const targetName = podName || releaseName || 'service'
        const isoDate = new Date().toISOString()
        anchor.href = url
        anchor.download = `${targetName}-${isoDate.slice(0, 10).replace(/-/g, '')}_${isoDate.slice(11, 19).replace(/:/g, '')}.log.txt`
        document.body.appendChild(anchor)
        anchor.click()
        document.body.removeChild(anchor)
        URL.revokeObjectURL(url)
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-2 sm:items-center">
                <div className="flex flex-wrap items-center gap-2">
                    <LineCountFilter value={lines} onValueChange={handleLinesChange} />
                    <SinceLogsFilter
                        value={since}
                        onValueChange={handleSinceChange}
                        showTimestamp={showTimestamp}
                        onTimestampChange={setShowTimestamp}
                    />
                    <StatusLogsFilter value={typeFilter} onValueChange={setTypeFilter} />
                    <div className="relative w-full sm:w-52">
                        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-3.5 -translate-y-1/2" />
                        <Input
                            type="search"
                            size="sm"
                            placeholder="Search logs..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="bg-background pl-9"
                        />
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {hasPod && !isLoading ? (
                        <Button variant="outline" size="sm" onClick={handleReconnect} title="Reconnect log stream">
                            <RefreshCw data-icon="inline-start" className="size-3.5" />
                            <span className="hidden lg:inline">Reconnect</span>
                        </Button>
                    ) : null}

                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopy()}
                        disabled={filteredLogs.length === 0}
                        title="Copy logs to clipboard"
                    >
                        {copied ? (
                            <Check data-icon="inline-start" className="size-3.5" />
                        ) : (
                            <Copy data-icon="inline-start" className="size-3.5" />
                        )}
                        <span className="hidden lg:inline">{copied ? 'Copied' : 'Copy'}</span>
                    </Button>

                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleDownload}
                        disabled={filteredLogs.length === 0}
                        title="Download logs as text file"
                    >
                        <Download data-icon="inline-start" className="size-3.5" />
                        <span className="hidden lg:inline">Download</span>
                    </Button>
                </div>
            </div>

            <VirtualLogList
                logs={filteredLogs}
                searchTerm={search.trim()}
                noTimestamp={!showTimestamp}
                className="h-[50vh] bg-[#fafafa] sm:h-144 dark:bg-[#050506]"
            >
                {isLoading ? (
                    <div className="text-muted-foreground flex h-full items-center justify-center gap-2">
                        <Spinner className="size-5" />
                        <span className="text-sm">Connecting to pod log stream...</span>
                    </div>
                ) : hasPod ? (
                    <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-1 px-6 text-center text-sm">
                        <span>No logs found</span>
                        {podStatus && podStatus !== 'Running' ? (
                            <span className="text-muted-foreground/80">
                                Pod status is currently <code className="font-mono">{podStatus}</code>. Logs will stream automatically once
                                ready.
                            </span>
                        ) : null}
                    </div>
                ) : (
                    <div className="text-muted-foreground flex h-full items-center justify-center px-8 text-center text-sm">
                        Select a pod above to view its logs. If none are listed, the service may still be provisioning.
                    </div>
                )}
            </VirtualLogList>
        </div>
    )
}
