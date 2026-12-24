import { Elysia } from "elysia";
import { getActor, type Actor } from "../../lib/access";
import { auth } from "../auth";
import { TerminalModel } from "./model";
import { Terminal } from "./service";
import type { TerminalServerMessage, TerminalSession, TerminalSink } from "./session";

type TerminalConnection = {
    session?: TerminalSession;
    pendingInput: string[];
    size?: { cols: number; rows: number };
    closed: boolean;
};

type TerminalWs = {
    id: string;
    raw: {
        readyState: number;
        send(data: Uint8Array): unknown;
    };
    send(data: unknown): unknown;
    close(code?: number): unknown;
};

const connections = new Map<string, TerminalConnection>();

function createSink(ws: TerminalWs): TerminalSink {
    return {
        output(chunk: Uint8Array) {
            if (ws.raw.readyState === 1) {
                ws.raw.send(chunk);
            }
        },
        control(msg: TerminalServerMessage) {
            if (ws.raw.readyState === 1) {
                ws.send(msg);
            }
        },
        close() {
            if (ws.raw.readyState === 1) {
                ws.close(1000);
            }
        },
    };
}

async function openTerminalConnection(
    ws: TerminalWs,
    actor: Actor,
    openSession: (actor: Actor, sink: TerminalSink) => Promise<TerminalSession>,
) {
    const conn: TerminalConnection = {
        pendingInput: [],
        closed: false,
    };
    connections.set(ws.id, conn);

    const sink = createSink(ws);

    try {
        const session = await openSession(actor, sink);

        if (conn.closed) {
            session.close();
            return;
        }

        conn.session = session;
        sink.control({ type: "ready" });

        for (const chunk of conn.pendingInput) {
            session.write(chunk);
        }
        conn.pendingInput = [];

        if (conn.size) {
            session.resize(conn.size.cols, conn.size.rows);
        }
    } catch (error) {
        if (!conn.closed) {
            sink.control({
                type: "error",
                message: error instanceof Error ? error.message : "Unable to open terminal",
            });
            sink.close();
        }
    }
}

function handleTerminalMessage(wsId: string, message: TerminalModel["message"]) {
    const conn = connections.get(wsId);
    if (!conn || conn.closed) return;

    if (message.type === "input") {
        if (conn.session) {
            conn.session.write(message.data);
        } else {
            conn.pendingInput.push(message.data);
        }
        return;
    }

    if (message.type === "resize") {
        conn.size = { cols: message.cols, rows: message.rows };
        conn.session?.resize(message.cols, message.rows);
    }
}

function closeTerminalConnection(wsId: string) {
    const conn = connections.get(wsId);
    connections.delete(wsId);
    if (!conn) return;
    conn.closed = true;
    conn.session?.close();
}

export const terminal = new Elysia({ name: "terminal", prefix: "api/terminal" })
    .use(auth)
    .ws("/pod", {
        auth: true,
        query: TerminalModel.podQuery,
        body: TerminalModel.message,
        detail: {
            tags: ["Terminal"],
            summary: "Interactive pod shell",
        },
        async open(ws) {
            const actor = getActor({ user: ws.data.user, session: ws.data.session });
            await openTerminalConnection(ws, actor, (a, sink) => Terminal.openPod(a, ws.data.query, sink));
        },
        message(ws, message) {
            handleTerminalMessage(ws.id, message);
        },
        close(ws) {
            closeTerminalConnection(ws.id);
        },
    })
    .ws("/server", {
        auth: true,
        query: TerminalModel.serverQuery,
        body: TerminalModel.message,
        detail: {
            tags: ["Terminal"],
            summary: "Interactive server SSH shell",
        },
        async open(ws) {
            const actor = getActor({ user: ws.data.user, session: ws.data.session });
            await openTerminalConnection(ws, actor, (a, sink) => Terminal.openServer(a, ws.data.query, sink));
        },
        message(ws, message) {
            handleTerminalMessage(ws.id, message);
        },
        close(ws) {
            closeTerminalConnection(ws.id);
        },
    });
