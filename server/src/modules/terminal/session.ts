import type { V1Status } from "@kubernetes/client-node";
import { PassThrough, Writable } from "node:stream";
import { HttpError } from "../../lib/errors";
import { execInPod } from "../../lib/kubernetes";

export type TerminalShell = "auto" | "/bin/bash" | "/bin/sh";

export type TerminalServerMessage =
    | { type: "ready" }
    | { type: "exit"; message: string }
    | { type: "error"; message: string };

export interface TerminalSink {
    output(chunk: Uint8Array): void;
    control(msg: TerminalServerMessage): void;
    close(): void;
}

export interface TerminalSession {
    write(data: string): void;
    resize(cols: number, rows: number): void;
    close(): void;
}

export type ExecSessionTarget = {
    namespace: string;
    podName: string;
    container: string;
    shell: TerminalShell;
    cols: number;
    rows: number;
};

export function buildShellCommand(shell: TerminalShell): string[] {
    if (shell === "auto") {
        return [
            "/bin/sh",
            "-c",
            'export TERM="${TERM:-xterm-256color}"; if command -v bash >/dev/null 2>&1; then exec bash; fi; exec sh',
        ];
    }

    return [shell];
}

export function parseExitStatus(status: V1Status): string {
    if (status.status === "Success") {
        return "Process exited with code 0";
    }

    const exitCause = status.details?.causes?.find((cause) => cause.reason === "ExitCode");
    if (exitCause?.message !== undefined) {
        const parsed = Number(exitCause.message);
        if (Number.isInteger(parsed)) {
            return `Process exited with code ${parsed}`;
        }
    }

    return status.message ?? "Command failed";
}

class TerminalOutput extends Writable {
    columns: number;
    rows: number;
    private readonly onData: (chunk: Uint8Array) => void;

    constructor(cols: number, rows: number, onData: (chunk: Uint8Array) => void) {
        super();
        this.columns = cols;
        this.rows = rows;
        this.onData = onData;
    }

    override _write(chunk: Buffer | Uint8Array | string, _encoding: BufferEncoding, callback: (error?: Error | null) => void) {
        const data = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        this.onData(data);
        callback();
    }

    resize(cols: number, rows: number) {
        this.columns = cols;
        this.rows = rows;
        this.emit("resize");
    }
}

export async function openExecSession(target: ExecSessionTarget, sink: TerminalSink): Promise<TerminalSession> {
    const stdin = new PassThrough();
    const output = new TerminalOutput(target.cols, target.rows, (chunk) => sink.output(chunk));
    let exited = false;

    let socket: Awaited<ReturnType<typeof execInPod>>;
    try {
        socket = await execInPod({
            namespace: target.namespace,
            name: target.podName,
            container: target.container,
            command: buildShellCommand(target.shell),
            stdin,
            stdout: output,
            tty: true,
            onStatus: (status) => {
                exited = true;
                sink.control({ type: "exit", message: parseExitStatus(status) });
            },
        });
    } catch (error) {
        stdin.destroy();
        output.destroy();
        const message =
            error && typeof error === "object" && "message" in error && typeof error.message === "string" && error.message
                ? error.message
                : "Unable to start a shell in the container";
        throw new HttpError(502, "TERMINAL_UNAVAILABLE", message);
    }

    socket.on("close", () => {
        if (!exited) {
            exited = true;
            sink.control({ type: "exit", message: "Process exited" });
        }
        stdin.destroy();
        sink.close();
    });

    return {
        write(data: string) {
            if (!stdin.destroyed) {
                stdin.write(data);
            }
        },
        resize(cols: number, rows: number) {
            output.resize(cols, rows);
        },
        close() {
            stdin.destroy();
            socket.close();
        },
    };
}
