import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../../database";
import { chartSource, database, project, service } from "../../database/schema";
import { assertCanManage, isOrganizationManager, type Actor } from "../../lib/access";
import { decrypt, decryptNullable, encrypt } from "../../lib/crypto";
import { BadRequest, Conflict, NotFound } from "../../lib/errors";
import { Database } from "./database";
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

    static async getConnection(actor: Actor, id: string) {
        const [row] = await db
            .select({ service, database, namespace: project.namespace })
            .from(service)
            .innerJoin(project, eq(service.projectId, project.id))
            .leftJoin(database, eq(database.serviceId, service.id))
            .where(and(eq(service.id, id), eq(project.organizationId, actor.organizationId)))
            .limit(1);

        if (!row) throw new NotFound("Service not found");
        if (row.service.kind !== "database") throw new BadRequest("Service is not a database");
        if (!row.database) throw new NotFound("Database details not found");

        const endpoints = await Database.endpoints(row.namespace, row.service.releaseName, row.database.engine);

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
            },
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
        await assertProjectExists(actor, body.projectId);

        return {
            success: true,
            message: "Service created successfully",
            data: toPublic({}, true),
        };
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

            return { success: true, message: "Database service created successfully", data: toPublic(row, true) };
        } catch (error) {
            await Database.remove(project.namespace, releaseName).catch(() => {});
            throw error;
        }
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
        }

        await db.delete(service).where(eq(service.id, id));

        return { success: true, message: "Service deleted successfully" };
    }
}
