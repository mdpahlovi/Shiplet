import { and, desc, eq } from "drizzle-orm";
import { db } from "../../database";
import { sshKey } from "../../database/schema";
import { assertCanManage, isOrganizationManager, visibleTo, type Actor } from "../../lib/access";
import { decryptNullable, encryptNullable } from "../../lib/crypto";
import { NotFound } from "../../lib/errors";
import { generateSshKeyPair, parseOpenSshPublicKey, resolveImportedKeyPair } from "./keys";
import type { SshKeyModel } from "./model";

type SshKeyRow = typeof sshKey.$inferSelect;

const toPublic = ({ privateKey, organizationId: _organizationId, ...rest }: SshKeyRow, canManage: boolean) => ({
    ...rest,
    hasPrivateKey: Boolean(privateKey),
    canManage,
});

const emptyToNull = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

export abstract class SshKey {
    /** Loads an SSH key visible to the actor (including its decrypted private key for internal use). */
    static async find(actor: Actor, id: string) {
        const [row] = await db
            .select()
            .from(sshKey)
            .where(and(eq(sshKey.id, id), visibleTo(sshKey, actor)))
            .limit(1);

        if (!row) throw new NotFound("SSH key not found");
        return { ...row, privateKey: decryptNullable(row.privateKey) };
    }

    static async list(actor: Actor) {
        const [rows, isManager] = await Promise.all([
            db.select().from(sshKey).where(visibleTo(sshKey, actor)).orderBy(desc(sshKey.createdAt)),
            isOrganizationManager(actor),
        ]);

        return {
            success: true,
            message: "SSH keys retrieved successfully",
            data: rows.map((row) => toPublic(row, isManager || row.userId === actor.userId)),
        };
    }

    static async get(actor: Actor, id: string) {
        const row = await SshKey.find(actor, id);
        const isManager = await isOrganizationManager(actor);

        return {
            success: true,
            message: "SSH key retrieved successfully",
            data: toPublic(row, isManager || row.userId === actor.userId),
        };
    }

    static async create(actor: Actor, body: SshKeyModel["createBody"]) {
        const name = body.name.trim();
        const rawPrivate = body.privateKey?.trim() || "";
        const rawPublic = body.publicKey?.trim() || "";

        let publicKey: string;
        let privateKey: string | null = null;
        let fingerprint: string;

        if (rawPrivate) {
            const resolved = resolveImportedKeyPair(rawPrivate, rawPublic || undefined, name);
            publicKey = resolved.publicKey;
            privateKey = resolved.privateKey;
            fingerprint = resolved.fingerprint;
        } else if (rawPublic) {
            const parsed = parseOpenSshPublicKey(rawPublic);
            publicKey = parsed.publicKey;
            fingerprint = parsed.fingerprint;
        } else {
            const generated = generateSshKeyPair(body.type ?? "ed25519", name);
            publicKey = generated.publicKey;
            privateKey = generated.privateKey;
            fingerprint = generated.fingerprint;
        }

        const [row] = await db
            .insert(sshKey)
            .values({
                name,
                description: emptyToNull(body.description),
                publicKey,
                privateKey: encryptNullable(privateKey),
                fingerprint,
                shared: body.shared ?? false,
                organizationId: actor.organizationId,
                userId: actor.userId,
            })
            .returning();

        return {
            success: true,
            message: "SSH key created successfully",
            data: toPublic(row, true),
        };
    }

    static async update(actor: Actor, id: string, body: SshKeyModel["updateBody"]) {
        const existing = await SshKey.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const nextName = body.name !== undefined ? body.name.trim() : existing.name;
        const rawPrivate = body.privateKey?.trim();
        const rawPublic = body.publicKey?.trim();

        let keyUpdates: Partial<Pick<SshKeyRow, "publicKey" | "privateKey" | "fingerprint">> = {};

        if (rawPrivate) {
            const resolved = resolveImportedKeyPair(rawPrivate, rawPublic || undefined, nextName);
            keyUpdates = {
                publicKey: resolved.publicKey,
                privateKey: encryptNullable(resolved.privateKey),
                fingerprint: resolved.fingerprint,
            };
        } else if (rawPublic) {
            const parsed = parseOpenSshPublicKey(rawPublic);
            keyUpdates = {
                publicKey: parsed.publicKey,
                fingerprint: parsed.fingerprint,
            };
        }

        const [row] = await db
            .update(sshKey)
            .set({
                ...(body.name !== undefined && { name: nextName }),
                ...(body.description !== undefined && { description: emptyToNull(body.description) }),
                ...(body.shared !== undefined && { shared: body.shared }),
                ...keyUpdates,
            })
            .where(eq(sshKey.id, id))
            .returning();

        return {
            success: true,
            message: "SSH key updated successfully",
            data: toPublic(row, true),
        };
    }

    static async remove(actor: Actor, id: string) {
        const existing = await SshKey.find(actor, id);
        await assertCanManage(actor, existing.userId);

        await db.delete(sshKey).where(eq(sshKey.id, id));

        return { success: true, message: "SSH key deleted successfully" };
    }
}
