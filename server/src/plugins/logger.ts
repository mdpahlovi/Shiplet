import { Elysia } from "elysia";

const requestStartTimes = new WeakMap<Request, number>();

export const logger = new Elysia({ name: "logger" })
    .onRequest(({ request }) => {
        requestStartTimes.set(request, performance.now());
    })
    .onAfterResponse({ as: "global" }, ({ request, set, responseValue }) => {
        const status = Number(set.status ?? 200);
        if (status >= 400) return;

        const start = requestStartTimes.get(request);
        const duration = start !== undefined ? `${(performance.now() - start).toFixed(1)}ms` : "-";

        console.log(`[${status}] ${request.method} ${request.url} (${duration})`, responseValue);
    });
