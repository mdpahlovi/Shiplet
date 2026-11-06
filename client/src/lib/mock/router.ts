/** Tiny path router used by the mock axios adapter. */

export class HttpError extends Error {
    constructor(
        public status: number,
        message: string,
    ) {
        super(message)
    }
}

export type RequestContext = {
    params: Record<string, string>
    query: URLSearchParams
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    body: any
}

export type Handler = (ctx: RequestContext) => unknown

type Route = { method: string; regex: RegExp; keys: string[]; handler: Handler }

const routes: Route[] = []

function compile(path: string) {
    const keys: string[] = []
    const pattern = path.replace(/\//g, '\\/').replace(/:(\w+)/g, (_, key: string) => {
        keys.push(key)
        return '([^/]+)'
    })
    return { regex: new RegExp(`^${pattern}\\/?$`), keys }
}

export function route(method: string, path: string, handler: Handler) {
    routes.push({ method: method.toUpperCase(), ...compile(path), handler })
}

export function match(method: string, path: string) {
    for (const r of routes) {
        if (r.method !== method.toUpperCase()) continue
        const m = r.regex.exec(path)
        if (!m) continue
        const params: Record<string, string> = {}
        r.keys.forEach((key, i) => (params[key] = decodeURIComponent(m[i + 1])))
        return { handler: r.handler, params }
    }
    return null
}
