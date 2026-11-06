export function formatRelativeTime(iso: string | null | undefined): string {
    if (!iso) return 'Never'
    const diffMs = Date.now() - new Date(iso).getTime()
    const sec = Math.max(1, Math.floor(diffMs / 1000))
    if (sec < 60) return `${sec}s ago`
    const min = Math.floor(sec / 60)
    if (min < 60) return `${min}m ago`
    const hr = Math.floor(min / 60)
    if (hr < 24) return `${hr}h ago`
    const days = Math.floor(hr / 24)
    if (days < 30) return `${days}d ago`
    return new Date(iso).toLocaleDateString()
}

export function formatDuration(startedAt: string | null, finishedAt: string | null): string {
    if (!startedAt) return '—'
    const end = finishedAt ? new Date(finishedAt).getTime() : Date.now()
    const totalSec = Math.max(1, Math.round((end - new Date(startedAt).getTime()) / 1000))
    if (totalSec < 60) return `${totalSec}s`
    const m = Math.floor(totalSec / 60)
    const s = totalSec % 60
    return `${m}m ${s}s`
}

export function formatBytes(bytes: number): string {
    if (!bytes) return '0 B'
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
    const val = bytes / Math.pow(1024, i)
    return `${val.toFixed(val >= 10 || i === 0 ? 0 : 1)} ${units[i]}`
}
