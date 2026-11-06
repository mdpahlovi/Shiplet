/** Small helpers shared by the mock backend. */

export const uid = (prefix = '') => `${prefix}${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`

export const now = () => new Date().toISOString()

export const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

export const hoursAgo = (h: number) => minutesAgo(h * 60)

export const daysAgo = (d: number) => minutesAgo(d * 60 * 24)

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Deterministic 32-bit hash for pseudo-random but stable values. */
export function hash(input: string): number {
    let h = 2166136261
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i)
        h = Math.imul(h, 16777619)
    }
    return h >>> 0
}

/** Seeded random in [0, 1). */
export const seeded = (input: string) => (hash(input) % 10_000) / 10_000

export const pick = <T>(items: readonly T[], seed: string): T => items[hash(seed) % items.length]

export const slugify = (value: string) =>
    value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)

export const randomSha = () => Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join('')

export const randomPassword = (length = 24) => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
    return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
}
