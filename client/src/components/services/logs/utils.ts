import type { ServicePod } from '@/lib/api'

export type LogType = 'error' | 'warning' | 'success' | 'info' | 'debug'
export type TimeFilter = 'all' | '1h' | '6h' | '24h' | '168h' | '720h'

export interface LogLine {
    rawTimestamp: string | null
    timestamp: Date | null
    message: string
}

export interface LogStyle {
    type: LogType
    badgeClass: string
    barClass: string
    rowClass: string
}

export const LOG_STYLES: Record<LogType, LogStyle> = {
    error: {
        type: 'error',
        badgeClass: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20',
        barClass: 'bg-red-500/50',
        rowClass: 'bg-red-500/10 hover:bg-red-500/15',
    },
    warning: {
        type: 'warning',
        badgeClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20',
        barClass: 'bg-amber-500/50',
        rowClass: 'bg-yellow-500/10 hover:bg-yellow-500/15',
    },
    debug: {
        type: 'debug',
        badgeClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/20',
        barClass: 'bg-yellow-500/50',
        rowClass: 'bg-orange-500/10 hover:bg-orange-500/15',
    },
    success: {
        type: 'success',
        badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
        barClass: 'bg-emerald-500/50',
        rowClass: 'hover:bg-muted/60',
    },
    info: {
        type: 'info',
        badgeClass: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/20',
        barClass: 'bg-blue-600/50',
        rowClass: 'hover:bg-muted/60',
    },
}

export function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function sinceToSeconds(since: TimeFilter): number | undefined {
    switch (since) {
        case '1h':
            return 3600
        case '6h':
            return 21600
        case '24h':
            return 86400
        case '168h':
            return 604800
        case '720h':
            return 2592000
        case 'all':
            return undefined
    }
}

export function resolvePodSelection(currentPod: string | undefined, pods: readonly ServicePod[] | undefined): string | undefined {
    if (!pods || pods.length === 0) return undefined
    if (currentPod && pods.some((pod) => pod.name === currentPod)) {
        return currentPod
    }
    return pods[0]?.name
}

export function resolveContainerSelection(currentContainer: string | undefined, pod: ServicePod | undefined): string | undefined {
    if (!pod) return undefined
    const allContainers = [...pod.containers, ...pod.initContainers]
    if (allContainers.length === 0) return undefined
    if (currentContainer && allContainers.includes(currentContainer)) {
        return currentContainer
    }
    return pod.containers[0] ?? pod.initContainers[0]
}

export function podStatusBadgeClass(status: string): string {
    const green = 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
    const red = 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20'
    const blue = 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/20'
    const amber = 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20'

    if (status === 'Running') return green
    if (status === 'Completed' || status === 'Succeeded') return 'bg-muted text-muted-foreground border-border'

    if (status.startsWith('Init:')) {
        return /^Init:\d+\/\d+$/.test(status) ? blue : red
    }
    if (status === 'PodInitializing') return blue

    if (status === 'Pending' || status === 'ContainerCreating' || status === 'SchedulingGated' || status === 'NotReady') {
        return amber
    }

    if (status === 'Unknown' || status === '') return 'bg-muted text-muted-foreground border-border'
    return red
}

export function parseLogs(logString: string): LogLine[] {
    const logRegex =
        /^(?:(?<lineNumber>\d+)\s+)?(?<timestamp>(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z|\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} UTC))?\s*(?<message>[\s\S]*)$/

    return logString
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')
        .map((line) => {
            const match = line.match(logRegex)
            if (!match) return null

            const { timestamp, message } = match.groups ?? {}

            if (!message?.trim()) return null

            return {
                rawTimestamp: timestamp ?? null,
                timestamp: timestamp ? new Date(timestamp.replace(' UTC', 'Z')) : null,
                message: message.trim(),
            }
        })
        .filter((log) => log !== null)
}

const LEVEL_NAME_TO_TYPE: Record<string, LogType> = {
    trace: 'debug',
    debug: 'debug',
    info: 'info',
    information: 'info',
    notice: 'info',
    warn: 'warning',
    warning: 'warning',
    error: 'error',
    err: 'error',
    fatal: 'error',
    critical: 'error',
    panic: 'error',
    alert: 'error',
    emergency: 'error',
}

function numericLevelToType(level: number): LogType {
    // pino/bunyan scale: 10=trace 20=debug 30=info 40=warn 50=error 60=fatal
    if (level >= 50) return 'error'
    if (level >= 40) return 'warning'
    if (level >= 30) return 'info'
    if (level >= 10) return 'debug'
    // syslog/GELF scale: 0=emergency ... 7=debug
    if (level <= 3) return 'error'
    if (level === 4) return 'warning'
    if (level <= 6) return 'info'
    return 'debug'
}

function getExplicitLevelType(message: string): LogType | null {
    const jsonStringMatch = message.match(/"(?:level|severity|log\.level|loglevel)"\s*:\s*"([a-z]+)"/i)
    if (jsonStringMatch?.[1]) {
        return LEVEL_NAME_TO_TYPE[jsonStringMatch[1].toLowerCase()] ?? null
    }

    const jsonNumericMatch = message.match(/"level"\s*:\s*(\d{1,2})\b/)
    if (jsonNumericMatch?.[1]) {
        return numericLevelToType(Number(jsonNumericMatch[1]))
    }

    const logfmtMatch = message.match(/(?:^|\s)(?:level|severity)=([a-z]+)\b/i)
    if (logfmtMatch?.[1]) {
        return LEVEL_NAME_TO_TYPE[logfmtMatch[1].toLowerCase()] ?? null
    }

    return null
}

export function getLogType(message: string): LogStyle {
    const explicitType = getExplicitLevelType(message)
    if (explicitType) return LOG_STYLES[explicitType]

    const statusMatch = message.match(/"statusCode"\s*:\s*"?(\d{3})"?/)
    if (statusMatch) {
        const statusCode = Number(statusMatch[1])
        if (statusCode >= 500) return LOG_STYLES.error
        if (statusCode >= 400) return LOG_STYLES.warning
        if (statusCode >= 200 && statusCode < 300) return LOG_STYLES.success
        return LOG_STYLES.info
    }

    const lowerMessage = message.toLowerCase()

    if (
        /(?:^|\s)(?:info|inf|information):?\s/i.test(lowerMessage) ||
        /\[(?:info|information)\]/i.test(lowerMessage) ||
        /\b(?:status|state|current|progress)\b:?\s/i.test(lowerMessage) ||
        /\b(?:processing|executing|performing)\b/i.test(lowerMessage)
    ) {
        return LOG_STYLES.info
    }

    // Key/value pairs that explicitly report a non-error (e.g. "error: none",
    // "failed: false") must not trigger the error keyword patterns below
    const nonErrorColonPairs = /\b(?:error|err|errors|failed|failure|failures)\s*:\s*(?:none|null|nil|false|0|no|-|""|'')(?=[,;.)\]]|$)/gi
    const nonErrorLogfmtPairs =
        /\b(?:error|err|errors|failed|failure|failures)\s*=\s*(?:none|null|nil|false|0|no|-|""|'')(?=[\s,;.)\]]|$)/gi
    const errorScope = lowerMessage.replace(nonErrorColonPairs, '').replace(nonErrorLogfmtPairs, '')

    if (
        /(?:^|\s)(?:error|err):?\s/i.test(errorScope) ||
        /\b(?:exception|failed|failure)\b/i.test(errorScope) ||
        /(?:stack\s?trace):\s*$/i.test(errorScope) ||
        /^\s*at\s+[\w.]+\s*\(?.+:\d+:\d+\)?/.test(errorScope) ||
        /\b(?:uncaught|unhandled)\s+(?:exception|error)\b/i.test(errorScope) ||
        /Error:\s.*(?:in|at)\s+.*:\d+(?::\d+)?/.test(errorScope) ||
        /\b(?:errno|code):\s*(?:\d+|[A-Z_]+)\b/i.test(errorScope) ||
        /\[(?:error|err|fatal)\]/i.test(errorScope) ||
        /\b(?:crash|critical|fatal)\b/i.test(errorScope) ||
        /\b(?:fail(?:ed|ure)?|broken|dead)\b/i.test(errorScope)
    ) {
        return LOG_STYLES.error
    }

    if (
        /(?:^|\s)(?:warning|warn):?\s/i.test(lowerMessage) ||
        /\[(?:warn(?:ing)?|attention)\]/i.test(lowerMessage) ||
        /(?:deprecated|obsolete)\s+(?:since|in|as\s+of)/i.test(lowerMessage) ||
        /\b(?:caution|attention|notice):\s/i.test(lowerMessage) ||
        /(?:might|may|could)\s+(?:not|cause|lead\s+to)/i.test(lowerMessage) ||
        /(?:!+\s*(?:warning|caution|attention)\s*!+)/i.test(lowerMessage) ||
        /\b(?:deprecated|obsolete)\b/i.test(lowerMessage) ||
        /\b(?:unstable|experimental)\b/i.test(lowerMessage) ||
        /⚠|⚠️/i.test(lowerMessage)
    ) {
        return LOG_STYLES.warning
    }

    if (
        /(?:successfully|complete[d]?)\s+(?:initialized|started|completed|created|done|deployed)/i.test(lowerMessage) ||
        /\[(?:success|ok|done)\]/i.test(lowerMessage) ||
        /(?:listening|running)\s+(?:on|at)\s+(?:port\s+)?\d+/i.test(lowerMessage) ||
        /(?:connected|established|ready)\s+(?:to|for|on)/i.test(lowerMessage) ||
        /\b(?:loaded|mounted|initialized)\s+successfully\b/i.test(lowerMessage) ||
        /✓|√|✅|\[ok\]|done!/i.test(lowerMessage) ||
        /\b(?:success(?:ful)?|completed|ready)\b/i.test(lowerMessage) ||
        /\b(?:started|starting|active)\b/i.test(lowerMessage)
    ) {
        return LOG_STYLES.success
    }

    if (
        /(?:^|\s)(?:info|inf):?\s/i.test(lowerMessage) ||
        /\[(info|log|debug|trace|server|db|api|http|request|response)\]/i.test(lowerMessage) ||
        /\b(?:version|config|import|load|get|HTTP|PATCH|POST|debug)\b:?/i.test(lowerMessage)
    ) {
        return LOG_STYLES.debug
    }

    return LOG_STYLES.info
}
