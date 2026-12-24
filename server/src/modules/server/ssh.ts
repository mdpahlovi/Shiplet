import { Client, type ConnectConfig } from "ssh2";
import { BadRequest } from "../../lib/errors";
import { normalizePrivateKey } from "../ssh-key/keys";

export type SshConnectionConfig = {
    host: string;
    port: number;
    username: string;
    privateKey?: string | null;
    password?: string | null;
    readyTimeoutMs?: number;
    keepaliveIntervalMs?: number;
};

export type SshExecResult = {
    stdout: string;
    stderr: string;
    exitCode: number | null;
    signal: string | null;
};

export type SshTestResult = {
    ok: boolean;
    message: string;
    hostname: string | null;
    os: string | null;
    latencyMs: number;
};

const DEFAULT_READY_TIMEOUT_MS = 10_000;
const DEFAULT_EXEC_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 1024 * 1024;

type SshErrorLike = Error & {
    code?: string;
    level?: string;
};

export function mapSshError(error: unknown, host: string, port: number): BadRequest {
    if (error instanceof BadRequest) return error;

    const err = error as SshErrorLike | undefined;
    const message = err?.message ?? "Unknown SSH error";

    if (err?.level === "client-authentication" || /all configured authentication methods failed/i.test(message)) {
        return new BadRequest("SSH authentication failed. Check the username and SSH key or password.");
    }
    if (err?.code === "ECONNREFUSED") {
        return new BadRequest(`Connection refused by ${host}:${port}. Verify the SSH service is running and the port is open.`);
    }
    if (err?.code === "ENOTFOUND" || err?.code === "EAI_AGAIN") {
        return new BadRequest(`Could not resolve host "${host}".`);
    }
    if (err?.code === "EHOSTUNREACH" || err?.code === "ENETUNREACH") {
        return new BadRequest(`Host ${host}:${port} is unreachable.`);
    }
    if (err?.code === "ETIMEDOUT" || /timed out/i.test(message)) {
        return new BadRequest(`SSH connection to ${host}:${port} timed out.`);
    }
    if (/cannot parse privatekey/i.test(message) || /unsupported key format/i.test(message)) {
        return new BadRequest("Invalid or encrypted SSH private key. Use an unencrypted PEM or OpenSSH private key.");
    }

    return new BadRequest(`SSH connection failed: ${message}`);
}

export function connectSsh(config: SshConnectionConfig): Promise<Client> {
    if (!config.privateKey && !config.password) {
        return Promise.reject(new BadRequest("No SSH authentication credentials configured for this server."));
    }

    return new Promise((resolve, reject) => {
        const client = new Client();
        let settled = false;

        const finish = (fn: () => void) => {
            if (settled) return;
            settled = true;
            fn();
        };

        client.once("ready", () => {
            finish(() => resolve(client));
        });

        client.once("error", (err) => {
            client.destroy();
            finish(() => reject(mapSshError(err, config.host, config.port)));
        });

        client.once("close", () => {
            finish(() => reject(new BadRequest(`SSH connection to ${config.host}:${config.port} closed unexpectedly.`)));
        });

        const connectConfig: ConnectConfig = {
            host: config.host,
            port: config.port,
            username: config.username,
            readyTimeout: config.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS,
            ...(config.keepaliveIntervalMs !== undefined ? { keepaliveInterval: config.keepaliveIntervalMs } : {}),
            ...(config.privateKey ? { privateKey: normalizePrivateKey(config.privateKey) } : {}),
            ...(config.password ? { password: config.password } : {}),
        };

        try {
            client.connect(connectConfig);
        } catch (err) {
            client.destroy();
            finish(() => reject(mapSshError(err, config.host, config.port)));
        }
    });
}

export async function withSshClient<T>(config: SshConnectionConfig, fn: (client: Client) => Promise<T>): Promise<T> {
    const client = await connectSsh(config);
    try {
        return await fn(client);
    } finally {
        client.end();
    }
}

export function execOnClient(client: Client, command: string, timeoutMs = DEFAULT_EXEC_TIMEOUT_MS): Promise<SshExecResult> {
    return new Promise((resolve, reject) => {
        let settled = false;
        let stdoutBytes = 0;
        let stderrBytes = 0;
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];

        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            client.end();
            reject(new BadRequest(`SSH command timed out after ${timeoutMs}ms.`));
        }, timeoutMs);

        const done = (fn: () => void) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            fn();
        };

        client.exec(command, (err, stream) => {
            if (err) {
                return done(() => reject(new BadRequest(`Failed to execute command: ${err.message}`)));
            }

            stream.on("data", (chunk: Buffer) => {
                if (stdoutBytes < MAX_OUTPUT_BYTES) {
                    const remaining = MAX_OUTPUT_BYTES - stdoutBytes;
                    stdoutChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
                    stdoutBytes += Math.min(chunk.length, remaining);
                }
            });

            stream.stderr.on("data", (chunk: Buffer) => {
                if (stderrBytes < MAX_OUTPUT_BYTES) {
                    const remaining = MAX_OUTPUT_BYTES - stderrBytes;
                    stderrChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
                    stderrBytes += Math.min(chunk.length, remaining);
                }
            });

            stream.once("error", (streamErr: Error) => {
                done(() => reject(new BadRequest(`SSH stream error: ${streamErr.message}`)));
            });

            stream.once("close", (code: number | null, signal: string | null) => {
                done(() =>
                    resolve({
                        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
                        stderr: Buffer.concat(stderrChunks).toString("utf8"),
                        exitCode: code ?? null,
                        signal: signal ?? null,
                    }),
                );
            });
        });
    });
}

export async function execSshCommand(
    config: SshConnectionConfig,
    command: string,
    options?: { timeoutMs?: number },
): Promise<SshExecResult> {
    return withSshClient(config, (client) => execOnClient(client, command, options?.timeoutMs));
}

export async function testSshConnection(config: SshConnectionConfig): Promise<SshTestResult> {
    const startedAt = Date.now();

    const probe = await withSshClient(config, (client) =>
        execOnClient(client, "hostname && uname -srm", Math.min(config.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS, 10_000)),
    );

    const latencyMs = Date.now() - startedAt;
    const lines = probe.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

    const hostname = lines[0] ?? null;
    const os = lines[1] ?? null;

    return {
        ok: true,
        message: hostname ? `Connected to ${hostname}` : `Connected to ${config.host}:${config.port}`,
        hostname,
        os,
        latencyMs,
    };
}
