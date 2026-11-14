import { and, desc, eq } from "drizzle-orm";
import { db } from "../../database";
import { registry } from "../../database/schema";
import { assertCanManage, isOrganizationManager, visibleTo, type Actor } from "../../lib/access";
import { decrypt, encrypt } from "../../lib/crypto";
import { NotFound } from "../../lib/errors";
import { normalizeRegistryUrl, verifyRegistryCredentials } from "./docker";
import type { RegistryModel } from "./model";

type RegistryRow = typeof registry.$inferSelect;

/** Strips secrets and adds per-actor permissions. */
const toPublic = ({ password: _password, organizationId: _organizationId, ...rest }: RegistryRow, actor: Actor, isManager: boolean) => ({
    ...rest,
    canManage: isManager || rest.userId === actor.userId,
});

const emptyToNull = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

export abstract class Registry {
    /** Loads a registry visible to the actor (including its decrypted password for internal use). */
    static async find(actor: Actor, id: string) {
        const [row] = await db
            .select()
            .from(registry)
            .where(and(eq(registry.id, id), visibleTo(registry, actor)))
            .limit(1);

        if (!row) throw new NotFound("Registry not found");
        return { ...row, password: decrypt(row.password) };
    }

    static async list(actor: Actor) {
        const [rows, isManager] = await Promise.all([
            db.select().from(registry).where(visibleTo(registry, actor)).orderBy(desc(registry.createdAt)),
            isOrganizationManager(actor),
        ]);

        return {
            success: true,
            message: "Registries retrieved successfully",
            data: rows.map((row) => toPublic(row, actor, isManager)),
        };
    }

    static async get(actor: Actor, id: string) {
        const row = await Registry.find(actor, id);
        return {
            success: true,
            message: "Registry retrieved successfully",
            data: toPublic(row, actor, await isOrganizationManager(actor)),
        };
    }

    static async create(actor: Actor, body: RegistryModel["createBody"]) {
        const [row] = await db
            .insert(registry)
            .values({
                name: body.name.trim(),
                type: body.type,
                url: normalizeRegistryUrl(body.type, body.url),
                username: body.username.trim(),
                password: encrypt(body.password),
                imagePrefix: emptyToNull(body.imagePrefix),
                shared: body.shared ?? false,
                organizationId: actor.organizationId,
                userId: actor.userId,
            })
            .returning();

        return {
            success: true,
            message: "Registry created successfully",
            data: toPublic(row, actor, await isOrganizationManager(actor)),
        };
    }

    static async update(actor: Actor, id: string, body: RegistryModel["updateBody"]) {
        const existing = await Registry.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const type = body.type ?? existing.type;
        const urlChanged = body.url !== undefined || body.type !== undefined;

        const [row] = await db
            .update(registry)
            .set({
                ...(body.name !== undefined && { name: body.name.trim() }),
                ...(body.type !== undefined && { type }),
                ...(urlChanged && { url: normalizeRegistryUrl(type, body.url ?? existing.url) }),
                ...(body.username !== undefined && { username: body.username.trim() }),
                ...(body.password && { password: encrypt(body.password) }),
                ...(body.imagePrefix !== undefined && { imagePrefix: emptyToNull(body.imagePrefix) }),
                ...(body.shared !== undefined && { shared: body.shared }),
            })
            .where(eq(registry.id, id))
            .returning();

        return {
            success: true,
            message: "Registry updated successfully",
            data: toPublic(row, actor, await isOrganizationManager(actor)),
        };
    }

    static async remove(actor: Actor, id: string) {
        const existing = await Registry.find(actor, id);
        await assertCanManage(actor, existing.userId);

        await db.delete(registry).where(eq(registry.id, id));

        return { success: true, message: "Registry deleted successfully" };
    }

    static async test(body: RegistryModel["testBody"]) {
        const message = await verifyRegistryCredentials({
            url: normalizeRegistryUrl(body.type, body.url),
            username: body.username.trim(),
            password: body.password,
        });

        return { success: true, message, data: { ok: true, message } };
    }

    static async testSaved(actor: Actor, id: string) {
        const existing = await Registry.find(actor, id);
        const message = await verifyRegistryCredentials(existing);

        return { success: true, message, data: { ok: true, message } };
    }
}
