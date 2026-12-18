import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import { db } from "../../database";
import { project, service } from "../../database/schema";
import { assertCanManage, isOrganizationManager, type Actor } from "../../lib/access";
import { BadRequest, Conflict, NotFound } from "../../lib/errors";
import { Workload } from "../application/workload";
import { Backup } from "../database/backup";
import { Chart } from "../database/chart";
import { Instance } from "./instance";
import type { ServiceModel } from "./model";

export type ServiceRow = typeof service.$inferSelect;

const RELEASE_NAME_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

export function slugify(value: string) {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 63)
        .replace(/-+$/g, "");
}

export function assertValidReleaseName(releaseName: string) {
    if (releaseName.length > 63 || !RELEASE_NAME_PATTERN.test(releaseName)) {
        throw new BadRequest(
            "Release name must be lowercase letters, numbers or '-', start and end with an alphanumeric, max 63 characters",
        );
    }
}

export async function assertProjectExists(actor: Actor, projectId: string) {
    const [row] = await db
        .select({ id: project.id, namespace: project.namespace })
        .from(project)
        .where(and(eq(project.id, projectId), eq(project.organizationId, actor.organizationId)))
        .limit(1);

    if (!row) throw new NotFound("Project not found");
    return row;
}

export async function assertReleaseNameAvailable(projectId: string, releaseName: string) {
    const [taken] = await db
        .select({ id: service.id })
        .from(service)
        .where(and(eq(service.projectId, projectId), eq(service.releaseName, releaseName)))
        .limit(1);

    if (taken) throw new Conflict(`Release name "${releaseName}" is already used in this project`);
}

export const toPublicService = (row: ServiceRow, canManage: boolean) => ({
    ...row,
    canManage,
});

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
        const { projectId, kind, search, page, limit } = query;
        const pattern = search ? `%${search.trim()}%` : undefined;

        const where = and(
            eq(project.organizationId, actor.organizationId),
            projectId ? eq(service.projectId, projectId) : undefined,
            kind ? eq(service.kind, kind) : undefined,
            pattern
                ? or(ilike(service.name, pattern), ilike(service.description, pattern), ilike(service.releaseName, pattern))
                : undefined,
        );

        const [rows, isManager, count] = await Promise.all([
            db
                .select(getTableColumns(service))
                .from(service)
                .innerJoin(project, eq(service.projectId, project.id))
                .where(where)
                .orderBy(desc(service.createdAt))
                .limit(limit)
                .offset((page - 1) * limit),
            isOrganizationManager(actor),
            db
                .select({ value: sql<number>`count(*)::int` })
                .from(service)
                .innerJoin(project, eq(service.projectId, project.id))
                .where(where),
        ]);

        const total = count[0]?.value ?? 0;

        return {
            success: true,
            message: "Services retrieved successfully",
            data: rows.map((row) => toPublicService(row, isManager || row.userId === actor.userId)),
            meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        };
    }

    static async get(actor: Actor, id: string) {
        const { namespace: _, ...row } = await Service.find(actor, id);
        const isManager = await isOrganizationManager(actor);

        return {
            success: true,
            message: "Service retrieved successfully",
            data: toPublicService(row, isManager || row.userId === actor.userId),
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
            data: toPublicService(row, true),
        };
    }

    static async remove(actor: Actor, id: string) {
        const existing = await Service.find(actor, id);
        await assertCanManage(actor, existing.userId);

        if (existing.kind === "database") {
            await Chart.remove(existing.namespace, existing.releaseName);
            await Backup.cleanup(existing.namespace, existing.releaseName);
        } else if (existing.kind === "application") {
            await Workload.remove(existing.namespace, existing.releaseName);
        }

        await db.delete(service).where(eq(service.id, id));

        return { success: true, message: "Service deleted successfully" };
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
}
