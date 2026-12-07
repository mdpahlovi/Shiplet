import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../../database";
import { server, sshKey } from "../../database/schema";
import { assertCanManage, isOrganizationManager, visibleTo, type Actor } from "../../lib/access";
import { decryptNullable, encryptNullable } from "../../lib/crypto";
import { BadRequest, NotFound } from "../../lib/errors";
import { SshKey } from "../ssh-key/service";
import { openServerMetricsStream } from "./metrics";
import type { ServerModel } from "./model";
import { execSshCommand, normalizeHost, testSshConnection, type SshConnectionConfig } from "./ssh";

type ServerRow = typeof server.$inferSelect;

const toPublic = ({ password, organizationId: _organizationId, ...rest }: ServerRow, canManage: boolean) => ({
    ...rest,
    hasPassword: Boolean(password),
    canManage,
});

const emptyToNull = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

export abstract class Server {
    /** Loads a server visible to the actor (including its decrypted password for internal use). */
    static async find(actor: Actor, id: string) {
        const [row] = await db
            .select()
            .from(server)
            .where(and(eq(server.id, id), visibleTo(server, actor)))
            .limit(1);

        if (!row) throw new NotFound("Server not found");
        return { ...row, password: decryptNullable(row.password) };
    }

    static async resolveConnectionConfig(actor: Actor, row: ServerRow & { password: string | null }): Promise<SshConnectionConfig> {
        if (row.authType === "ssh_key") {
            if (!row.sshKeyId) {
                throw new BadRequest("Server has no SSH key attached");
            }

            const [key] = await db
                .select()
                .from(sshKey)
                .where(and(eq(sshKey.id, row.sshKeyId), eq(sshKey.organizationId, actor.organizationId)))
                .limit(1);

            if (!key) {
                throw new BadRequest("Attached SSH key no longer exists");
            }

            const privateKey = decryptNullable(key.privateKey);
            if (!privateKey) {
                throw new BadRequest("Attached SSH key has no private key");
            }

            return {
                host: row.host,
                port: row.port,
                username: row.username,
                privateKey,
            };
        }

        if (!row.password) {
            throw new BadRequest("Server has no password configured");
        }

        return {
            host: row.host,
            port: row.port,
            username: row.username,
            password: row.password,
        };
    }

    private static async assertUsableSshKey(actor: Actor, sshKeyId: string) {
        const key = await SshKey.find(actor, sshKeyId);
        if (!key.privateKey) {
            throw new BadRequest("Selected SSH key has no private key");
        }
        return key;
    }

    static async list(actor: Actor, query: ServerModel["listQuery"]) {
        const { search, page, limit } = query;
        const pattern = search?.trim() ? `%${search.trim()}%` : undefined;

        const where = and(
            visibleTo(server, actor),
            pattern
                ? or(
                      ilike(server.name, pattern),
                      ilike(server.host, pattern),
                      ilike(server.username, pattern),
                      ilike(server.description, pattern),
                  )
                : undefined,
        );

        const [rows, isManager, count] = await Promise.all([
            db
                .select()
                .from(server)
                .where(where)
                .orderBy(desc(server.createdAt))
                .limit(limit)
                .offset((page - 1) * limit),
            isOrganizationManager(actor),
            db
                .select({ value: sql<number>`count(*)::int` })
                .from(server)
                .where(where),
        ]);

        const total = count[0]?.value ?? 0;

        return {
            success: true,
            message: "Servers retrieved successfully",
            data: rows.map((row) => toPublic(row, isManager || row.userId === actor.userId)),
            meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        };
    }

    static async get(actor: Actor, id: string) {
        const row = await Server.find(actor, id);
        const isManager = await isOrganizationManager(actor);

        return {
            success: true,
            message: "Server retrieved successfully",
            data: toPublic(row, isManager || row.userId === actor.userId),
        };
    }

    static async create(actor: Actor, body: ServerModel["createBody"]) {
        const host = normalizeHost(body.host);
        const port = body.port ?? 22;
        const username = body.username?.trim() || "root";
        const authType = body.authType ?? "ssh_key";

        let sshKeyId: string | null = null;
        let password: string | null = null;

        if (authType === "ssh_key") {
            const keyId = emptyToNull(body.sshKeyId);
            if (!keyId) throw new BadRequest("An SSH key is required when authType is 'ssh_key'");
            await Server.assertUsableSshKey(actor, keyId);
            sshKeyId = keyId;
        } else {
            if (!body.password) throw new BadRequest("A password is required when authType is 'password'");
            password = encryptNullable(body.password);
        }

        const [row] = await db
            .insert(server)
            .values({
                name: body.name.trim(),
                description: emptyToNull(body.description),
                host,
                port,
                username,
                authType,
                sshKeyId,
                password,
                shared: body.shared ?? false,
                organizationId: actor.organizationId,
                userId: actor.userId,
            })
            .returning();

        return {
            success: true,
            message: "Server created successfully",
            data: toPublic(row, true),
        };
    }

    static async update(actor: Actor, id: string, body: ServerModel["updateBody"]) {
        const existing = await Server.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const nextAuthType = body.authType ?? existing.authType;
        let nextSshKeyId: string | null = existing.sshKeyId;
        let passwordUpdate: { password?: string | null } = {};

        if (nextAuthType === "ssh_key") {
            const requestedKeyId = body.sshKeyId !== undefined ? emptyToNull(body.sshKeyId) : existing.sshKeyId;
            if (!requestedKeyId) {
                throw new BadRequest("An SSH key is required when authType is 'ssh_key'");
            }
            if (requestedKeyId !== existing.sshKeyId) {
                await Server.assertUsableSshKey(actor, requestedKeyId);
            }
            nextSshKeyId = requestedKeyId;
            if (existing.authType !== "ssh_key") {
                passwordUpdate = { password: null };
            }
        } else {
            nextSshKeyId = null;
            if (body.password) {
                passwordUpdate = { password: encryptNullable(body.password) };
            } else if (!existing.password) {
                throw new BadRequest("A password is required when authType is 'password'");
            }
        }

        const [row] = await db
            .update(server)
            .set({
                ...(body.name !== undefined && { name: body.name.trim() }),
                ...(body.description !== undefined && { description: emptyToNull(body.description) }),
                ...(body.host !== undefined && { host: normalizeHost(body.host) }),
                ...(body.port !== undefined && { port: body.port }),
                ...(body.username !== undefined && { username: body.username.trim() }),
                authType: nextAuthType,
                sshKeyId: nextSshKeyId,
                ...passwordUpdate,
                ...(body.shared !== undefined && { shared: body.shared }),
            })
            .where(eq(server.id, id))
            .returning();

        return {
            success: true,
            message: "Server updated successfully",
            data: toPublic(row, true),
        };
    }

    static async remove(actor: Actor, id: string) {
        const existing = await Server.find(actor, id);
        await assertCanManage(actor, existing.userId);

        await db.delete(server).where(eq(server.id, id));

        return { success: true, message: "Server deleted successfully" };
    }

    static async test(actor: Actor, body: ServerModel["testBody"]) {
        const host = normalizeHost(body.host);
        const port = body.port ?? 22;
        const username = body.username?.trim() || "root";
        const authType = body.authType ?? "ssh_key";

        let config: SshConnectionConfig;
        if (authType === "ssh_key") {
            const keyId = emptyToNull(body.sshKeyId);
            if (!keyId) throw new BadRequest("An SSH key is required when authType is 'ssh_key'");
            const key = await Server.assertUsableSshKey(actor, keyId);
            config = { host, port, username, privateKey: key.privateKey };
        } else {
            if (!body.password) throw new BadRequest("A password is required when authType is 'password'");
            config = { host, port, username, password: body.password };
        }

        const result = await testSshConnection(config);
        return { success: true, message: result.message, data: result };
    }

    static async testSaved(actor: Actor, id: string) {
        const existing = await Server.find(actor, id);
        const config = await Server.resolveConnectionConfig(actor, existing);
        const result = await testSshConnection(config);

        return { success: true, message: result.message, data: result };
    }

    static async exec(actor: Actor, id: string, body: ServerModel["execBody"]) {
        const existing = await Server.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const config = await Server.resolveConnectionConfig(actor, existing);
        const result = await execSshCommand(config, body.command, { timeoutMs: body.timeoutMs });

        return {
            success: true,
            message: "Command executed successfully",
            data: result,
        };
    }

    static async openMetricsStream(actor: Actor, id: string, options?: { intervalMs?: number; signal?: AbortSignal }) {
        const existing = await Server.find(actor, id);
        const config = await Server.resolveConnectionConfig(actor, existing);
        return openServerMetricsStream(config, options);
    }
}
