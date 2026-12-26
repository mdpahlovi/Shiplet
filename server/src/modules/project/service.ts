import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../../database";
import { project } from "../../database/schema";
import { InferResultType } from "../../database/types";
import { assertCanManage, isOrganizationManager, type Actor } from "../../lib/access";
import { Conflict, Forbidden, NotFound } from "../../lib/errors";
import type { ProjectModel } from "./model";
import { assertValidNamespace, Namespace, slugify } from "./namespace";

const withServices = {
    services: {
        columns: { id: true, name: true, kind: true, releaseName: true },
    },
} as const;

type ProjectRow = InferResultType<"project", typeof withServices>;

const toPublic = async (row: ProjectRow, canManage: boolean) => {
    const { organizationId: _, ...rest } = row;

    const ns = await Namespace.find(row.namespace);
    const status = ns ? (ns.status?.phase ?? "Unknown") : "Missing";

    return { ...rest, status, canManage };
};

async function assertNamespaceUnclaimed(namespace: string) {
    const [existing] = await db.select({ id: project.id }).from(project).where(eq(project.namespace, namespace)).limit(1);
    if (existing) throw new Conflict(`Namespace "${namespace}" is already used by a project`);
}

export abstract class Project {
    static async find(actor: Actor, id: string) {
        const row = await db.query.project.findFirst({
            with: withServices,
            where: and(eq(project.id, id), eq(project.organizationId, actor.organizationId)),
        });

        if (!row) throw new NotFound("Project not found");
        return row;
    }

    static async findByNamespace(actor: Actor, namespace: string) {
        const row = await db.query.project.findFirst({
            with: withServices,
            where: and(eq(project.namespace, namespace), eq(project.organizationId, actor.organizationId)),
        });

        if (!row) throw new NotFound("Project not found");
        return row;
    }

    static async list(actor: Actor, query: ProjectModel["listQuery"]) {
        const { search, page, limit } = query;
        const pattern = search ? `%${search.trim()}%` : undefined;

        const where = and(
            eq(project.organizationId, actor.organizationId),
            pattern ? or(ilike(project.name, pattern), ilike(project.description, pattern), ilike(project.namespace, pattern)) : undefined,
        );

        const [rows, isManager, count] = await Promise.all([
            db.query.project.findMany({
                with: withServices,
                where,
                orderBy: desc(project.createdAt),
                limit,
                offset: (page - 1) * limit,
            }),
            isOrganizationManager(actor),
            db
                .select({ value: sql<number>`count(*)::int` })
                .from(project)
                .where(where),
        ]);

        const data = await Promise.all(rows.map((row) => toPublic(row, isManager || row.userId === actor.userId)));
        const total = count[0]?.value ?? 0;

        return {
            success: true,
            message: "Projects retrieved successfully",
            data,
            meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        };
    }

    static async get(actor: Actor, namespace: string) {
        const row = await Project.findByNamespace(actor, namespace);
        const isManager = await isOrganizationManager(actor);

        return {
            success: true,
            message: "Project retrieved successfully",
            data: await toPublic(row, isManager || row.userId === actor.userId),
        };
    }

    static async availableNamespaces(actor: Actor) {
        if (!(await isOrganizationManager(actor))) throw new Forbidden("Only organization owners and admins can import namespaces");

        const [namespaces, claimed] = await Promise.all([Namespace.list(), db.select({ namespace: project.namespace }).from(project)]);
        const taken = new Set(claimed.map((row) => row.namespace));

        return {
            success: true,
            message: "Namespaces retrieved successfully",
            data: namespaces.filter((ns) => {
                try {
                    assertValidNamespace(ns.name);
                } catch {
                    return false;
                }
                return !taken.has(ns.name);
            }),
        };
    }

    static async create(actor: Actor, body: ProjectModel["createBody"]) {
        const namespace = body.namespace?.trim() || slugify(body.name);
        assertValidNamespace(namespace);

        await assertNamespaceUnclaimed(namespace);
        if (await Namespace.find(namespace)) {
            throw new Conflict(`Namespace "${namespace}" already exists in the cluster.`);
        }

        const id = nanoid();
        await Namespace.create(namespace);

        try {
            await db.insert(project).values({
                id,
                name: body.name.trim(),
                description: body.description?.trim() ?? "",
                namespace,
                origin: "created",
                organizationId: actor.organizationId,
                userId: actor.userId,
            });
        } catch (error) {
            await Namespace.remove(namespace).catch(() => {});
            throw error;
        }

        const row = await Project.find(actor, id);

        return {
            success: true,
            message: "Project created successfully",
            data: await toPublic(row, true),
        };
    }

    static async import(actor: Actor, body: ProjectModel["importBody"]) {
        if (!(await isOrganizationManager(actor))) throw new Forbidden("Only organization owners and admins can import namespaces");

        const namespace = body.namespace.trim();
        assertValidNamespace(namespace);

        const existing = await Namespace.find(namespace);
        if (!existing) throw new NotFound(`Namespace "${namespace}" does not exist in the cluster`);
        await assertNamespaceUnclaimed(namespace);

        const id = nanoid();

        await db.insert(project).values({
            id,
            name: body.name?.trim() || namespace,
            description: body.description?.trim() ?? "",
            namespace,
            origin: "imported",
            organizationId: actor.organizationId,
            userId: actor.userId,
        });

        const row = await Project.find(actor, id);

        return {
            success: true,
            message: "Project imported successfully",
            data: await toPublic(row, true),
        };
    }

    static async update(actor: Actor, id: string, body: ProjectModel["updateBody"]) {
        const existing = await Project.find(actor, id);
        await assertCanManage(actor, existing.userId);

        await db
            .update(project)
            .set({
                ...(body.name !== undefined && { name: body.name.trim() }),
                ...(body.description !== undefined && { description: body.description.trim() }),
            })
            .where(eq(project.id, id));

        const row = await Project.find(actor, id);

        return {
            success: true,
            message: "Project updated successfully",
            data: await toPublic(row, true),
        };
    }

    /** Deletes the project and its namespace. */
    static async remove(actor: Actor, id: string) {
        const existing = await Project.find(actor, id);
        await assertCanManage(actor, existing.userId);

        if (await Namespace.find(existing.namespace)) await Namespace.remove(existing.namespace);

        await db.delete(project).where(eq(project.id, id));

        return { success: true, message: "Project deleted successfully" };
    }
}
