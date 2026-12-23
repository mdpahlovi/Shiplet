import '@xterm/xterm/css/xterm.css'
import { Button } from '@/components/ui/button'
import { terminalApi, type TerminalClientMessage, type TerminalServerMessage, type TerminalShell } from '@/lib/api'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import { RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

type ConnectionStatus = 'connecting' | 'connected' | 'closed' | 'error'

const STATUS_META: Record<ConnectionStatus, { label: string; dotClass: string }> = {
    connecting: { label: 'Connecting…', dotClass: 'bg-amber-500' },
    connected: { label: 'Connected', dotClass: 'bg-emerald-500' },
    closed: { label: 'Disconnected', dotClass: 'bg-zinc-500' },
    error: { label: 'Error', dotClass: 'bg-muted' },
}

function parseServerMessage(raw: string): TerminalServerMessage | null {
    try {
        const parsed = JSON.parse(raw) as Partial<TerminalServerMessage> | null
        if (!parsed || typeof parsed !== 'object') return null
        if (parsed.type === 'ready') return { type: 'ready' }
        if ((parsed.type === 'exit' || parsed.type === 'error') && typeof parsed.message === 'string') {
            return { type: parsed.type, message: parsed.message }
        }
        return null
    } catch {
        return null
    }
}

interface PodTerminalProps {
    serviceId?: string
    podName: string
    container: string
    shell: TerminalShell
}

export function PodTerminal({ serviceId, podName, container, shell }: PodTerminalProps) {
    const containerRef = useRef<HTMLDivElement>(null)
    const terminalRef = useRef<Terminal | null>(null)
    const fitAddonRef = useRef<FitAddon | null>(null)
    const [status, setStatus] = useState<ConnectionStatus>('connecting')
    const [reconnectKey, setReconnectKey] = useState(0)

    useEffect(() => {
        const el = containerRef.current
        if (!el) return

        const term = new Terminal({
            cursorBlink: true,
            fontSize: 13,
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
            scrollback: 5000,
            theme: {
                background: '#0a0a0a',
                foreground: '#e5e5e5',
                cursor: '#e5e5e5',
                selectionBackground: 'rgba(255, 255, 255, 0.2)',
            },
        })

        const fitAddon = new FitAddon()
        term.loadAddon(fitAddon)
        term.loadAddon(new WebLinksAddon())
        term.open(el)

        term.attachCustomKeyEventHandler((event) => {
            if (event.type !== 'keydown') return true

            const key = event.key.toLowerCase()
            const hasCtrl = event.ctrlKey && !event.altKey && !event.metaKey

            if (hasCtrl && key === 'c' && (event.shiftKey || term.hasSelection())) {
                event.preventDefault()
                if (term.hasSelection()) {
                    void navigator.clipboard?.writeText(term.getSelection()).catch(() => {})
                    if (!event.shiftKey) term.clearSelection()
                }
                return false
            }

            if (hasCtrl && key === 'v') {
                return false
            }

            return true
        })

        try {
            fitAddon.fit()
        } catch {
            // Container may not be laid out yet
        }

        terminalRef.current = term
        fitAddonRef.current = fitAddon

        let rafId: number | null = null
        const observer = new ResizeObserver(() => {
            if (rafId !== null) cancelAnimationFrame(rafId)
            rafId = requestAnimationFrame(() => {
                try {
                    fitAddon.fit()
                } catch {
                    // Ignore fit errors during teardown/hidden layout
                }
            })
        })
        observer.observe(el)

        return () => {
            if (rafId !== null) cancelAnimationFrame(rafId)
            observer.disconnect()
            terminalRef.current = null
            fitAddonRef.current = null
            term.dispose()
        }
    }, [])

    useEffect(() => {
        const term = terminalRef.current
        if (!term) return

        let ready = false
        let ended = false

        term.reset()
        term.writeln(`\x1b[2mConnecting to ${podName}/${container}…\x1b[0m`)
        setStatus('connecting')

        const url = terminalApi.socketUrl({ serviceId, podName, container, shell }, { cols: term.cols || 80, rows: term.rows || 24 })
        const ws = new WebSocket(url)
        ws.binaryType = 'arraybuffer'

        const send = (msg: TerminalClientMessage) => {
            if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify(msg))
            }
        }

        ws.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) {
                term.write(new Uint8Array(event.data))
                return
            }
            if (typeof event.data !== 'string') return

            const msg = parseServerMessage(event.data)
            if (!msg) return

            if (msg.type === 'ready') {
                ready = true
                setStatus('connected')
                term.focus()
                return
            }

            if (msg.type === 'exit') {
                ended = true
                setStatus('closed')
                term.writeln(`\r\n\x1b[2m[${msg.message}]\x1b[0m`)
                return
            }

            if (msg.type === 'error') {
                ended = true
                setStatus('error')
                term.writeln(`\r\n\x1b[31m${msg.message}\x1b[0m`)
            }
        }

        ws.onclose = () => {
            if (ended) return
            if (!ready) {
                setStatus('error')
                term.writeln('\r\n\x1b[31mConnection closed. Make sure you are signed in and the pod is running.\x1b[0m')
            } else {
                setStatus('closed')
                term.writeln('\r\n\x1b[2m[Connection closed]\x1b[0m')
            }
        }

        const dataDisposable = term.onData((data) => {
            send({ type: 'input', data })
        })

        const resizeDisposable = term.onResize(({ cols, rows }) => {
            send({ type: 'resize', cols, rows })
        })

        const pingInterval = window.setInterval(() => {
            send({ type: 'ping' })
        }, 30_000)

        return () => {
            window.clearInterval(pingInterval)
            dataDisposable.dispose()
            resizeDisposable.dispose()
            ws.onmessage = null
            ws.onclose = null
            ws.close()
        }
    }, [serviceId, podName, container, shell, reconnectKey])

    const statusMeta = STATUS_META[status]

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
                <Button type="button" variant="ghost" size="xs" onClick={() => setReconnectKey((k) => k + 1)}>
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
