import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { Server as SshServer, utils as sshUtils, type ServerChannel } from "ssh2";
import { app } from "../src/app";
import {
    buildShellCommand,
    formatSshExitStatus,
    openSshSession,
    parseExitStatus,
    type TerminalServerMessage,
    type TerminalSink,
} from "../src/modules/terminal/session";
import { createTestUser, request, type TestUser } from "./helpers";

type RecordedPty = {
    cols: number;
    rows: number;
    term: string;
};

type RecordedWindowChange = {
    cols: number;
    rows: number;
};

type RecordedSession = {
    mode: "shell" | "exec";
    command?: string;
    pty: RecordedPty | null;
    windowChanges: RecordedWindowChange[];
};

function createTestTerminalSshServer(options: { acceptedPublicKeys: Set<string>; password: string; username: string }) {
    const hostKey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" });
    const sessions: RecordedSession[] = [];

    const wireInteractiveStream = (stream: ServerChannel, record: RecordedSession) => {
        stream.write(`ready:${record.mode}${record.command ? `:${record.command}` : ""}\r\n`);

        let lineBuffer = "";
        stream.on("data", (chunk: Buffer) => {
            const text = chunk.toString("utf8");
            lineBuffer += text;

            while (lineBuffer.includes("\n")) {
                const idx = lineBuffer.indexOf("\n");
                const line = lineBuffer.slice(0, idx).replace(/\r$/, "");
                lineBuffer = lineBuffer.slice(idx + 1);

                if (line.startsWith("exit ")) {
                    const code = Number.parseInt(line.slice("exit ".length).trim(), 10);
                    stream.exit(Number.isInteger(code) ? code : 0);
                    stream.end();
                    return;
                }
                if (line === "kill-sigterm") {
                    stream.exit("TERM", false, "terminated");
                    stream.end();
                    return;
                }
                stream.write(`echo:${line}\r\n`);
            }
        });
    };

    const sshServer = new SshServer({ hostKeys: [hostKey] }, (client) => {
        client.on("authentication", (ctx) => {
            if (ctx.username !== options.username) return ctx.reject();

            if (ctx.method === "password" && ctx.password === options.password) {
                return ctx.accept();
            }

            if (ctx.method === "publickey") {
                for (const rawPub of options.acceptedPublicKeys) {
                    const parsed = sshUtils.parseKey(rawPub);
                    if (parsed instanceof Error) continue;
                    const pubBlob = parsed.getPublicSSH();
                    if (ctx.key.algo === parsed.type && ctx.key.data.length === pubBlob.length && crypto.timingSafeEqual(ctx.key.data, pubBlob)) {
                        if (!ctx.signature || (ctx.blob && parsed.verify(ctx.blob, ctx.signature, ctx.hashAlgo) === true)) {
                            return ctx.accept();
                        }
                    }
                }
            }

            return ctx.reject(["publickey", "password"]);
        });

        client.on("ready", () => {
            client.on("session", (accept) => {
                const session = accept();
                let pty: RecordedPty | null = null;
                const windowChanges: RecordedWindowChange[] = [];

                session.on("pty", (acceptPty, _rejectPty, info) => {
                    pty = { cols: info.cols, rows: info.rows, term: info.term };
                    acceptPty();
                });

                session.on("window-change", (acceptChange, _rejectChange, info) => {
                    windowChanges.push({ cols: info.cols, rows: info.rows });
                    acceptChange?.();
                });

                session.on("shell", (acceptShell) => {
                    const record: RecordedSession = { mode: "shell", pty, windowChanges };
                    sessions.push(record);
                    const stream = acceptShell();
                    wireInteractiveStream(stream, record);
                });

                session.on("exec", (acceptExec, _rejectExec, info) => {
                    const record: RecordedSession = { mode: "exec", command: info.command, pty, windowChanges };
                    sessions.push(record);
                    const stream = acceptExec();
                    wireInteractiveStream(stream, record);
                });
            });
        });
    });

    return new Promise<{ server: SshServer; port: number; sessions: RecordedSession[] }>((resolve, reject) => {
        sshServer.once("error", reject);
        sshServer.listen(0, "127.0.0.1", () => {
            const addr = sshServer.address() as AddressInfo;
            resolve({ server: sshServer, port: addr.port, sessions });
        });
    });
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (!predicate()) {
        if (Date.now() > deadline) {
            throw new Error("Timed out waiting for condition");
        }
        await Bun.sleep(15);
    }
}

describe("buildShellCommand", () => {
    test("returns bash-with-sh fallback for auto", () => {
        expect(buildShellCommand("auto")).toEqual([
            "/bin/sh",
            "-c",
            'export TERM="${TERM:-xterm-256color}"; if command -v bash >/dev/null 2>&1; then exec bash; fi; exec sh',
        ]);
    });

    test("returns explicit shell binary", () => {
        expect(buildShellCommand("/bin/bash")).toEqual(["/bin/bash"]);
        expect(buildShellCommand("/bin/sh")).toEqual(["/bin/sh"]);
    });
});

describe("parseExitStatus", () => {
    test("maps Success status to exit code 0", () => {
        expect(parseExitStatus({ status: "Success" })).toBe("Process exited with code 0");
    });

    test("extracts integer ExitCode cause", () => {
        expect(
            parseExitStatus({
                status: "Failure",
                reason: "NonZeroExitCode",
                details: {
                    causes: [{ reason: "ExitCode", message: "7" }],
                },
            }),
        ).toBe("Process exited with code 7");
    });

    test("falls back to status message for other failures", () => {
        expect(
            parseExitStatus({
                status: "Failure",
                message: "container not found",
            }),
        ).toBe("container not found");
    });

    test("uses default message when failure has no message", () => {
        expect(parseExitStatus({ status: "Failure" })).toBe("Command failed");
    });
});

describe("formatSshExitStatus", () => {
    test("formats integer exit codes", () => {
        expect(formatSshExitStatus(0)).toBe("Process exited with code 0");
        expect(formatSshExitStatus(127)).toBe("Process exited with code 127");
    });

    test("formats signal termination", () => {
        expect(formatSshExitStatus(null, "SIGTERM")).toBe("Process terminated by signal SIGTERM");
    });

    test("falls back to generic exit message", () => {
        expect(formatSshExitStatus(null, null)).toBe("Process exited");
        expect(formatSshExitStatus(undefined)).toBe("Process exited");
    });
});

describe("server SSH terminal", () => {
    let owner: TestUser;
    let admin: TestUser;
    let teammate: TestUser;
    let outsider: TestUser;
    let sshKeyId: string;
    let keyServerId: string;
    let passwordServerId: string;
    let sharedServerId: string;

    const acceptedKeys = new Set<string>();
    let sshTestServer: SshServer;
    let sshPort: number;
    let recordedSessions: RecordedSession[];
    let wsBaseUrl: string;
    let stopApp: (() => Promise<void> | void) | undefined;

    beforeAll(async () => {
        owner = await createTestUser();
        admin = await createTestUser({ organizationId: owner.organizationId, role: "admin" });
        teammate = await createTestUser({ organizationId: owner.organizationId });
        outsider = await createTestUser();

        const generated = await request("POST", "/api/ssh-keys", {
            cookie: owner.cookie,
            body: { name: "Terminal Test Key", type: "ed25519" },
        });
        expect(generated.status).toBe(200);
        sshKeyId = generated.body.data.id;
        acceptedKeys.add(generated.body.data.publicKey);

        const started = await createTestTerminalSshServer({
            acceptedPublicKeys: acceptedKeys,
            username: "deploy",
            password: "terminal-secret-password",
        });
        sshTestServer = started.server;
        sshPort = started.port;
        recordedSessions = started.sessions;

        const keyServer = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: {
                name: "Key Terminal VPS",
                host: "127.0.0.1",
                port: sshPort,
                username: "deploy",
                authType: "ssh_key",
                sshKeyId,
            },
        });
        expect(keyServer.status).toBe(200);
        keyServerId = keyServer.body.data.id;

        const passwordServer = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: {
                name: "Password Terminal VPS",
                host: "127.0.0.1",
                port: sshPort,
                username: "deploy",
                authType: "password",
                password: "terminal-secret-password",
            },
        });
        expect(passwordServer.status).toBe(200);
        passwordServerId = passwordServer.body.data.id;

        const sharedServer = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: {
                name: "Shared Terminal VPS",
                host: "127.0.0.1",
                port: sshPort,
                username: "deploy",
                authType: "ssh_key",
                sshKeyId,
                shared: true,
            },
        });
        expect(sharedServer.status).toBe(200);
        sharedServerId = sharedServer.body.data.id;

        const running = app.listen(0);
        const port = running.server?.port;
        if (!port) throw new Error("Failed to bind test HTTP server");
        wsBaseUrl = `ws://127.0.0.1:${port}`;
        stopApp = async () => {
            await running.stop(true);
        };
    });

    afterAll(async () => {
        await stopApp?.();
        await new Promise<void>((resolve) => sshTestServer.close(() => resolve()));
    });

    test("openSshSession opens an interactive login shell for auto, handles resize, and reports exit code", async () => {
        const outputChunks: string[] = [];
        const controlMessages: TerminalServerMessage[] = [];
        let sinkClosed = false;

        const sink: TerminalSink = {
            output(chunk) {
                outputChunks.push(Buffer.from(chunk).toString("utf8"));
            },
            control(msg) {
                controlMessages.push(msg);
            },
            close() {
                sinkClosed = true;
            },
        };

        const beforeCount = recordedSessions.length;
        const session = await openSshSession(
            {
                config: {
                    host: "127.0.0.1",
                    port: sshPort,
                    username: "deploy",
                    password: "terminal-secret-password",
                },
                shell: "auto",
                cols: 100,
                rows: 30,
            },
            sink,
        );

        await waitFor(() => outputChunks.join("").includes("ready:shell"));
        const recorded = recordedSessions[beforeCount];
        expect(recorded.mode).toBe("shell");
        expect(recorded.pty).toEqual({ cols: 100, rows: 30, term: "xterm-256color" });

        session.resize(132, 42);
        await waitFor(() => recorded.windowChanges.length === 1);
        expect(recorded.windowChanges[0]).toEqual({ cols: 132, rows: 42 });

        session.write("hello world\n");
        await waitFor(() => outputChunks.join("").includes("echo:hello world"));

        session.write("exit 7\n");
        await waitFor(() => sinkClosed);
        expect(controlMessages).toContainEqual({ type: "exit", message: "Process exited with code 7" });
    });

    test("openSshSession launches explicit shells with PTY and reports signal termination", async () => {
        const outputChunks: string[] = [];
        const controlMessages: TerminalServerMessage[] = [];
        let sinkClosed = false;

        const sink: TerminalSink = {
            output(chunk) {
                outputChunks.push(Buffer.from(chunk).toString("utf8"));
            },
            control(msg) {
                controlMessages.push(msg);
            },
            close() {
                sinkClosed = true;
            },
        };

        const beforeCount = recordedSessions.length;
        const session = await openSshSession(
            {
                config: {
                    host: "127.0.0.1",
                    port: sshPort,
                    username: "deploy",
                    password: "terminal-secret-password",
                },
                shell: "/bin/sh",
                cols: 80,
                rows: 24,
            },
            sink,
        );

        await waitFor(() => outputChunks.join("").includes("ready:exec:/bin/sh"));
        const recorded = recordedSessions[beforeCount];
        expect(recorded.mode).toBe("exec");
        expect(recorded.command).toBe("/bin/sh");
        expect(recorded.pty).toEqual({ cols: 80, rows: 24, term: "xterm-256color" });

        session.write("kill-sigterm\n");
        await waitFor(() => sinkClosed);
        expect(controlMessages).toContainEqual({ type: "exit", message: "Process terminated by signal SIGTERM" });
    });

    function connectWs(path: string, cookie?: string) {
        const BunWebSocket = WebSocket as unknown as new (url: string, options?: { headers?: Record<string, string> }) => WebSocket;
        const ws = new BunWebSocket(`${wsBaseUrl}${path}`, cookie ? { headers: { cookie } } : undefined);
        ws.binaryType = "arraybuffer";

        const controls: TerminalServerMessage[] = [];
        const chunks: string[] = [];
        let closed = false;
        let errored = false;

        ws.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) {
                chunks.push(Buffer.from(event.data).toString("utf8"));
                return;
            }
            if (typeof event.data === "string") {
                controls.push(JSON.parse(event.data) as TerminalServerMessage);
            }
        };
        ws.onerror = () => {
            errored = true;
        };
        ws.onclose = () => {
            closed = true;
        };

        return {
            ws,
            controls,
            output: () => chunks.join(""),
            isClosed: () => closed,
            hasErrored: () => errored,
        };
    }

    test("WebSocket /api/terminal/server rejects unauthenticated connections", async () => {
        const client = connectWs(`/api/terminal/server?serverId=${keyServerId}&shell=auto&cols=80&rows=24`);
        await waitFor(() => client.isClosed() || client.hasErrored());
        expect(client.controls).toEqual([]);
    });

    test("WebSocket /api/terminal/server streams SSH key session I/O, resize, and exit", async () => {
        const beforeCount = recordedSessions.length;
        const client = connectWs(`/api/terminal/server?serverId=${keyServerId}&shell=auto&cols=90&rows=28`, owner.cookie);

        await waitFor(() => client.controls.some((m) => m.type === "ready"));
        await waitFor(() => client.output().includes("ready:shell"));

        const recorded = recordedSessions[beforeCount];
        expect(recorded.mode).toBe("shell");
        expect(recorded.pty).toEqual({ cols: 90, rows: 28, term: "xterm-256color" });

        client.ws.send(JSON.stringify({ type: "ping" }));
        client.ws.send(JSON.stringify({ type: "resize", cols: 120, rows: 40 }));
        await waitFor(() => recorded.windowChanges.length === 1);
        expect(recorded.windowChanges[0]).toEqual({ cols: 120, rows: 40 });

        client.ws.send(JSON.stringify({ type: "input", data: "whoami\n" }));
        await waitFor(() => client.output().includes("echo:whoami"));

        client.ws.send(JSON.stringify({ type: "input", data: "exit 0\n" }));
        await waitFor(() => client.isClosed());
        expect(client.controls).toContainEqual({ type: "exit", message: "Process exited with code 0" });
    });

    test("WebSocket /api/terminal/server connects to a password-auth server with explicit /bin/bash", async () => {
        const beforeCount = recordedSessions.length;
        const client = connectWs(
            `/api/terminal/server?serverId=${passwordServerId}&shell=${encodeURIComponent("/bin/bash")}&cols=80&rows=24`,
            owner.cookie,
        );

        await waitFor(() => client.controls.some((m) => m.type === "ready"));
        await waitFor(() => client.output().includes("ready:exec:/bin/bash"));

        const recorded = recordedSessions[beforeCount];
        expect(recorded.mode).toBe("exec");
        expect(recorded.command).toBe("/bin/bash");

        client.ws.close();
        await waitFor(() => client.isClosed());
    });

    test("WebSocket /api/terminal/server enforces creator/admin permissions on shared servers and isolates orgs", async () => {
        const teammateClient = connectWs(`/api/terminal/server?serverId=${sharedServerId}&shell=auto&cols=80&rows=24`, teammate.cookie);
        await waitFor(() => teammateClient.isClosed());
        expect(teammateClient.controls).toContainEqual({
            type: "error",
            message: "You do not have permission to modify this resource",
        });

        const outsiderClient = connectWs(`/api/terminal/server?serverId=${sharedServerId}&shell=auto&cols=80&rows=24`, outsider.cookie);
        await waitFor(() => outsiderClient.isClosed());
        expect(outsiderClient.controls).toContainEqual({
            type: "error",
            message: "Server not found",
        });

        const adminClient = connectWs(`/api/terminal/server?serverId=${sharedServerId}&shell=auto&cols=80&rows=24`, admin.cookie);
        await waitFor(() => adminClient.controls.some((m) => m.type === "ready"));
        adminClient.ws.close();
        await waitFor(() => adminClient.isClosed());
    });
});
