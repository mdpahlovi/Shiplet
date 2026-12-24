import type { Client, ClientChannel } from "ssh2";
import { connectSsh, mapSshError, type SshConnectionConfig } from "./ssh";

export const METRICS_FRAME_BEGIN = "===SHIPLET_METRICS_BEGIN===";
export const METRICS_FRAME_END = "===SHIPLET_METRICS_END===";

export const DEFAULT_METRICS_INTERVAL_MS = 2000;
export const MIN_METRICS_INTERVAL_MS = 1000;
export const MAX_METRICS_INTERVAL_MS = 10000;

export type RawMetricsSample = {
    bootId: string | null;
    machineId: string | null;
    uptimeSec: number;
    cpu: {
        total: number;
        idle: number;
    };
    memory: {
        totalBytes: number;
        availableBytes: number;
    };
    storage: {
        totalBytes: number;
        usedBytes: number;
    };
    network: {
        rxBytes: number;
        txBytes: number;
    };
};

export type ServerMetrics = {
    timestamp: string;
    bootId: string | null;
    machineId: string | null;
    cpu: {
        usagePercent: number;
    };
    memory: {
        usedBytes: number;
        totalBytes: number;
        usagePercent: number;
    };
    storage: {
        usedBytes: number;
        totalBytes: number;
        usagePercent: number;
    };
    network: {
        rxBytesPerSec: number;
        txBytesPerSec: number;
        rxTotalBytes: number;
        txTotalBytes: number;
    };
};

const IGNORED_NET_IFACE_RE = /^(lo|docker\d*|br-[a-f0-9]+|veth[a-zA-Z0-9_-]*|virbr\d*|cni\d*|flannel\.\d+|cali[a-f0-9]+|kube-ipvs\d*)$/;

const round2 = (value: number) => Math.round(value * 100) / 100;
const clampPercent = (value: number) => Math.min(100, Math.max(0, value));

export function clampMetricsInterval(intervalMs?: number): number {
    if (intervalMs === undefined || !Number.isFinite(intervalMs)) {
        return DEFAULT_METRICS_INTERVAL_MS;
    }
    return Math.min(MAX_METRICS_INTERVAL_MS, Math.max(MIN_METRICS_INTERVAL_MS, Math.round(intervalMs)));
}

export function buildMetricsCommand(intervalMs = DEFAULT_METRICS_INTERVAL_MS): string {
    const intervalSec = Math.max(1, Math.round(clampMetricsInterval(intervalMs) / 1000));
    return [
        "BOOT_ID=$(head -n 1 /proc/sys/kernel/random/boot_id 2>/dev/null || true)",
        "MACHINE_ID=$(head -n 1 /etc/machine-id 2>/dev/null || true)",
        'if [ -z "$MACHINE_ID" ] || [ "$MACHINE_ID" = "uninitialized" ]; then',
        "  MACHINE_ID=$(head -n 1 /var/lib/dbus/machine-id 2>/dev/null || true)",
        "fi",
        "while true; do",
        `  echo '${METRICS_FRAME_BEGIN}'`,
        "  cat /proc/uptime",
        "  echo '===ID==='",
        `  printf 'boot_id=%s\\nmachine_id=%s\\n' "$BOOT_ID" "$MACHINE_ID"`,
        "  echo '===CPU==='",
        "  head -n 1 /proc/stat",
        "  echo '===MEM==='",
        "  grep -E '^(MemTotal|MemAvailable):' /proc/meminfo",
        "  echo '===DF==='",
        "  df -PB1 / | tail -n +2",
        "  echo '===NET==='",
        "  tail -n +3 /proc/net/dev",
        `  echo '${METRICS_FRAME_END}'`,
        `  sleep ${intervalSec}`,
        "done",
    ].join("\n");
}

function normalizeIdentityValue(raw: string | undefined): string | null {
    const value = raw?.trim();
    if (!value || value.toLowerCase() === "uninitialized") {
        return null;
    }
    return value;
}

function parseIdentitySection(section: string): { bootId: string | null; machineId: string | null } {
    let bootId: string | null = null;
    let machineId: string | null = null;

    for (const rawLine of section.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line.startsWith("boot_id=")) {
            bootId = normalizeIdentityValue(line.slice("boot_id=".length));
        } else if (line.startsWith("machine_id=")) {
            machineId = normalizeIdentityValue(line.slice("machine_id=".length));
        }
    }

    return { bootId, machineId };
}

function parseCpuLine(section: string): { total: number; idle: number } {
    const line = section
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.startsWith("cpu "));

    if (!line) return { total: 0, idle: 0 };

    // Sum only the first 8 fields (user..steal); guest/guest_nice are already included in user/nice.
    const fields = line
        .split(/\s+/)
        .slice(1, 9)
        .map((n) => Number.parseInt(n, 10) || 0);

    const idle = (fields[3] ?? 0) + (fields[4] ?? 0);
    const total = fields.reduce((acc, v) => acc + v, 0);
    return { total, idle };
}

function parseMemorySection(section: string): { totalBytes: number; availableBytes: number } {
    let totalKb = 0;
    let availableKb = 0;

    for (const rawLine of section.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line.startsWith("MemTotal:")) {
            const match = line.match(/(\d+)/);
            if (match) totalKb = Number.parseInt(match[1], 10);
        } else if (line.startsWith("MemAvailable:")) {
            const match = line.match(/(\d+)/);
            if (match) availableKb = Number.parseInt(match[1], 10);
        }
    }

    return {
        totalBytes: totalKb * 1024,
        availableBytes: availableKb * 1024,
    };
}

function parseStorageSection(section: string): { totalBytes: number; usedBytes: number } {
    for (const rawLine of section.split(/\r?\n/)) {
        const parts = rawLine.trim().split(/\s+/);
        if (parts.length >= 6) {
            const totalBytes = Number.parseInt(parts[1], 10);
            const usedBytes = Number.parseInt(parts[2], 10);
            if (Number.isFinite(totalBytes) && Number.isFinite(usedBytes)) {
                return { totalBytes, usedBytes };
            }
        }
    }

    return { totalBytes: 0, usedBytes: 0 };
}

function parseNetworkSection(section: string): { rxBytes: number; txBytes: number } {
    let rxBytes = 0;
    let txBytes = 0;

    for (const rawLine of section.split(/\r?\n/)) {
        const colonIdx = rawLine.indexOf(":");
        if (colonIdx === -1) continue;

        const iface = rawLine.slice(0, colonIdx).trim();
        if (!iface || IGNORED_NET_IFACE_RE.test(iface)) continue;

        const cols = rawLine
            .slice(colonIdx + 1)
            .trim()
            .split(/\s+/);
        if (cols.length < 9) continue;

        const rx = Number.parseInt(cols[0], 10);
        const tx = Number.parseInt(cols[8], 10);
        if (Number.isFinite(rx)) rxBytes += rx;
        if (Number.isFinite(tx)) txBytes += tx;
    }

    return { rxBytes, txBytes };
}

export function parseMetricsFrame(frame: string): RawMetricsSample | null {
    const idIdx = frame.indexOf("===ID===");
    const cpuIdx = frame.indexOf("===CPU===");
    const memIdx = frame.indexOf("===MEM===");
    const dfIdx = frame.indexOf("===DF===");
    const netIdx = frame.indexOf("===NET===");

    if (cpuIdx === -1 || memIdx === -1 || dfIdx === -1 || netIdx === -1) {
        return null;
    }

    const hasIdSection = idIdx !== -1 && idIdx < cpuIdx;
    const uptimePart = frame.slice(0, hasIdSection ? idIdx : cpuIdx).trim();
    const uptimeSec = Number.parseFloat(uptimePart.split(/\s+/)[0] ?? "0") || 0;
    const idSection = hasIdSection ? frame.slice(idIdx + "===ID===".length, cpuIdx) : "";
    const { bootId, machineId } = parseIdentitySection(idSection);

    const cpuSection = frame.slice(cpuIdx + "===CPU===".length, memIdx);
    const memSection = frame.slice(memIdx + "===MEM===".length, dfIdx);
    const dfSection = frame.slice(dfIdx + "===DF===".length, netIdx);
    const netSection = frame.slice(netIdx + "===NET===".length);

    return {
        bootId,
        machineId,
        uptimeSec,
        cpu: parseCpuLine(cpuSection),
        memory: parseMemorySection(memSection),
        storage: parseStorageSection(dfSection),
        network: parseNetworkSection(netSection),
    };
}

export function computeServerMetrics(current: RawMetricsSample, previous: RawMetricsSample | null, timestamp = new Date()): ServerMetrics {
    const baseline = previous && (!previous.bootId || !current.bootId || previous.bootId === current.bootId) ? previous : null;

    let cpuUsagePercent = 0;
    if (baseline) {
        const totalDelta = current.cpu.total - baseline.cpu.total;
        const idleDelta = current.cpu.idle - baseline.cpu.idle;
        if (totalDelta > 0) {
            cpuUsagePercent = round2(clampPercent(((totalDelta - idleDelta) / totalDelta) * 100));
        }
    }

    const memTotal = current.memory.totalBytes;
    const memUsed = Math.max(0, memTotal - current.memory.availableBytes);
    const memUsagePercent = memTotal > 0 ? round2(clampPercent((memUsed / memTotal) * 100)) : 0;

    const storageTotal = current.storage.totalBytes;
    const storageUsed = Math.max(0, current.storage.usedBytes);
    const storageUsagePercent = storageTotal > 0 ? round2(clampPercent((storageUsed / storageTotal) * 100)) : 0;

    let rxBytesPerSec = 0;
    let txBytesPerSec = 0;
    if (baseline) {
        const dt = current.uptimeSec - baseline.uptimeSec;
        if (dt > 0) {
            rxBytesPerSec = Math.max(0, Math.round((current.network.rxBytes - baseline.network.rxBytes) / dt));
            txBytesPerSec = Math.max(0, Math.round((current.network.txBytes - baseline.network.txBytes) / dt));
        }
    }

    return {
        timestamp: timestamp.toISOString(),
        bootId: current.bootId,
        machineId: current.machineId,
        cpu: {
            usagePercent: cpuUsagePercent,
        },
        memory: {
            usedBytes: memUsed,
            totalBytes: memTotal,
            usagePercent: memUsagePercent,
        },
        storage: {
            usedBytes: storageUsed,
            totalBytes: storageTotal,
            usagePercent: storageUsagePercent,
        },
        network: {
            rxBytesPerSec,
            txBytesPerSec,
            rxTotalBytes: current.network.rxBytes,
            txTotalBytes: current.network.txBytes,
        },
    };
}

function execStream(client: Client, command: string): Promise<ClientChannel> {
    return new Promise((resolve, reject) => {
        client.exec(command, (err, stream) => {
            if (err) return reject(err);
            resolve(stream);
        });
    });
}

export type MetricsStreamSession = {
    stream: AsyncGenerator<ServerMetrics, void, void>;
    close: () => void;
};

export async function openServerMetricsStream(
    config: SshConnectionConfig,
    options?: { intervalMs?: number; signal?: AbortSignal },
): Promise<MetricsStreamSession> {
    const intervalMs = clampMetricsInterval(options?.intervalMs);
    const signal = options?.signal;

    const client = await connectSsh(config);
    let channel: ClientChannel;
    try {
        channel = await execStream(client, buildMetricsCommand(intervalMs));
    } catch (err) {
        client.end();
        throw mapSshError(err, config.host, config.port);
    }

    let closed = false;
    let streamError: Error | null = null;
    const queue: ServerMetrics[] = [];
    let notify: (() => void) | null = null;

    const wake = () => {
        if (notify) {
            const fn = notify;
            notify = null;
            fn();
        }
    };

    const close = () => {
        if (closed) return;
        closed = true;
        signal?.removeEventListener("abort", close);
        try {
            channel.close();
        } catch {}
        try {
            client.end();
        } catch {}
        wake();
    };

    if (signal) {
        if (signal.aborted) {
            close();
        } else {
            signal.addEventListener("abort", close, { once: true });
        }
    }

    let buffer = "";
    let previousSample: RawMetricsSample | null = null;

    channel.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");

        while (true) {
            const beginIdx = buffer.indexOf(METRICS_FRAME_BEGIN);
            if (beginIdx === -1) {
                // Keep a small tail in case the begin marker was split across chunks
                if (buffer.length > METRICS_FRAME_BEGIN.length) {
                    buffer = buffer.slice(-METRICS_FRAME_BEGIN.length);
                }
                break;
            }

            const endIdx = buffer.indexOf(METRICS_FRAME_END, beginIdx + METRICS_FRAME_BEGIN.length);
            if (endIdx === -1) {
                if (beginIdx > 0) {
                    buffer = buffer.slice(beginIdx);
                }
                break;
            }

            const frame = buffer.slice(beginIdx + METRICS_FRAME_BEGIN.length, endIdx);
            buffer = buffer.slice(endIdx + METRICS_FRAME_END.length);

            const sample = parseMetricsFrame(frame);
            if (sample) {
                const metrics = computeServerMetrics(sample, previousSample);
                previousSample = sample;
                queue.push(metrics);
                wake();
            }
        }
    });

    channel.stderr.on("data", () => {
        // Drain stderr so the SSH channel window does not stall
    });

    const onError = (err: Error) => {
        if (!closed) {
            streamError = mapSshError(err, config.host, config.port);
        }
        close();
    };

    channel.once("error", onError);
    client.once("error", onError);
    channel.once("close", close);
    client.once("close", close);

    async function* generator(): AsyncGenerator<ServerMetrics, void, void> {
        try {
            while (true) {
                while (queue.length > 0) {
                    yield queue.shift()!;
                }
                if (streamError) {
                    throw streamError;
                }
                if (closed) {
                    return;
                }
                await new Promise<void>((resolve) => {
                    notify = resolve;
                });
            }
        } finally {
            close();
        }
    }

    return { stream: generator(), close };
}
