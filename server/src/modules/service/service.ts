import type { V1Deployment, V1Job } from "@kubernetes/client-node";
import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import { db } from "../../database";
import { project, service } from "../../database/schema";
import { assertCanManage, isOrganizationManager, type Actor } from "../../lib/access";
import { BadRequest, Conflict, NotFound } from "../../lib/errors";
import { batch, cluster, ignore } from "../../lib/kubernetes";
import { Domain as ApplicationDomain } from "../application/domain";
import { Workload } from "../application/workload";
import { Backup } from "../database/backup";
import { Chart as DatabaseChart } from "../database/chart";
import { Chart as TemplateChart } from "../template/chart";
import { Domain as TemplateDomain } from "../template/domain";
import { Instance } from "./instance";
import type { ServiceModel } from "./model";

export type ServiceRow = typeof service.$inferSelect & { namespace: string };

const RELEASE_NAME_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const RESERVED_RELEASE_NAMES = new Set(["create"]);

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
    if (RESERVED_RELEASE_NAMES.has(releaseName)) {
        throw new BadRequest(`Release name "${releaseName}" is reserved`);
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

export type ResourceStatus = "Healthy" | "Progressing" | "Terminating" | "Failed" | "Unknown" | "Missing";

type Condition = { type?: string; status?: string; reason?: string };

const conditionOf = (conditions: Condition[] | undefined, type: string) => conditions?.find((c) => c.type === type);
const isTrue = (conditions: Condition[] | undefined, type: string) => conditionOf(conditions, type)?.status === "True";

function deploymentStatus(deployment: V1Deployment | undefined): ResourceStatus {
    if (!deployment) return "Missing";

    const { metadata, spec, status } = deployment;
    if (metadata?.deletionTimestamp) return "Terminating";
    if (!status || (status.observedGeneration ?? 0) < (metadata?.generation ?? 0)) return "Progressing";

    const conditions = status.conditions;
    if (conditionOf(conditions, "Progressing")?.reason === "ProgressDeadlineExceeded") return "Failed";
    if (isTrue(conditions, "ReplicaFailure")) return "Failed";

    const desired = spec?.replicas ?? 1;
    const replicas = status.replicas ?? 0;
    const updated = status.updatedReplicas ?? 0;
    const available = status.availableReplicas ?? 0;

    if (updated < desired) return "Progressing";
    if (replicas > updated) return "Progressing";
    if (available < updated) return "Progressing";

    if (desired === 0 || isTrue(conditions, "Available")) return "Healthy";
    return "Unknown";
}

// HelmChart conditions only report job creation/failure; success comes from the helm install job.
function chartStatus(chart: any, job: V1Job | undefined): ResourceStatus {
    if (!chart) return "Missing";
    if (chart.metadata?.deletionTimestamp) return "Terminating";

    const conditions: Condition[] | undefined = chart.status?.conditions;
    if (isTrue(conditions, "Failed")) return "Failed";

    if (job) {
        const jobConditions = job.status?.conditions;
        if (isTrue(jobConditions, "Failed")) return "Failed";
        if (isTrue(jobConditions, "Complete") || (job.status?.succeeded ?? 0) > 0) return "Healthy";
        return "Progressing";
    }

    if (!isTrue(conditions, "JobCreated")) return "Progressing";
    return "Unknown";
}

async function helmJobOf(namespace: string, chart: any) {
    const name: string | undefined = chart?.status?.jobName;
    if (!name) return undefined;
    return await ignore(
        cluster(() => batch.readNamespacedJob({ namespace, name })),
        NotFound,
    );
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

    static async findByRelease(actor: Actor, namespace: string, release: string) {
        const [row] = await db
            .select({ ...getTableColumns(service), namespace: project.namespace })
            .from(service)
            .innerJoin(project, eq(service.projectId, project.id))
            .where(
                and(eq(project.namespace, namespace), eq(service.releaseName, release), eq(project.organizationId, actor.organizationId)),
            )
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
                .select({ ...getTableColumns(service), namespace: project.namespace })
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

    static async get(actor: Actor, namespace: string, release: string) {
        const row = await Service.findByRelease(actor, namespace, release);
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

        existing.name = body.name !== undefined ? body.name.trim() : existing.name;
        existing.description = body.description !== undefined ? body.description.trim() : existing.description;

        await db.update(service).set({ name: existing.name, description: existing.description }).where(eq(service.id, id));

        return {
            success: true,
            message: "Service updated successfully",
            data: toPublicService(existing, true),
        };
    }

    static async remove(actor: Actor, id: string) {
        const existing = await Service.find(actor, id);
        await assertCanManage(actor, existing.userId);

        if (existing.kind === "application") {
            await Workload.remove(existing.namespace, existing.releaseName);
            await ApplicationDomain.cleanup(existing.namespace, existing.releaseName);
        } else if (existing.kind === "database") {
            await DatabaseChart.remove(existing.namespace, existing.releaseName);
            await Backup.cleanup(existing.namespace, existing.releaseName);
        } else if (existing.kind === "template") {
            await TemplateChart.remove(existing.namespace, existing.releaseName);
            await TemplateDomain.cleanup(existing.namespace, existing.releaseName);
        }

        await db.delete(service).where(eq(service.id, id));

        return { success: true, message: "Service deleted successfully" };
    }

    static async getResource(actor: Actor, id: string) {
        const row = await Service.find(actor, id);

        let status: ResourceStatus = "Unknown";
        if (row.kind === "application") {
            const deployment = await Workload.find(row.namespace, row.releaseName);
            status = deploymentStatus(deployment);
        } else if (row.kind === "database") {
            const chart = await DatabaseChart.find(row.namespace, row.releaseName);
            const job = await helmJobOf(row.namespace, chart);
            status = chartStatus(chart, job);
        } else if (row.kind === "template") {
            const chart = await TemplateChart.find(row.namespace, row.releaseName);
            const job = await helmJobOf(row.namespace, chart);
            status = chartStatus(chart, job);
        }

        const [pods, services] = await Promise.all([
            Instance.list(row.namespace, row.releaseName),
            Instance.services(row.namespace, row.releaseName),
        ]);

        return {
            success: true,
            message: "Service resources retrieved successfully",
            data: { status, pods, services },
        };
    }

    static async restartPod(actor: Actor, id: string, podName: string) {
        const row = await Service.find(actor, id);
        await assertCanManage(actor, row.userId);

        await Instance.restart(row.namespace, row.releaseName, podName);

        return {
            success: true,
            message: `Pod "${podName}" is restarting`,
        };
    }

    static async logs(actor: Actor, id: string, query: ServiceModel["logsQuery"], signal: AbortSignal) {
        const row = await Service.find(actor, id);

        return Instance.logs(row.namespace, row.releaseName, {
            podName: query.podName,
            container: query.container,
            tailLines: query.tail,
            sinceSeconds: query.sinceSeconds,
            signal,
        });
    }
}
