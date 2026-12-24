import { Button } from '@/components/ui/button'
import { terminalApi, type TerminalShell } from '@/lib/api'
import { RefreshCw } from 'lucide-react'
import { useCallback } from 'react'
import { useTerminal } from './use-terminal'

interface PodTerminalProps {
    serviceId?: string
    podName: string
    container: string
    shell: TerminalShell
}

export function PodTerminal({ serviceId, podName, container, shell }: PodTerminalProps) {
    const getSocketUrl = useCallback(
        (size: { cols: number; rows: number }) => terminalApi.podSocketUrl({ serviceId, podName, container, shell }, size),
        [serviceId, podName, container, shell],
    )

    const { containerRef, statusMeta, reconnect } = useTerminal({
        getSocketUrl,
        connectingMessage: `Connecting to ${podName}/${container}…`,
        connectErrorMessage: 'Connection closed. Make sure you are signed in and the pod is running.',
    })

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border">
            <div className="flex items-center justify-between gap-4 border-b px-3 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                    <span className={`size-2 shrink-0 rounded-full ${statusMeta.dotClass}`} />
                    <span className="font-medium">{statusMeta.label}</span>
                    <span className="truncate font-mono">
                        {podName} / {container}
                    </span>
                </div>
                <Button type="button" variant="ghost" size="xs" onClick={reconnect}>
                    <RefreshCw className="size-3.5" />
                    Reconnect
                </Button>
            </div>
            <div className="relative min-h-112 flex-1 overflow-hidden">
                <div ref={containerRef} className="absolute inset-2 overflow-hidden" />
            </div>
        </div>
    )
}
