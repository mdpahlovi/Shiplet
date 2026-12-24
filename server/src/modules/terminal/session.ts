import type { V1Status } from "@kubernetes/client-node";
import { PassThrough, Writable } from "node:stream";
import type { ClientChannel, PseudoTtyOptions } from "ssh2";
import { HttpError } from "../../lib/errors";
import { execInPod } from "../../lib/kubernetes";
import { connectSsh, mapSshError, type SshConnectionConfig } from "../server/ssh";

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

export type SshSessionTarget = {
    config: SshConnectionConfig;
    shell: TerminalShell;
    cols: number;
    rows: number;
};

const SSH_KEEPALIVE_INTERVAL_MS = 15_000;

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

export function formatSshExitStatus(code: number | null | undefined, signal?: string | null): string {
    if (typeof code === "number" && Number.isInteger(code)) {
        return `Process exited with code ${code}`;
    }
    if (signal) {
        return `Process terminated by signal ${signal}`;
    }
    return "Process exited";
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

export async function openSshSession(target: SshSessionTarget, sink: TerminalSink): Promise<TerminalSession> {
    const client = await connectSsh({
        ...target.config,
        keepaliveIntervalMs: target.config.keepaliveIntervalMs ?? SSH_KEEPALIVE_INTERVAL_MS,
    });

    const pty: PseudoTtyOptions = {
        cols: target.cols,
        rows: target.rows,
        term: "xterm-256color",
    };

    return new Promise<TerminalSession>((resolve, reject) => {
        let settled = false;
        let closed = false;
        let ended = false;
        let exitCode: number | null | undefined;
        let exitSignal: string | null | undefined;
        let channel: ClientChannel | null = null;

        const teardown = () => {
            if (closed) return;
            closed = true;
            try {
                channel?.close();
            } catch {}
            try {
                client.end();
            } catch {}
        };

        const finishExit = (code?: number | null, signal?: string | null) => {
            if (ended || closed) {
                teardown();
                return;
            }
            ended = true;
            const resolvedCode = code !== undefined ? code : exitCode;
            const resolvedSignal = signal !== undefined ? signal : exitSignal;
            sink.control({ type: "exit", message: formatSshExitStatus(resolvedCode, resolvedSignal) });
            teardown();
            sink.close();
        };

        const finishError = (error: unknown) => {
            if (ended || closed) {
                teardown();
                return;
            }
            ended = true;
            sink.control({ type: "error", message: mapSshError(error, target.config.host, target.config.port).message });
            teardown();
            sink.close();
        };

        const onChannel = (error: Error | undefined, stream: ClientChannel) => {
            if (settled) return;
            settled = true;

            if (error) {
                client.end();
                reject(mapSshError(error, target.config.host, target.config.port));
                return;
            }

            channel = stream;

            stream.on("data", (chunk: Buffer) => {
                if (!closed) {
                    sink.output(chunk);
                }
            });

            stream.stderr.on("data", (chunk: Buffer) => {
                if (!closed) {
                    sink.output(chunk);
                }
            });

            stream.on("exit", (code: number | null, signal?: string | null) => {
                exitCode = code;
                exitSignal = signal;
            });

            stream.on("error", (streamError: Error) => {
                finishError(streamError);
            });

            client.on("error", (clientError: Error) => {
                finishError(clientError);
            });

            stream.once("close", (code?: number | null, signal?: string | null) => {
                finishExit(code, signal);
            });

            client.once("close", () => {
                finishExit();
            });

            resolve({
                write(data: string) {
                    if (!closed && stream.writable && !stream.destroyed) {
                        stream.write(data);
                    }
                },
                resize(cols: number, rows: number) {
                    if (!closed && stream.writable && !stream.destroyed) {
                        stream.setWindow(rows, cols, 0, 0);
                    }
                },
                close() {
                    teardown();
                },
            });
        };

        try {
            if (target.shell === "auto") {
                client.shell(pty, onChannel);
            } else {
                client.exec(target.shell, { pty }, onChannel);
            }
        } catch (error) {
            if (!settled) {
                settled = true;
                client.end();
                reject(mapSshError(error, target.config.host, target.config.port));
            }
        }
    });
}
