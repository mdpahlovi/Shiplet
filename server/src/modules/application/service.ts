import { and, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "../../database";
import { application, deployment, gitProvider, project, service } from "../../database/schema";
import { assertCanManage, type Actor } from "../../lib/access";
import { BadRequest, NotFound } from "../../lib/errors";
import { getGitClient } from "../git-provider/client";
import { GitProvider } from "../git-provider/service";
import { assertProjectExists, assertReleaseNameAvailable, assertValidReleaseName, slugify, toPublicService } from "../service/service";
import { Builder } from "./builder";
import { Deployment } from "./deployment";
import type { ApplicationModel } from "./model";
import { Workload } from "./workload";

function assertSafeRelativePath(value: string, label: string) {
    if (value.split("/").includes("..")) {
        throw new BadRequest(`${label} cannot contain '..'`);
    }
}

export abstract class Application {
    static async find(actor: Actor, id: string) {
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

    static async create(actor: Actor, body: ApplicationModel["createBody"]) {
        const project = await assertProjectExists(actor, body.projectId);
        const provider = await GitProvider.find(actor, body.gitProviderId);

        const name = body.name.trim();
        const releaseName = slugify(name);
        assertValidReleaseName(releaseName);

        const buildPath = body.buildPath.trim() || "/";
        const dockerfilePath = body.dockerfilePath?.trim() || "Dockerfile";
        assertSafeRelativePath(buildPath, "Build path");
        assertSafeRelativePath(dockerfilePath, "Dockerfile path");

        await assertReleaseNameAvailable(project.id, releaseName);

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
                    autoDeploy: body.autoDeploy ?? true,
                })
                .returning();

            return { service: createdService, application: createdApplication };
        });

        await Deployment.trigger({
            namespace: project.namespace,
            release: releaseName,
            application: row.application,
            gitClient: getGitClient(provider.provider.type),
            trigger: "manual",
        }).catch((error) => {
            console.error(`Initial deployment failed for service ${id}:`, error);
        });

        return {
            success: true,
            message: "Application service created successfully",
            data: toPublicService(row.service, true),
        };
    }

    static async get(actor: Actor, id: string) {
        const row = await Application.find(actor, id);

        return {
            success: true,
            message: "Application retrieved successfully",
            data: row.application,
        };
    }

    static async update(actor: Actor, id: string, body: ApplicationModel["updateBody"]) {
        const existing = await Application.find(actor, id);
        await assertCanManage(actor, existing.userId);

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
        const existing = await Application.find(actor, id);
        const data = await Workload.getEnv(existing.namespace, existing.release);

        return {
            success: true,
            message: "Environment variables retrieved successfully",
            data: Object.entries(data).map(([key, value]) => ({ key, value })),
        };
    }

    static async updateEnv(actor: Actor, id: string, body: ApplicationModel["updateEnvBody"]) {
        const existing = await Application.find(actor, id);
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

        await Workload.syncEnv(existing.namespace, existing.release, env);

        return {
            success: true,
            message: "Environment variables saved successfully",
            data: Object.entries(env).map(([key, value]) => ({ key, value })),
        };
    }

    static async listDomains(actor: Actor, id: string) {
        const existing = await Application.find(actor, id);
        const domains = await Workload.listDomains(existing.namespace, existing.release);

        return {
            success: true,
            message: "Domains retrieved successfully",
            data: domains,
        };
    }

    static async createDomain(actor: Actor, id: string, body: ApplicationModel["createDomainBody"]) {
        const existing = await Application.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const created = await Workload.createDomain(existing.namespace, existing.release, body);

        return {
            success: true,
            message: "Domain created successfully",
            data: created,
        };
    }

    static async updateDomain(actor: Actor, id: string, domainId: string, body: ApplicationModel["updateDomainBody"]) {
        const existing = await Application.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const updated = await Workload.updateDomain(existing.namespace, existing.release, domainId, body);

        return {
            success: true,
            message: "Domain updated successfully",
            data: updated,
        };
    }

    static async deleteDomain(actor: Actor, id: string, domainId: string) {
        const existing = await Application.find(actor, id);
        await assertCanManage(actor, existing.userId);

        await Workload.deleteDomain(existing.namespace, existing.release, domainId);

        return {
            success: true,
            message: "Domain deleted successfully",
        };
    }

    static async deploy(actor: Actor, id: string) {
        const existing = await Application.find(actor, id);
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
        const existing = await Application.find(actor, id);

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
        const existing = await Application.find(actor, id);

        const [row] = await db
            .select()
            .from(deployment)
            .where(and(eq(deployment.id, deploymentId), eq(deployment.applicationId, existing.application.id)))
            .limit(1);

        if (!row) throw new NotFound("Deployment not found");

        return {
            success: true,
            message: "Deployment retrieved successfully",
            data: row,
        };
    }

    static async cancelDeployment(actor: Actor, id: string, deploymentId: string) {
        const existing = await Application.find(actor, id);
        await assertCanManage(actor, existing.userId);

        const [row] = await db
            .select({ id: deployment.id })
            .from(deployment)
            .where(and(eq(deployment.id, deploymentId), eq(deployment.applicationId, existing.application.id)))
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
        query: ApplicationModel["deploymentLogsQuery"],
        signal: AbortSignal,
    ) {
        const existing = await Application.find(actor, id);

        const [row] = await db
            .select()
            .from(deployment)
            .where(and(eq(deployment.id, deploymentId), eq(deployment.applicationId, existing.application.id)))
            .limit(1);
        if (!row) throw new NotFound("Deployment not found");

        if (row.status !== "running" || !row.jobName) {
            const logs = row.logs;
            if (!logs) return null;

            return new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode(logs));
                    controller.close();
                },
            });
        }

        return Builder.streamLogs(existing.namespace, row.jobName, {
            tailLines: query.tail,
            signal,
        });
    }
}
