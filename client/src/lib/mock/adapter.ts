import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { AxiosError } from 'axios'
import { getSessionQuery } from '../auth'
import { tick } from './handlers'
import { HttpError, match } from './router'
import { sleep } from './utils'

/**
 * Axios adapter that serves `/api/v1/*` from the in-memory mock backend.
 * Responses use the same envelope a real server returns: `{ success, message, data }`.
 */
export const mockAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
    await sleep(150 + Math.random() * 250)

    const url = new URL(config.url ?? '', 'http://mock.local')
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const query = new URLSearchParams(url.search)
    for (const [k, v] of Object.entries(config.params ?? {})) {
        if (v !== undefined && v !== null && v !== '') query.set(k, String(v))
    }
    const method = (config.method ?? 'get').toUpperCase()
    const body = typeof config.data === 'string' && config.data ? JSON.parse(config.data) : config.data

    const respond = (status: number, data: unknown) => {
        const response = { data, status, statusText: String(status), headers: {}, config, request: {} }
        if (status >= 400) {
            throw new AxiosError((data as { message: string }).message, String(status), config, {}, response)
        }
        return response
    }

    const session = await getSessionQuery()
    if (!session) return respond(401, { success: false, message: 'Unauthorized' })

    const found = match(method, path)
    if (!found) return respond(404, { success: false, message: `No mock route for ${method} ${path}` })

    try {
        tick()
        const data = await found.handler({ params: found.params, query, body })
        tick()
        // Clone so UI code can never mutate the mock DB by reference
        return respond(200, { success: true, message: 'OK', data: data === undefined ? null : structuredClone(data) })
    } catch (error) {
        if (error instanceof HttpError) return respond(error.status, { success: false, message: error.message })
        throw error
    }
}
