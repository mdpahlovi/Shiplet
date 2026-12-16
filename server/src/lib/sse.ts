import { sse } from "elysia";

const SSE_HEARTBEAT_MS = 20_000;

export async function* streamLogChunks(stream: ReadableStream<Uint8Array>, signal: AbortSignal) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        let pendingRead = reader.read();

        while (!signal.aborted) {
            const next = await Promise.race([
                pendingRead.then((result) => ({ kind: "read" as const, result })),
                new Promise<{ kind: "ping" }>((resolve) => {
                    timer = setTimeout(() => resolve({ kind: "ping" }), SSE_HEARTBEAT_MS);
                }),
            ]);
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }

            if (signal.aborted) break;

            if (next.kind === "ping") {
                yield sse({ event: "ping", data: "" });
                continue;
            }

            if (next.result.done) break;

            const chunk = decoder.decode(next.result.value, { stream: true });
            if (chunk) {
                yield sse(chunk);
            }

            pendingRead = reader.read();
        }

        const remainder = decoder.decode();
        if (remainder && !signal.aborted) {
            yield sse(remainder);
        }
    } catch {
        if (!signal.aborted) {
            yield sse({ event: "error", data: "Log stream interrupted" });
        }
    } finally {
        if (timer) clearTimeout(timer);
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}
