import { and, eq, getTableColumns, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../../database";
import { database, project, s3Backup, service } from "../../database/schema";
import { assertCanManage, type Actor } from "../../lib/access";
import { decrypt, decryptNullable, encrypt } from "../../lib/crypto";
import { BadRequest, NotFound } from "../../lib/errors";
import type { S3ConnectionConfig } from "../s3-backup/s3";
import { S3Backup } from "../s3-backup/service";
import { assertProjectExists, assertReleaseNameAvailable, assertValidReleaseName, slugify, toPublicService } from "../service/service";
import { assertValidCron, Backup, isSupported as isBackupSupported, toS3Config } from "./backup";
import { Chart } from "./chart";
import type { DatabaseModel } from "./model";

export abstract class Database {
    static async find(actor: Actor, id: string) {
        const [row] = await db
            .select({
                namespace: project.namespace,
                name: service.name,
                kind: service.kind,
                release: service.releaseName,
                projectId: service.projectId,
                userId: service.userId,
                database,
                s3Backup,
            })
            .from(service)
            .innerJoin(project, eq(service.projectId, project.id))
            .leftJoin(database, eq(database.serviceId, service.id))
            .leftJoin(s3Backup, eq(database.s3BackupId, s3Backup.id))
            .where(and(eq(service.id, id), eq(project.organizationId, actor.organizationId)))
            .limit(1);

        if (!row) throw new NotFound("Service not found");
        if (row.kind !== "database") throw new BadRequest("Service is not a database");
        if (!row.database) throw new NotFound("Database details not found");

        return {
            namespace: row.namespace,
            name: row.name,
            release: row.release,
            projectId: row.projectId,
            userId: row.userId,
            database: row.database,
            s3: row.s3Backup ? toS3Config(row.s3Backup) : null,
        };
    }

    static async create(actor: Actor, body: DatabaseModel["createBody"]) {
        const project = await assertProjectExists(actor, body.projectId);

        const name = body.name.trim();
        const releaseName = slugify(name);
        assertValidReleaseName(releaseName);
        if (body.engine === "postgresql" && body.username.toLowerCase().startsWith("pg_")) {
            throw new BadRequest("Username cannot start with 'pg_' (reserved prefix)");
        }

        await assertReleaseNameAvailable(project.id, releaseName);

        const id = nanoid();
        await Chart.deploy({
            namespace: project.namespace,
            release: releaseName,
            body,
        });

        try {
            const row = await db.transaction(async (tx) => {
                const [created] = await tx
                    .insert(service)
                    .values({
                        id,
                        name,
                        description: body.description?.trim() ?? "",
                        kind: "database",
                        releaseName,
                        projectId: project.id,
                        userId: actor.userId,
                    })
                    .returning({ ...getTableColumns(service), namespace: sql<string>`${project.namespace}` });
                await tx.insert(database).values({
                    serviceId: id,
                    engine: body.engine,
                    ...(body.engine === "redis"
                        ? { password: encrypt(body.password) }
                        : {
                              database: body.database,
                              username: body.username,
                              password: encrypt(body.password),
                              rootPassword: encrypt(body.rootPassword),
                          }),
                });
                return created;
            });

            return {
                success: true,
                message: "Database service created successfully",
                data: toPublicService(row, true),
            };
        } catch (error) {
            await Chart.remove(project.namespace, releaseName).catch(() => {});
            throw error;
        }
    }

    static async get(actor: Actor, id: string) {
        const row = await Database.find(actor, id);

        const endpoints = await Chart.endpoints(row.namespace, row.release, row.database.engine);

        return {
            success: true,
            message: "Database connection retrieved successfully",
            data: {
                engine: row.database.engine,
                ...endpoints,
                database: row.database.database,
                username: row.database.username,
                password: decrypt(row.database.password),
                rootPassword: decryptNullable(row.database.rootPassword),
                backupEnabled: row.database.backupEnabled,
                backupCron: row.database.backupCron,
                backupRetention: row.database.backupRetention,
                s3BackupId: row.database.s3BackupId,
            },
        };
    }

    static async deploy(actor: Actor, id: string) {
        const row = await Database.find(actor, id);
        await assertCanManage(actor, row.userId);

        let body: DatabaseModel["createBody"];
        if (row.database.engine === "redis") {
            body = {
                projectId: row.projectId,
                name: row.name,
                engine: "redis",
                replica: 0,
                password: decrypt(row.database.password),
            };
        } else {
            if (!row.database.database || !row.database.username || !row.database.rootPassword) {
                throw new BadRequest("Database credentials are incomplete");
            }
            body = {
                projectId: row.projectId,
                name: row.name,
                engine: row.database.engine,
                replica: 0,
                database: row.database.database,
                username: row.database.username,
                password: decrypt(row.database.password),
                rootPassword: decrypt(row.database.rootPassword),
            };
        }

        await Chart.deploy({
            namespace: row.namespace,
            release: row.release,
            body,
        });

        return {
            success: true,
            message: "Database deployment started",
        };
    }

    static async updateBackup(actor: Actor, id: string, body: DatabaseModel["backupBody"]) {
        const row = await Database.find(actor, id);
        await assertCanManage(actor, row.userId);

        if (!isBackupSupported(row.database.engine)) {
            throw new BadRequest(`S3 backups are not supported for ${row.database.engine}`);
        }

        const backupCron = assertValidCron(body.backupCron);
        const s3BackupId = body.s3BackupId?.trim() || null;

        if (body.backupEnabled && !s3BackupId) {
            throw new BadRequest("S3 backup destination is required when backups are enabled");
        }

        let s3Config: S3ConnectionConfig | null = null;
        if (s3BackupId) {
            if (s3BackupId !== row.database.s3BackupId) {
                const destination = await S3Backup.find(actor, s3BackupId);
                s3Config = {
                    provider: destination.provider,
                    bucket: destination.bucket,
                    region: destination.region,
                    endpoint: destination.endpoint,
                    accessKeyId: destination.accessKeyId,
                    secretAccessKey: destination.secretAccessKey,
                };
            } else {
                if (!row.s3) throw new NotFound("S3 backup destination not found");
                s3Config = row.s3;
            }
        }

        await Backup.config({
            namespace: row.namespace,
            release: row.release,
            engine: row.database.engine,
            enabled: body.backupEnabled,
            schedule: backupCron,
            s3: s3Config,
        });

        const [updated] = await db
            .update(database)
            .set({
                backupEnabled: body.backupEnabled,
                backupCron,
                backupRetention: body.backupRetention,
                s3BackupId,
            })
            .where(eq(database.id, row.database.id))
            .returning();

        if (s3Config && body.backupRetention < row.database.backupRetention) {
            void Backup.prune(row.namespace, row.release, s3Config, body.backupRetention).catch((error) => {
                console.error(`Failed to prune old backups for ${row.namespace}/${row.release}:`, error);
            });
        }

        const endpoints = await Chart.endpoints(row.namespace, row.release, updated.engine);

        return {
            success: true,
            message: "Database backup configuration updated successfully",
            data: {
                engine: updated.engine,
                ...endpoints,
                database: updated.database,
                username: updated.username,
                password: decrypt(updated.password),
                rootPassword: decryptNullable(updated.rootPassword),
                backupEnabled: updated.backupEnabled,
                backupCron: updated.backupCron,
                backupRetention: updated.backupRetention,
                s3BackupId: updated.s3BackupId,
            },
        };
    }

    static async listBackups(actor: Actor, id: string) {
        const row = await Database.find(actor, id);

        const snapshots = await Backup.list({
            namespace: row.namespace,
            release: row.release,
            engine: row.database.engine,
            s3: row.s3,
        });

        return {
            success: true,
            message: "Database backups retrieved successfully",
            data: snapshots,
        };
    }

    static async triggerBackup(actor: Actor, id: string) {
        const row = await Database.find(actor, id);
        await assertCanManage(actor, row.userId);

        const snapshot = await Backup.trigger({
            namespace: row.namespace,
            release: row.release,
            engine: row.database.engine,
            s3: row.s3,
            retention: row.database.backupRetention,
        });

        return {
            success: true,
            message: "Database backup started",
            data: snapshot,
        };
    }

    static async deleteBackup(actor: Actor, id: string, backupId: string) {
        const row = await Database.find(actor, id);
        await assertCanManage(actor, row.userId);

        await Backup.remove({
            namespace: row.namespace,
            release: row.release,
            engine: row.database.engine,
            s3: row.s3,
            backupId,
        });

        return {
            success: true,
            message: "Backup snapshot deleted successfully",
        };
    }
}
