import { and, desc, eq } from "drizzle-orm";
import { db } from "../../database";
import { database, s3Backup } from "../../database/schema";
import { assertCanManage, isOrganizationManager, visibleTo, type Actor } from "../../lib/access";
import { decrypt, encrypt } from "../../lib/crypto";
import { Conflict, NotFound } from "../../lib/errors";
import type { S3BackupModel } from "./model";
import { normalizeBucket, normalizeEndpoint, normalizeRegion, testS3Connection } from "./s3";

type S3BackupRow = typeof s3Backup.$inferSelect;

const toPublic = ({ secretAccessKey: _secretAccessKey, organizationId: _organizationId, ...rest }: S3BackupRow, canManage: boolean) => ({
    ...rest,
    canManage,
});

const emptyToNull = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

export abstract class S3Backup {
    static async find(actor: Actor, id: string) {
        const [row] = await db
            .select()
            .from(s3Backup)
            .where(and(eq(s3Backup.id, id), visibleTo(s3Backup, actor)))
            .limit(1);

        if (!row) throw new NotFound("S3 backup destination not found");
        return { ...row, secretAccessKey: decrypt(row.secretAccessKey) };
    }

    static async list(actor: Actor) {
        const [rows, isManager] = await Promise.all([
            db.select().from(s3Backup).where(visibleTo(s3Backup, actor)).orderBy(desc(s3Backup.createdAt)),
            isOrganizationManager(actor),
        ]);

        return {
            success: true,
            message: "S3 backup destinations retrieved successfully",
            data: rows.map((row) => toPublic(row, isManager || row.userId === actor.userId)),
        };
    }

    static async get(actor: Actor, id: string) {
        const row = await S3Backup.find(actor, id);
        const isManager = await isOrganizationManager(actor);

        return {
            success: true,
            message: "S3 backup destination retrieved successfully",
            data: toPublic(row, isManager || row.userId === actor.userId),
        };
    }

    static async create(actor: Actor, body: S3BackupModel["createBody"]) {
        const provider = body.provider ?? "s3";
        const bucket = normalizeBucket(body.bucket);
        const region = normalizeRegion(provider, body.region);
        const endpoint = normalizeEndpoint(provider, region, body.endpoint);

        const [row] = await db
            .insert(s3Backup)
            .values({
                name: body.name.trim(),
                description: emptyToNull(body.description),
                provider,
                bucket,
                region,
                endpoint,
                accessKeyId: body.accessKeyId.trim(),
                secretAccessKey: encrypt(body.secretAccessKey),
                shared: body.shared ?? false,
                organizationId: actor.organizationId,
                userId: actor.userId,
            })
            .returning();

        return {
            success: true,
            message: "S3 backup destination created successfully",
            data: toPublic(row, true),
        };
    }

    static async update(actor: Actor, id: string, body: S3BackupModel["updateBody"]) {
        const existing = await S3Backup.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const nextProvider = body.provider ?? existing.provider;
        const nextRegion =
            body.region !== undefined || body.provider !== undefined
                ? normalizeRegion(nextProvider, body.region ?? existing.region)
                : existing.region;
        const endpointChanged = body.endpoint !== undefined || body.provider !== undefined || body.region !== undefined;
        const nextEndpoint = endpointChanged
            ? normalizeEndpoint(nextProvider, nextRegion, body.endpoint ?? existing.endpoint)
            : existing.endpoint;

        const [row] = await db
            .update(s3Backup)
            .set({
                ...(body.name !== undefined && { name: body.name.trim() }),
                ...(body.description !== undefined && { description: emptyToNull(body.description) }),
                ...(body.provider !== undefined && { provider: nextProvider }),
                ...(body.bucket !== undefined && { bucket: normalizeBucket(body.bucket) }),
                ...(body.region !== undefined || body.provider !== undefined ? { region: nextRegion } : {}),
                ...(endpointChanged && { endpoint: nextEndpoint }),
                ...(body.accessKeyId !== undefined && { accessKeyId: body.accessKeyId.trim() }),
                ...(body.secretAccessKey && { secretAccessKey: encrypt(body.secretAccessKey) }),
                ...(body.shared !== undefined && { shared: body.shared }),
            })
            .where(eq(s3Backup.id, id))
            .returning();

        return {
            success: true,
            message: "S3 backup destination updated successfully",
            data: toPublic(row, true),
        };
    }

    static async remove(actor: Actor, id: string) {
        const existing = await S3Backup.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const [inUse] = await db.select({ id: database.id }).from(database).where(eq(database.s3BackupId, id)).limit(1);
        if (inUse) {
            throw new Conflict("This S3 backup destination is currently used by a database service");
        }

        await db.delete(s3Backup).where(eq(s3Backup.id, id));

        return { success: true, message: "S3 backup destination deleted successfully" };
    }

    static async test(body: S3BackupModel["testBody"]) {
        const provider = body.provider ?? "s3";
        const bucket = normalizeBucket(body.bucket);
        const region = normalizeRegion(provider, body.region);
        const endpoint = normalizeEndpoint(provider, region, body.endpoint);

        const result = await testS3Connection({
            provider,
            bucket,
            region,
            endpoint,
            accessKeyId: body.accessKeyId.trim(),
            secretAccessKey: body.secretAccessKey,
        });

        return { success: true, message: result.message, data: result };
    }

    static async testSaved(actor: Actor, id: string) {
        const existing = await S3Backup.find(actor, id);
        const result = await testS3Connection(existing);

        return { success: true, message: result.message, data: result };
    }
}
