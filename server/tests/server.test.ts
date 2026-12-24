import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { Server as SshServer, utils as sshUtils } from "ssh2";
import { app } from "../src/app";
import { db } from "../src/database";
import { server } from "../src/database/schema";
import {
    buildMetricsCommand,
    computeServerMetrics,
    METRICS_FRAME_BEGIN,
    METRICS_FRAME_END,
    parseMetricsFrame,
} from "../src/modules/server/metrics";
import { createTestUser, request, type TestUser } from "./helpers";

function createTestSshServer(options: { acceptedPublicKeys: Set<string>; password: string; username: string }) {
    const hostKey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" });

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
                    if (
                        ctx.key.algo === parsed.type &&
                        ctx.key.data.length === pubBlob.length &&
                        crypto.timingSafeEqual(ctx.key.data, pubBlob)
                    ) {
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
                session.on("exec", (acceptExec, _rejectExec, info) => {
                    const stream = acceptExec();
                    if (info.command === "hostname && uname -srm") {
                        stream.write("vps-test-01\nLinux 6.8.0 x86_64\n");
                        stream.exit(0);
                        stream.end();
                    } else if (info.command === "echo hello") {
                        stream.write("hello\n");
                        stream.exit(0);
                        stream.end();
                    } else if (info.command.includes(METRICS_FRAME_BEGIN)) {
                        const frame1 = [
                            METRICS_FRAME_BEGIN,
                            "1000.00 3900.00",
                            "===ID===",
                            "boot_id=6f1c2e3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a",
                            "machine_id=0123456789abcdef0123456789abcdef",
                            "===CPU===",
                            "cpu  1000 0 500 8500 0 0 0 0 0 0",
                            "===MEM===",
                            "MemTotal:        8388608 kB",
                            "MemAvailable:    6291456 kB",
                            "===DF===",
                            "/dev/sda1 107374182400 26843545600 80530636800 25% /",
                            "===NET===",
                            "    lo: 999999 100 0 0 0 0 0 0 999999 100 0 0 0 0 0 0",
                            "  eth0: 100000 100 0 0 0 0 0 0 50000 50 0 0 0 0 0 0",
                            METRICS_FRAME_END,
                        ].join("\n");
                        const frame2 = [
                            METRICS_FRAME_BEGIN,
                            "1002.00 3901.50",
                            "===ID===",
                            "boot_id=6f1c2e3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a",
                            "machine_id=0123456789abcdef0123456789abcdef",
                            "===CPU===",
                            "cpu  1200 0 550 8750 0 0 0 0 0 0",
                            "===MEM===",
                            "MemTotal:        8388608 kB",
                            "MemAvailable:    6291456 kB",
                            "===DF===",
                            "/dev/sda1 107374182400 26843545600 80530636800 25% /",
                            "===NET===",
                            "    lo: 1999999 200 0 0 0 0 0 0 1999999 200 0 0 0 0 0 0",
                            "  eth0: 120000 120 0 0 0 0 0 0 60000 60 0 0 0 0 0 0",
                            METRICS_FRAME_END,
                        ].join("\n");
                        stream.write(`${frame1}\n${frame2}\n`);
                        stream.exit(0);
                        stream.end();
                    } else {
                        stream.stderr.write(`unknown: ${info.command}\n`);
                        stream.exit(127);
                        stream.end();
                    }
                });
            });
        });
    });

    return new Promise<{ server: SshServer; port: number }>((resolve, reject) => {
        sshServer.once("error", reject);
        sshServer.listen(0, "127.0.0.1", () => {
            const addr = sshServer.address() as AddressInfo;
            resolve({ server: sshServer, port: addr.port });
        });
    });
}

describe("server SSH helpers", () => {
    it("parses metrics frames and computes CPU, RAM, storage, and network deltas", () => {
        const raw1 = [
            "100.00 300.00",
            "===ID===",
            "boot_id=11111111-2222-3333-4444-555555555555",
            "machine_id=abcdef0123456789abcdef0123456789",
            "===CPU===",
            "cpu  1000 0 500 8500 0 0 0 0 0 0",
            "===MEM===",
            "MemTotal:        8388608 kB",
            "MemAvailable:    6291456 kB",
            "===DF===",
            "/dev/sda1 1000000000 250000000 750000000 25% /",
            "===NET===",
            "    lo: 500000 10 0 0 0 0 0 0 500000 10 0 0 0 0 0 0",
            "docker0: 888888 10 0 0 0 0 0 0 888888 10 0 0 0 0 0 0",
            "  eth0:10000 10 0 0 0 0 0 0 4000 5 0 0 0 0 0 0",
        ].join("\n");
        const raw2 = [
            "102.00 301.00",
            "===ID===",
            "boot_id=11111111-2222-3333-4444-555555555555",
            "machine_id=abcdef0123456789abcdef0123456789",
            "===CPU===",
            "cpu  1200 0 550 8750 0 0 0 0 0 0",
            "===MEM===",
            "MemTotal:        8388608 kB",
            "MemAvailable:    6291456 kB",
            "===DF===",
            "/dev/sda1 1000000000 250000000 750000000 25% /",
            "===NET===",
            "    lo: 900000 20 0 0 0 0 0 0 900000 20 0 0 0 0 0 0",
            "docker0: 999999 20 0 0 0 0 0 0 999999 20 0 0 0 0 0 0",
            "  eth0:30000 30 0 0 0 0 0 0 10000 15 0 0 0 0 0 0",
        ].join("\n");

        const sample1 = parseMetricsFrame(raw1);
        const sample2 = parseMetricsFrame(raw2);
        expect(sample1).not.toBeNull();
        expect(sample2).not.toBeNull();

        const m1 = computeServerMetrics(sample1!, null);
        expect(m1.bootId).toBe("11111111-2222-3333-4444-555555555555");
        expect(m1.machineId).toBe("abcdef0123456789abcdef0123456789");
        expect(m1.cpu.usagePercent).toBe(0);
        expect(m1.memory).toEqual({
            usedBytes: 2097152 * 1024,
            totalBytes: 8388608 * 1024,
            usagePercent: 25,
        });
        expect(m1.storage).toEqual({
            usedBytes: 250000000,
            totalBytes: 1000000000,
            usagePercent: 25,
        });
        expect(m1.network).toEqual({
            rxBytesPerSec: 0,
            txBytesPerSec: 0,
            rxTotalBytes: 10000,
            txTotalBytes: 4000,
        });

        const m2 = computeServerMetrics(sample2!, sample1!);
        expect(m2.bootId).toBe("11111111-2222-3333-4444-555555555555");
        expect(m2.machineId).toBe("abcdef0123456789abcdef0123456789");
        expect(m2.cpu.usagePercent).toBe(50);
        expect(m2.network).toEqual({
            rxBytesPerSec: 10000,
            txBytesPerSec: 3000,
            rxTotalBytes: 30000,
            txTotalBytes: 10000,
        });

        const rebooted = computeServerMetrics({ ...sample2!, bootId: "99999999-2222-3333-4444-555555555555" }, sample1!);
        expect(rebooted.bootId).toBe("99999999-2222-3333-4444-555555555555");
        expect(rebooted.cpu.usagePercent).toBe(0);
        expect(rebooted.network.rxBytesPerSec).toBe(0);
        expect(rebooted.network.txBytesPerSec).toBe(0);
    });

    it("normalizes missing or uninitialized bootId and machineId to null", () => {
        const uninitialized = parseMetricsFrame(
            [
                "100.00 300.00",
                "===ID===",
                "boot_id=",
                "machine_id=uninitialized",
                "===CPU===",
                "cpu  1000 0 500 8500 0 0 0 0 0 0",
                "===MEM===",
                "MemTotal:        8388608 kB",
                "MemAvailable:    6291456 kB",
                "===DF===",
                "/dev/sda1 1000000000 250000000 750000000 25% /",
                "===NET===",
                "  eth0:10000 10 0 0 0 0 0 0 4000 5 0 0 0 0 0 0",
            ].join("\n"),
        );
        expect(uninitialized).not.toBeNull();
        expect(uninitialized!.bootId).toBeNull();
        expect(uninitialized!.machineId).toBeNull();

        const withoutIdSection = parseMetricsFrame(
            [
                "100.00 300.00",
                "===CPU===",
                "cpu  1000 0 500 8500 0 0 0 0 0 0",
                "===MEM===",
                "MemTotal:        8388608 kB",
                "MemAvailable:    6291456 kB",
                "===DF===",
                "/dev/sda1 1000000000 250000000 750000000 25% /",
                "===NET===",
                "  eth0:10000 10 0 0 0 0 0 0 4000 5 0 0 0 0 0 0",
            ].join("\n"),
        );
        expect(withoutIdSection).not.toBeNull();
        expect(withoutIdSection!.bootId).toBeNull();
        expect(withoutIdSection!.machineId).toBeNull();
        expect(withoutIdSection!.uptimeSec).toBe(100);

        const command = buildMetricsCommand(2000);
        expect(command).toContain("/proc/sys/kernel/random/boot_id");
        expect(command).toContain("/etc/machine-id");
        expect(command).toContain("/var/lib/dbus/machine-id");
        expect(command).toContain("===ID===");
    });
});

describe("servers API", () => {
    let owner: TestUser;
    let teammate: TestUser;
    let outsider: TestUser;
    let sshKeyId: string;
    let sshPublicKey: string;

    const acceptedKeys = new Set<string>();
    let sshTestServer: SshServer;
    let sshPort: number;

    beforeAll(async () => {
        owner = await createTestUser();
        teammate = await createTestUser({ organizationId: owner.organizationId });
        outsider = await createTestUser();

        const generated = await request("POST", "/api/ssh-keys", {
            cookie: owner.cookie,
            body: { name: "VPS Deploy Key", type: "ed25519" },
        });
        expect(generated.status).toBe(200);
        sshKeyId = generated.body.data.id;
        sshPublicKey = generated.body.data.publicKey;
        acceptedKeys.add(sshPublicKey);

        const started = await createTestSshServer({
            acceptedPublicKeys: acceptedKeys,
            username: "deploy",
            password: "vps-secret-password",
        });
        sshTestServer = started.server;
        sshPort = started.port;
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => sshTestServer.close(() => resolve()));
    });

    it("requires authentication", async () => {
        const res = await request("GET", "/api/servers");
        expect(res.status).toBe(401);
    });

    it("validates the request body", async () => {
        const res = await request("POST", "/api/servers", { cookie: owner.cookie, body: { name: "" } });
        expect(res.status).toBe(422);
    });

    it("rejects creating or updating a public-only SSH key", async () => {
        const pubOnlyCreate = await request("POST", "/api/ssh-keys", {
            cookie: owner.cookie,
            body: { name: "Public Only Key", publicKey: sshPublicKey },
        });
        expect(pubOnlyCreate.status).toBe(400);

        const pubOnlyUpdate = await request("PUT", `/api/ssh-keys/${sshKeyId}`, {
            cookie: owner.cookie,
            body: { publicKey: sshPublicKey },
        });
        expect(pubOnlyUpdate.status).toBe(400);
    });

    it("rejects creating an ssh_key server without a key", async () => {
        const missingKey = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: { name: "Missing Key VPS", host: "127.0.0.1", authType: "ssh_key" },
        });
        expect(missingKey.status).toBe(400);
    });

    it("creates a server with an SSH key and never exposes sensitive fields", async () => {
        const res = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: {
                name: "Primary VPS",
                description: "Production node",
                host: "127.0.0.1",
                port: sshPort,
                username: "deploy",
                authType: "ssh_key",
                sshKeyId,
            },
        });

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({
            name: "Primary VPS",
            description: "Production node",
            host: "127.0.0.1",
            port: sshPort,
            username: "deploy",
            authType: "ssh_key",
            sshKeyId,
            hasPassword: false,
            shared: false,
            canManage: true,
        });
        expect(res.body.data.password).toBeUndefined();
        expect(res.body.data.organizationId).toBeUndefined();
    });

    it("creates a password-auth server, encrypts the password, and never returns it", async () => {
        const res = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: {
                name: "Password VPS",
                host: "127.0.0.1",
                port: sshPort,
                username: "deploy",
                authType: "password",
                password: "vps-secret-password",
            },
        });

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({
            name: "Password VPS",
            authType: "password",
            sshKeyId: null,
            hasPassword: true,
        });
        expect(res.body.data.password).toBeUndefined();

        const [row] = await db.select().from(server).where(eq(server.id, res.body.data.id));
        expect(row.password).not.toBe("vps-secret-password");
        expect(row.password?.startsWith("enc:v1:")).toBe(true);
    });

    it("scopes private servers to their owner and shared ones to the organization", async () => {
        const shared = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: {
                name: "Shared VPS",
                host: "127.0.0.1",
                port: sshPort,
                username: "deploy",
                authType: "ssh_key",
                sshKeyId,
                shared: true,
            },
        });
        expect(shared.status).toBe(200);

        const teammateList = await request("GET", "/api/servers", { cookie: teammate.cookie });
        const names = teammateList.body.data.map((s: { name: string }) => s.name);
        expect(names).toContain("Shared VPS");
        expect(names).not.toContain("Primary VPS");

        const outsiderList = await request("GET", "/api/servers", { cookie: outsider.cookie });
        expect(outsiderList.body.data).toHaveLength(0);

        const outsiderGet = await request("GET", `/api/servers/${shared.body.data.id}`, { cookie: outsider.cookie });
        expect(outsiderGet.status).toBe(404);

        const searched = await request("GET", "/api/servers?search=Shared&page=1&limit=10", { cookie: owner.cookie });
        expect(searched.status).toBe(200);
        expect(searched.body.data.map((s: { name: string }) => s.name)).toEqual(["Shared VPS"]);
        expect(searched.body.meta).toMatchObject({ page: 1, limit: 10, total: 1, totalPages: 1 });
    });

    it("lets only the creator or an organization admin modify or exec on a shared server", async () => {
        const created = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: {
                name: "Team VPS",
                host: "127.0.0.1",
                port: sshPort,
                username: "deploy",
                authType: "ssh_key",
                sshKeyId,
                shared: true,
            },
        });
        const id = created.body.data.id;

        const teammateView = await request("GET", `/api/servers/${id}`, { cookie: teammate.cookie });
        expect(teammateView.body.data.canManage).toBe(false);

        const forbiddenUpdate = await request("PUT", `/api/servers/${id}`, { cookie: teammate.cookie, body: { name: "Hijacked" } });
        expect(forbiddenUpdate.status).toBe(403);

        const forbiddenExec = await request("POST", `/api/servers/${id}/exec`, {
            cookie: teammate.cookie,
            body: { command: "echo hello" },
        });
        expect(forbiddenExec.status).toBe(403);

        const forbiddenDelete = await request("DELETE", `/api/servers/${id}`, { cookie: teammate.cookie });
        expect(forbiddenDelete.status).toBe(403);

        const admin = await createTestUser({ organizationId: owner.organizationId, role: "admin" });
        const adminUpdate = await request("PUT", `/api/servers/${id}`, {
            cookie: admin.cookie,
            body: { name: "Renamed by admin" },
        });
        expect(adminUpdate.status).toBe(200);
        expect(adminUpdate.body.data.name).toBe("Renamed by admin");
    });

    it("updates fields and preserves the stored password when omitted", async () => {
        const created = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: {
                name: "Updatable VPS",
                host: "127.0.0.1",
                port: sshPort,
                username: "deploy",
                authType: "password",
                password: "initial-password",
            },
        });
        const id = created.body.data.id;
        const [before] = await db.select().from(server).where(eq(server.id, id));

        const updated = await request("PUT", `/api/servers/${id}`, {
            cookie: owner.cookie,
            body: { name: "Renamed VPS", password: "" },
        });
        expect(updated.status).toBe(200);
        expect(updated.body.data.name).toBe("Renamed VPS");

        const [after] = await db.select().from(server).where(eq(server.id, id));
        expect(after.password).toBe(before.password);
    });

    it("deletes a server", async () => {
        const created = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: {
                name: "Temp VPS",
                host: "127.0.0.1",
                port: sshPort,
                username: "deploy",
                authType: "ssh_key",
                sshKeyId,
            },
        });
        const id = created.body.data.id;

        const res = await request("DELETE", `/api/servers/${id}`, { cookie: owner.cookie });
        expect(res.status).toBe(200);

        const after = await request("GET", `/api/servers/${id}`, { cookie: owner.cookie });
        expect(after.status).toBe(404);
    });

    describe("SSH connectivity and command execution", () => {
        it("tests an unsaved server connection using a saved SSH key", async () => {
            const res = await request("POST", "/api/servers/test", {
                cookie: owner.cookie,
                body: {
                    host: "127.0.0.1",
                    port: sshPort,
                    username: "deploy",
                    authType: "ssh_key",
                    sshKeyId,
                },
            });

            expect(res.status).toBe(200);
            expect(res.body.data).toMatchObject({
                ok: true,
                hostname: "vps-test-01",
                os: "Linux 6.8.0 x86_64",
            });
            expect(typeof res.body.data.latencyMs).toBe("number");
        });

        it("tests a saved SSH-key server", async () => {
            const created = await request("POST", "/api/servers", {
                cookie: owner.cookie,
                body: {
                    name: "Live Key VPS",
                    host: "127.0.0.1",
                    port: sshPort,
                    username: "deploy",
                    authType: "ssh_key",
                    sshKeyId,
                },
            });
            const id = created.body.data.id;

            const testRes = await request("POST", `/api/servers/${id}/test`, { cookie: owner.cookie });
            expect(testRes.status).toBe(200);
            expect(testRes.body.data.ok).toBe(true);
            expect(testRes.body.data.hostname).toBe("vps-test-01");
        });

        it("tests a saved password-auth server using its decrypted password", async () => {
            const created = await request("POST", "/api/servers", {
                cookie: owner.cookie,
                body: {
                    name: "Live Password VPS",
                    host: "127.0.0.1",
                    port: sshPort,
                    username: "deploy",
                    authType: "password",
                    password: "vps-secret-password",
                },
            });

            const testRes = await request("POST", `/api/servers/${created.body.data.id}/test`, { cookie: owner.cookie });
            expect(testRes.status).toBe(200);
            expect(testRes.body.data.ok).toBe(true);
        });

        it("returns an error when authentication fails", async () => {
            const created = await request("POST", "/api/servers", {
                cookie: owner.cookie,
                body: {
                    name: "Bad Creds VPS",
                    host: "127.0.0.1",
                    port: sshPort,
                    username: "deploy",
                    authType: "password",
                    password: "wrong-password",
                },
            });
            const id = created.body.data.id;

            const testRes = await request("POST", `/api/servers/${id}/test`, { cookie: owner.cookie });
            expect(testRes.status).toBe(400);
            expect(testRes.body.message).toContain("authentication failed");
        });

        it("executes commands on a saved VPS server over SSH", async () => {
            const created = await request("POST", "/api/servers", {
                cookie: owner.cookie,
                body: {
                    name: "Exec VPS",
                    host: "127.0.0.1",
                    port: sshPort,
                    username: "deploy",
                    authType: "ssh_key",
                    sshKeyId,
                },
            });
            const id = created.body.data.id;

            const okExec = await request("POST", `/api/servers/${id}/exec`, {
                cookie: owner.cookie,
                body: { command: "echo hello" },
            });
            expect(okExec.status).toBe(200);
            expect(okExec.body.data).toEqual({
                stdout: "hello\n",
                stderr: "",
                exitCode: 0,
                signal: null,
            });

            const errExec = await request("POST", `/api/servers/${id}/exec`, {
                cookie: owner.cookie,
                body: { command: "nope" },
            });
            expect(errExec.status).toBe(200);
            expect(errExec.body.data).toEqual({
                stdout: "",
                stderr: "unknown: nope\n",
                exitCode: 127,
                signal: null,
            });
        });

        it("streams live server metrics over SSE", async () => {
            const created = await request("POST", "/api/servers", {
                cookie: owner.cookie,
                body: {
                    name: "Metrics VPS",
                    host: "127.0.0.1",
                    port: sshPort,
                    username: "deploy",
                    authType: "ssh_key",
                    sshKeyId,
                },
            });
            const id = created.body.data.id;

            const res = await app.handle(
                new Request(`http://localhost:4000/api/servers/${id}/metrics?interval=1000`, {
                    method: "GET",
                    headers: { cookie: owner.cookie },
                }),
            );

            expect(res.status).toBe(200);
            expect(res.headers.get("content-type")).toContain("text/event-stream");

            const body = await res.text();
            const dataLines = body
                .split(/\r?\n/)
                .filter((line) => line.startsWith("data:"))
                .map((line) => JSON.parse(line.slice("data:".length).trim()));

            expect(dataLines.length).toBe(2);
            expect(dataLines[0].bootId).toBe("6f1c2e3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a");
            expect(dataLines[0].machineId).toBe("0123456789abcdef0123456789abcdef");
            expect(dataLines[0].memory.usagePercent).toBe(25);
            expect(dataLines[0].storage.usagePercent).toBe(25);
            expect(dataLines[1].bootId).toBe("6f1c2e3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a");
            expect(dataLines[1].machineId).toBe("0123456789abcdef0123456789abcdef");
            expect(dataLines[1].cpu.usagePercent).toBe(50);
            expect(dataLines[1].network.rxBytesPerSec).toBe(10000);
            expect(dataLines[1].network.txBytesPerSec).toBe(5000);
        });
    });
});
