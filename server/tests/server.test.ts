import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { Server as SshServer, utils as sshUtils } from "ssh2";
import { db } from "../src/database";
import { server } from "../src/database/schema";
import { normalizeHost } from "../src/modules/server/ssh";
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
    it("normalizes valid server hosts", () => {
        expect(normalizeHost(" 192.168.1.10 ")).toBe("192.168.1.10");
        expect(normalizeHost("ssh://vps.example.com")).toBe("vps.example.com");
        expect(normalizeHost("[::1]")).toBe("::1");
        expect(normalizeHost("2001:db8::1")).toBe("2001:db8::1");
    });

    it("rejects invalid hosts", () => {
        expect(() => normalizeHost("   ")).toThrow();
        expect(() => normalizeHost("root@10.0.0.1")).toThrow();
        expect(() => normalizeHost("10.0.0.1/path")).toThrow();
        expect(() => normalizeHost("bad host")).toThrow();
    });
});

describe("servers API", () => {
    let owner: TestUser;
    let teammate: TestUser;
    let outsider: TestUser;
    let sshKeyId: string;
    let sshPublicKey: string;
    let pubOnlyKeyId: string;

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

        const pubOnly = await request("POST", "/api/ssh-keys", {
            cookie: owner.cookie,
            body: { name: "Public Only Key", publicKey: sshPublicKey },
        });
        expect(pubOnly.status).toBe(200);
        pubOnlyKeyId = pubOnly.body.data.id;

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

    it("rejects creating an ssh_key server without a key or with a public-only key", async () => {
        const missingKey = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: { name: "Missing Key VPS", host: "127.0.0.1", authType: "ssh_key" },
        });
        expect(missingKey.status).toBe(400);

        const publicOnly = await request("POST", "/api/servers", {
            cookie: owner.cookie,
            body: { name: "PubOnly VPS", host: "127.0.0.1", authType: "ssh_key", sshKeyId: pubOnlyKeyId },
        });
        expect(publicOnly.status).toBe(400);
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
    });
});
