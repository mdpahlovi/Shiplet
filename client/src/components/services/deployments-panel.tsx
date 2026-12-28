import { LineCountFilter } from '@/components/services/logs/line-count-filter'
import { StatusLogsFilter } from '@/components/services/logs/status-logs-filter'
import type { LogType } from '@/components/services/logs/utils'
import { getLogType, parseLogs } from '@/components/services/logs/utils'
import { VirtualLogList } from '@/components/services/logs/virtual-log-list'
import { DeploymentStatusBadge } from '@/components/shared/status-badge'
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { toast } from '@/components/ui/toast'
import type { ErrorResponse, ServiceDeployment } from '@/lib/api'
import { applicationsApi } from '@/lib/api'
import { formatDuration, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Download, GitBranch, RefreshCw, Rocket, Search, Terminal, XCircle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Trash } from 'reicon-react'

function appendLogChunk(previous: string, chunk: string, limit: number) {
    const updated = previous + chunk
    const splitLines = updated.split('\n')
    if (splitLines.length > limit) {
        return splitLines.slice(-limit).join('\n')
    }
    return updated
}

function BuildLogsViewer({ serviceId, deployment }: { serviceId: string; deployment: ServiceDeployment }) {
    const isRunning = deployment.status === 'running'
    const persistedLogs = isRunning ? undefined : deployment.logs

    const [rawLogs, setRawLogs] = useState('')
    const [lines, setLines] = useState<number>(100)
    const [search, setSearch] = useState<string>('')
    const [typeFilter, setTypeFilter] = useState<LogType[]>([])
    const [isLoading, setIsLoading] = useState(false)
    const [copied, setCopied] = useState(false)
    const [reconnectCount, setReconnectCount] = useState(0)

    // Build pod may not be ready yet, so the stream can end empty. Retry until logs arrive.
    useEffect(() => {
        if (!isRunning || rawLogs) return
        const t = setTimeout(() => setReconnectCount((c) => c + 1), 1500)
        return () => clearTimeout(t)
    }, [isRunning, rawLogs, reconnectCount])

    function handleLinesChange(nextLines: number) {
        setRawLogs('')
        setLines(nextLines)
    }

    function handleReconnect() {
        setReconnectCount((c) => c + 1)
    }

    useEffect(() => {
        let isCurrentConnection = true
        let noDataTimeout: NodeJS.Timeout | undefined

        setIsLoading(true)
        setRawLogs(persistedLogs ?? '')

        if (!isRunning) {
            setIsLoading(false)
            return
        }

        const streamUrl = applicationsApi.deploymentLogsStreamUrl(serviceId, deployment.id, { tail: lines })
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

            const chunk = typeof e.data === 'string' ? e.data : ''
            if (chunk) {
                setRawLogs((prev) => appendLogChunk(prev, chunk, lines))
            }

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
    }, [serviceId, deployment.id, isRunning, persistedLogs, lines, reconnectCount])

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
        const logs = filteredLogs.map(({ timestamp, message }) => `${timestamp?.toISOString() ?? 'No timestamp'} ${message}`).join('\n')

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
        const targetName = `build-${deployment.commit.slice(0, 7)}`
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
                    {isRunning && !isLoading ? (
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

            <VirtualLogList logs={filteredLogs} searchTerm={search.trim()} className="h-[50vh] bg-[#fafafa] sm:h-144 dark:bg-[#050506]">
                {isLoading ? (
                    <div className="text-muted-foreground flex h-full items-center justify-center gap-2">
                        <Spinner className="size-5" />
                        <span className="text-sm">Connecting to build log stream...</span>
                    </div>
                ) : isRunning ? (
                    <div className="text-muted-foreground flex h-full items-center justify-center px-8 text-center text-sm">
                        No logs found
                    </div>
                ) : (
                    <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-1 px-6 text-center text-sm">
                        <span>No logs found</span>
                        <span className="text-muted-foreground/80">
                            Deployment status is currently <code className="font-mono">{deployment.status}</code>.
                        </span>
                    </div>
                )}
            </VirtualLogList>
        </div>
    )
}

export function DeploymentsPanel({ serviceId, canManage }: { serviceId: string; canManage: boolean }) {
    const queryClient = useQueryClient()
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<ServiceDeployment | null>(null)
    const prevStatusRef = useRef<string | undefined>(undefined)

    const { data: deploymentsData } = useQuery({
        queryKey: ['service-deployments', serviceId],
        queryFn: () => applicationsApi.deployments(serviceId),
        refetchInterval: (query) => (query.state.data?.data.data.some((d) => d.status === 'running') ? 5000 : 10000),
    })
    const deployments = deploymentsData?.data.data ?? []

    useEffect(() => {
        if (deployments.length === 0) {
            if (selectedId !== null) setSelectedId(null)
            return
        }
        if (!selectedId || !deployments.some((d) => d.id === selectedId)) {
            setSelectedId(deployments[0].id)
        }
    }, [deployments, selectedId])

    const activeId = selectedId && deployments.some((d) => d.id === selectedId) ? selectedId : (deployments.at(0)?.id ?? null)

    const { data: detailData } = useQuery({
        queryKey: ['service-deployment', serviceId, activeId],
        queryFn: () => applicationsApi.deployment(serviceId, activeId ?? ''),
        enabled: Boolean(activeId),
        refetchInterval: (query) => (query.state.data?.data.data.status === 'running' ? 3000 : false),
    })
    const detail = detailData?.data.data

    useEffect(() => {
        if (prevStatusRef.current === 'running' && detail?.status && detail.status !== 'running') {
            void queryClient.invalidateQueries({ queryKey: ['service-deployments', serviceId] })
            void queryClient.invalidateQueries({ queryKey: ['service-resource', serviceId] })
        }
        prevStatusRef.current = detail?.status
    }, [detail?.status, queryClient, serviceId])

    const cancelMutation = useMutation({
        mutationFn: (deploymentId: string) => applicationsApi.cancelDeployment(serviceId, deploymentId),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['service-deployments', serviceId] })
            await queryClient.invalidateQueries({ queryKey: ['service-deployment', serviceId, activeId] })
            toast.add({ type: 'info', title: 'Deployment cancelled' })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to cancel deployment', description: error.message })
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (deploymentId: string) => applicationsApi.deleteDeployment(serviceId, deploymentId),
        onSuccess: async (response, deletedId) => {
            await queryClient.invalidateQueries({ queryKey: ['service-deployments', serviceId] })
            queryClient.removeQueries({ queryKey: ['service-deployment', serviceId, deletedId] })
            setDeleteTarget(null)
            toast.add({ type: 'info', title: 'Deployment deleted', description: response.data.message })
        },
        onError: (error: ErrorResponse) => {
            toast.add({ type: 'error', title: 'Failed to delete deployment', description: error.message })
        },
    })

    return (
        <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <Card className="lg:col-span-5">
                    <CardHeader>
                        <CardTitle>Deployments</CardTitle>
                        <CardDescription>{deployments.length} total builds</CardDescription>
                    </CardHeader>

                    <CardContent className="max-h-128 overflow-y-auto">
                        {deployments.length === 0 ? (
                            <Empty>
                                <EmptyHeader>
                                    <EmptyMedia variant="icon">
                                        <Rocket />
                                    </EmptyMedia>
                                    <EmptyTitle>No deployments yet</EmptyTitle>
                                    <EmptyDescription>
                                        Trigger your first deployment to build and roll out the application.
                                    </EmptyDescription>
                                </EmptyHeader>
                            </Empty>
                        ) : (
                            deployments.map((dep) => {
                                const selected = dep.id === activeId
                                return (
                                    <button
                                        key={dep.id}
                                        type="button"
                                        onClick={() => setSelectedId(dep.id)}
                                        className={cn(
                                            'flex flex-col gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors',
                                            selected
                                                ? 'border-primary bg-primary/5 ring-primary/30 ring-1'
                                                : 'border-border bg-card hover:bg-muted/50',
                                        )}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-sm font-medium">{dep.title}</span>
                                            <DeploymentStatusBadge status={dep.status} />
                                        </div>

                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 overflow-hidden">
                                                <Badge variant="secondary" className="font-mono">
                                                    {dep.commit.slice(0, 7)}
                                                </Badge>
                                                <Badge variant="outline">
                                                    <GitBranch className="size-3" />
                                                    {dep.branch}
                                                </Badge>
                                                <Badge variant="outline">{dep.trigger}</Badge>
                                            </div>
                                            <span className="text-muted-foreground text-xs whitespace-nowrap">
                                                {formatRelativeTime(dep.createdAt)} · {formatDuration(dep.startedAt, dep.finishedAt)}
                                            </span>
                                        </div>
                                    </button>
                                )
                            })
                        )}
                    </CardContent>
                </Card>

                <div className="flex flex-col gap-4 lg:col-span-7">
                    {detail ? (
                        <>
                            <Card size="sm">
                                <div className="flex flex-col gap-2 px-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <CardTitle>{detail.title}</CardTitle>
                                        <div className="flex items-center gap-2">
                                            <DeploymentStatusBadge status={detail.status} />
                                            {canManage ? (
                                                detail.status === 'running' ? (
                                                    <Button
                                                        variant="destructive"
                                                        size="xs"
                                                        onClick={() => cancelMutation.mutate(detail.id)}
                                                        disabled={cancelMutation.isPending}
                                                    >
                                                        <XCircle data-icon="inline-start" />
                                                        Cancel
                                                    </Button>
                                                ) : (
                                                    <Button
                                                        variant="destructive"
                                                        size="icon-xs"
                                                        title="Delete deployment"
                                                        aria-label={`Delete deployment ${detail.title}`}
                                                        onClick={() => setDeleteTarget(detail)}
                                                        disabled={deleteMutation.isPending}
                                                    >
                                                        <Trash />
                                                    </Button>
                                                )
                                            ) : null}
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 overflow-hidden">
                                            <Badge variant="secondary" className="font-mono">
                                                {detail.commit.slice(0, 7)}
                                            </Badge>
                                            <Badge variant="outline">
                                                <GitBranch className="size-3" />
                                                {detail.branch}
                                            </Badge>
                                            <Badge variant="outline">{detail.trigger}</Badge>
                                            {detail.jobName ? (
                                                <Badge variant="outline" className="font-mono">
                                                    {detail.jobName}
                                                </Badge>
                                            ) : null}
                                        </div>
                                        <span className="text-muted-foreground text-xs whitespace-nowrap">
                                            {formatRelativeTime(detail.createdAt)} · {formatDuration(detail.startedAt, detail.finishedAt)}
                                        </span>
                                    </div>
                                </div>
                            </Card>

                            <BuildLogsViewer serviceId={serviceId} deployment={detail} />
                        </>
                    ) : (
                        <Card>
                            <CardContent>
                                <Empty>
                                    <EmptyHeader>
                                        <EmptyMedia variant="icon">
                                            <Terminal />
                                        </EmptyMedia>
                                        <EmptyTitle>No deployment selected</EmptyTitle>
                                        <EmptyDescription>
                                            Select a deployment from the history to inspect its build output.
                                        </EmptyDescription>
                                    </EmptyHeader>
                                </Empty>
                            </CardContent>
                        </Card>
                    )}
                </div>
            </div>

            <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
                <AlertDialogContent className="bg-card">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete deployment?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently remove deployment <code className="font-mono">{deleteTarget?.commit.slice(0, 7)}</code>{' '}
                            and its build logs from history.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={deleteMutation.isPending || !deleteTarget}
                            onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
                        >
                            {deleteMutation.isPending ? 'Deleting...' : 'Delete Deployment'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    )
}
