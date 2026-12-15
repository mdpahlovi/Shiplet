import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../../database";
import { application, chartSource, database, deployment, gitProvider, project, s3Backup, service } from "../../database/schema";
import { assertCanManage, isOrganizationManager, type Actor } from "../../lib/access";
import { decrypt, decryptNullable, encrypt } from "../../lib/crypto";
import { BadRequest, Conflict, NotFound } from "../../lib/errors";
import { getGitClient } from "../git-provider/client";
import { GitProvider } from "../git-provider/service";
import type { S3ConnectionConfig } from "../s3-backup/s3";
import { S3Backup } from "../s3-backup/service";
import { Application } from "./application";
import { assertValidCron, Backup, isSupported as isBackupSupported, toS3Config } from "./backup";
import { Builder } from "./builder";
import { Database } from "./database";
import { Deployment } from "./deployment";
import { Instance } from "./instance";
import type { ServiceModel } from "./model";

type ServiceRow = typeof service.$inferSelect;

const RELEASE_NAME_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

function slugify(value: string) {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 63)
        .replace(/-+$/g, "");
}

function assertValidReleaseName(releaseName: string) {
    if (releaseName.length > 63 || !RELEASE_NAME_PATTERN.test(releaseName)) {
        throw new BadRequest(
            "Release name must be lowercase letters, numbers or '-', start and end with an alphanumeric, max 63 characters",
        );
    }
}

function assertSafeRelativePath(value: string, label: string) {
    if (value.split("/").includes("..")) {
        throw new BadRequest(`${label} cannot contain '..'`);
    }
}

const toPublic = (row: ServiceRow, canManage: boolean) => ({
    ...row,
    canManage,
});

async function assertProjectExists(actor: Actor, projectId: string) {
    const [row] = await db
        .select({ id: project.id, namespace: project.namespace })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, actor.organizationId)))
        .limit(1);

    if (!row) throw new NotFound("Project not found");
    return row;
}

async function assertChartSourceExists(actor: Actor, chartSourceId: string) {
    const [row] = await db
        .select({ id: chartSource.id })
        .from(chartSource)
        .where(and(eq(chartSource.id, chartSourceId), eq(chartSource.organizationId, actor.organizationId)))
        .limit(1);

    if (!row) throw new NotFound("Chart source not found");
}

export abstract class Service {
    static async find(actor: Actor, id: string) {
        const [row] = await db
            .select({ ...getTableColumns(service), namespace: project.namespace })
            .from(service)
            .innerJoin(project, eq(service.projectId, project.id))
            .where(and(eq(service.id, id), eq(project.organizationId, actor.organizationId)))
            .limit(1);

        if (!row) throw new NotFound("Service not found");
        return row;
    }

    static async findApplication(actor: Actor, id: string) {
        const [row] = await db
            .select({
                namespace: project.namespace,
                kind: service.kind,
                release: service.releaseName,
                userId: service.userId,
                application,
            })
            .from(service)
            .innerJoin(project, eq(service.projectId, project.id))
            .leftJoin(application, eq(application.serviceId, service.id))
            .where(and(eq(service.id, id), eq(project.organizationId, actor.organizationId)))
            .limit(1);

        if (!row) throw new NotFound("Service not found");
        if (row.kind !== "application") throw new BadRequest("Service is not an application");
        if (!row.application) throw new NotFound("Application details not found");

        return {
            namespace: row.namespace,
            release: row.release,
            userId: row.userId,
            application: row.application,
        };
    }

    static async findDatabase(actor: Actor, id: string) {
        const [row] = await db
            .select({
                namespace: project.namespace,
                kind: service.kind,
                release: service.releaseName,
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
            release: row.release,
            userId: row.userId,
            database: row.database,
            s3: row.s3Backup ? toS3Config(row.s3Backup) : null,
        };
    }

    static async list(actor: Actor, query: ServiceModel["listQuery"]) {
        await assertProjectExists(actor, query.projectId);

        const { projectId, kind, search, page, limit } = query;
        const pattern = search ? `%${search.trim()}%` : undefined;

        const where = and(
            eq(service.projectId, projectId),
            kind ? eq(service.kind, kind) : undefined,
            pattern
                ? or(ilike(service.name, pattern), ilike(service.description, pattern), ilike(service.releaseName, pattern))
                : undefined,
        );

        const [rows, isManager, count] = await Promise.all([
            db
                .select()
                .from(service)
                .where(where)
                .orderBy(desc(service.createdAt))
                .limit(limit)
                .offset((page - 1) * limit),
            isOrganizationManager(actor),
            db
                .select({ value: sql<number>`count(*)::int` })
                .from(service)
                .where(where),
        ]);

        const total = count[0]?.value ?? 0;

        return {
            success: true,
            message: "Services retrieved successfully",
            data: rows.map((row) => toPublic(row, isManager || row.userId === actor.userId)),
            meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        };
    }

    static async get(actor: Actor, id: string) {
        const { namespace: _, ...row } = await Service.find(actor, id);
        const isManager = await isOrganizationManager(actor);

        return {
            success: true,
            message: "Service retrieved successfully",
            data: toPublic(row, isManager || row.userId === actor.userId),
        };
    }

    static async getResource(actor: Actor, id: string) {
        const row = await Service.find(actor, id);
        const pods = await Instance.list(row.namespace, row.releaseName);

        return {
            success: true,
            message: "Service resources retrieved successfully",
            data: { pods },
        };
    }

    static async logs(actor: Actor, id: string, query: ServiceModel["logsQuery"], signal: AbortSignal) {
        const row = await Service.find(actor, id);

        return Instance.logs(row.namespace, row.releaseName, {
            podName: query.pod,
            container: query.container,
            tailLines: query.tail,
            sinceSeconds: query.sinceSeconds,
            signal,
        });
    }

    static async createApplication(actor: Actor, body: ServiceModel["applicationBody"]) {
        const project = await assertProjectExists(actor, body.projectId);
        const gitProvider = await GitProvider.find(actor, body.gitProviderId);

        const name = body.name.trim();
        const releaseName = slugify(name);
        assertValidReleaseName(releaseName);

        const buildPath = body.buildPath.trim() || "/";
        const dockerfilePath = body.dockerfilePath?.trim() || "Dockerfile";
        assertSafeRelativePath(buildPath, "Build path");
        assertSafeRelativePath(dockerfilePath, "Dockerfile path");

        const [taken] = await db
            .select({ id: service.id })
            .from(service)
            .where(and(eq(service.projectId, project.id), eq(service.releaseName, releaseName)))
            .limit(1);
        if (taken) throw new Conflict(`Release name "${releaseName}" is already used in this project`);

        const id = nanoid();
        const row = await db.transaction(async (tx) => {
            const [createdService] = await tx
                .insert(service)
                .values({
                    id,
                    name,
                    description: body.description?.trim() ?? "",
                    kind: "application",
                    releaseName,
                    projectId: project.id,
                    userId: actor.userId,
                })
                .returning();

            const [createdApplication] = await tx
                .insert(application)
                .values({
                    serviceId: id,
                    gitProviderId: body.gitProviderId,
                    repository: body.repository.trim(),
                    branch: body.branch.trim() || "main",
                    buildPath,
                    buildTool: body.buildTool ?? "railpack",
                    dockerfilePath,
                    port: body.port ?? 3000,
                    autoDeploy: body.autoDeploy ?? true,
                })
                .returning();

            return { service: createdService, application: createdApplication };
        });

        await Deployment.trigger({
            namespace: project.namespace,
            release: releaseName,
            application: row.application,
            gitClient: getGitClient(gitProvider.provider.type),
            trigger: "manual",
            initialReplicas: body.replica ?? 1,
        }).catch((error) => {
            console.error(`Initial deployment failed for service ${id}:`, error);
        });

        return {
            success: true,
            message: "Application service created successfully",
            data: toPublic(row.service, true),
        };
    }

    static async getApplication(actor: Actor, id: string) {
        const row = await Service.findApplication(actor, id);

        return {
            success: true,
            message: "Application retrieved successfully",
            data: row.application,
        };
    }

    static async updateApplication(actor: Actor, id: string, body: ServiceModel["updateApplicationBody"]) {
        const existing = await Service.find(actor, id);
        await assertCanManage(actor, existing.userId);
        if (existing.kind !== "application") throw new BadRequest("Service is not an application");

        if (body.gitProviderId !== undefined) await GitProvider.find(actor, body.gitProviderId);
        if (body.buildPath !== undefined) assertSafeRelativePath(body.buildPath.trim(), "Build path");
        if (body.dockerfilePath !== undefined) assertSafeRelativePath(body.dockerfilePath.trim(), "Dockerfile path");

        const [updated] = await db
            .update(application)
            .set({
                ...(body.gitProviderId !== undefined && { gitProviderId: body.gitProviderId }),
                ...(body.repository !== undefined && { repository: body.repository.trim() }),
                ...(body.branch !== undefined && { branch: body.branch.trim() }),
                ...(body.buildPath !== undefined && { buildPath: body.buildPath.trim() }),
                ...(body.buildTool !== undefined && { buildTool: body.buildTool }),
                ...(body.dockerfilePath !== undefined && { dockerfilePath: body.dockerfilePath.trim() }),
                ...(body.autoDeploy !== undefined && { autoDeploy: body.autoDeploy }),
            })
            .where(eq(application.serviceId, id))
            .returning();

        if (!updated) throw new NotFound("Application details not found");

        return {
            success: true,
            message: "Application updated successfully",
            data: updated,
        };
    }

    static async getEnv(actor: Actor, id: string) {
        const existing = await Service.findApplication(actor, id);
        const data = await Application.getEnv(existing.namespace, existing.release);

        return {
            success: true,
            message: "Environment variables retrieved successfully",
            data: Object.entries(data).map(([key, value]) => ({ key, value })),
        };
    }

    static async updateEnv(actor: Actor, id: string, body: ServiceModel["updateEnvBody"]) {
        const existing = await Service.findApplication(actor, id);
        await assertCanManage(actor, existing.userId);

        const env: Record<string, string> = {};
        const seen = new Set<string>();
        for (const item of body.values) {
            const key = item.key.trim();
            if (seen.has(key)) {
                throw new BadRequest(`Duplicate environment variable key "${key}"`);
            }
            seen.add(key);
            env[key] = item.value;
        }

        await Application.syncEnv(existing.namespace, existing.release, env);

        return {
            success: true,
            message: "Environment variables saved successfully",
            data: Object.entries(env).map(([key, value]) => ({ key, value })),
        };
    }

    static async deployApplication(actor: Actor, id: string) {
        const existing = await Service.findApplication(actor, id);
        await assertCanManage(actor, existing.userId);

        const [provider] = await db
            .select({ type: gitProvider.type })
            .from(gitProvider)
            .where(eq(gitProvider.id, existing.application.gitProviderId))
            .limit(1);
        if (!provider) throw new NotFound("Git provider not found");

        const created = await Deployment.trigger({
            namespace: existing.namespace,
            release: existing.release,
            application: existing.application,
            gitClient: getGitClient(provider.type),
            trigger: "manual",
        });

        return {
            success: true,
            message: "Deployment started",
            data: created,
        };
    }

    static async listDeployments(actor: Actor, id: string) {
        const existing = await Service.findApplication(actor, id);

        const rows = await db
            .select()
            .from(deployment)
            .where(eq(deployment.applicationId, existing.application.id))
            .orderBy(desc(deployment.createdAt));

        return {
            success: true,
            message: "Deployments retrieved successfully",
            data: rows,
        };
    }

    static async getDeployment(actor: Actor, id: string, deploymentId: string) {
        const existing = await Service.find(actor, id);
        if (existing.kind !== "application") throw new BadRequest("Service is not an application");

        const [row] = await db
            .select({ deployment })
            .from(deployment)
            .innerJoin(application, eq(deployment.applicationId, application.id))
            .where(and(eq(deployment.id, deploymentId), eq(application.serviceId, id)))
            .limit(1);

        if (!row) throw new NotFound("Deployment not found");

        return {
            success: true,
            message: "Deployment retrieved successfully",
            data: row.deployment,
        };
    }

    static async cancelDeployment(actor: Actor, id: string, deploymentId: string) {
        const existing = await Service.find(actor, id);
        await assertCanManage(actor, existing.userId);
        if (existing.kind !== "application") throw new BadRequest("Service is not an application");

        const [row] = await db
            .select({ id: deployment.id })
            .from(deployment)
            .innerJoin(application, eq(deployment.applicationId, application.id))
            .where(and(eq(deployment.id, deploymentId), eq(application.serviceId, id)))
            .limit(1);
        if (!row) throw new NotFound("Deployment not found");

        const cancelled = await Deployment.cancel(existing.namespace, deploymentId);
        return {
            success: true,
            message: "Deployment cancelled",
            data: cancelled,
        };
    }

    static async deploymentLogs(
        actor: Actor,
        id: string,
        deploymentId: string,
        query: ServiceModel["deploymentLogsQuery"],
        signal: AbortSignal,
    ) {
        const existing = await Service.find(actor, id);
        if (existing.kind !== "application") throw new BadRequest("Service is not an application");

        const [row] = await db
            .select({ deployment })
            .from(deployment)
            .innerJoin(application, eq(deployment.applicationId, application.id))
            .where(and(eq(deployment.id, deploymentId), eq(application.serviceId, id)))
            .limit(1);
        if (!row) throw new NotFound("Deployment not found");

        if (row.deployment.status !== "running" || !row.deployment.jobName) {
            const logs = row.deployment.logs;
            if (!logs) return null;

            return new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode(logs));
                    controller.close();
                },
            });
        } else {
            return Builder.streamLogs(existing.namespace, row.deployment.jobName, {
                tailLines: query.tail,
                signal,
            });
        }
    }

    static async createDatabase(actor: Actor, body: ServiceModel["databaseBody"]) {
        const project = await assertProjectExists(actor, body.projectId);

        const name = body.name.trim();
        const releaseName = slugify(name);
        assertValidReleaseName(releaseName);
        if (body.engine === "postgresql" && body.username.toLowerCase().startsWith("pg_")) {
            throw new BadRequest("Username cannot start with 'pg_' (reserved prefix)");
        }

        const [taken] = await db
            .select({ id: service.id })
            .from(service)
            .where(and(eq(service.projectId, project.id), eq(service.releaseName, releaseName)))
            .limit(1);
        if (taken) throw new Conflict(`Release name "${releaseName}" is already used in this project`);

        const id = nanoid();
        await Database.deploy({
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
                    .returning();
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
                return created!;
            });

            return {
                success: true,
                message: "Database service created successfully",
                data: toPublic(row, true),
            };
        } catch (error) {
            await Database.remove(project.namespace, releaseName).catch(() => {});
            throw error;
        }
    }

    static async getDatabase(actor: Actor, id: string) {
        const row = await Service.findDatabase(actor, id);

        const endpoints = await Database.endpoints(row.namespace, row.release, row.database.engine);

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

    static async backupDatabase(actor: Actor, id: string, body: ServiceModel["backupDatabaseBody"]) {
        const row = await Service.findDatabase(actor, id);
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

        const endpoints = await Database.endpoints(row.namespace, row.release, updated.engine);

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

    static async listDatabaseBackups(actor: Actor, id: string) {
        const row = await Service.findDatabase(actor, id);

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

    static async triggerDatabaseBackup(actor: Actor, id: string) {
        const row = await Service.findDatabase(actor, id);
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

    static async deleteDatabaseBackup(actor: Actor, id: string, backupId: string) {
        const row = await Service.findDatabase(actor, id);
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

    static async update(actor: Actor, id: string, body: ServiceModel["updateBody"]) {
        const existing = await Service.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const [row] = await db
            .update(service)
            .set({
                ...(body.name !== undefined && { name: body.name.trim() }),
                ...(body.description !== undefined && { description: body.description.trim() }),
            })
            .where(eq(service.id, id))
            .returning();

        return {
            success: true,
            message: "Service updated successfully",
            data: toPublic(row, true),
        };
    }

    static async remove(actor: Actor, id: string) {
        const existing = await Service.find(actor, id);
        await assertCanManage(actor, existing.userId);

        if (existing.kind === "database") {
            await Database.remove(existing.namespace, existing.releaseName);
            await Backup.cleanup(existing.namespace, existing.releaseName);
        } else if (existing.kind === "application") {
            await Application.remove(existing.namespace, existing.releaseName);
        }

        await db.delete(service).where(eq(service.id, id));

        return { success: true, message: "Service deleted successfully" };
    }
}
