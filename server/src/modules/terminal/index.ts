import { Elysia } from "elysia";
import { getActor } from "../../lib/access";
import { auth } from "../auth";
import { TerminalModel } from "./model";
import { Terminal } from "./service";
import type { TerminalSession } from "./session";

type TerminalConnection = {
    session?: TerminalSession;
    pendingInput: string[];
    size?: { cols: number; rows: number };
    closed: boolean;
};

const connections = new Map<string, TerminalConnection>();

export const terminal = new Elysia({ name: "terminal" }).use(auth).ws("/api/terminal", {
    auth: true,
    query: TerminalModel.query,
    body: TerminalModel.message,
    detail: {
        tags: ["Terminal"],
        summary: "Interactive container shell",
    },
    async open(ws) {
        const conn: TerminalConnection = {
            pendingInput: [],
            closed: false,
        };
        connections.set(ws.id, conn);

        const sink = {
            output(chunk: Uint8Array) {
                if (ws.raw.readyState === 1) {
                    ws.raw.send(chunk);
                }
            },
            control(msg: unknown) {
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

        try {
            const actor = getActor({ user: ws.data.user, session: ws.data.session });
            const session = await Terminal.open(actor, ws.data.query, sink);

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
    },
    message(ws, message) {
        const conn = connections.get(ws.id);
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
    },
    close(ws) {
        const conn = connections.get(ws.id);
        connections.delete(ws.id);
        if (!conn) return;
        conn.closed = true;
        conn.session?.close();
    },
});
