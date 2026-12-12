import { and, desc, eq } from "drizzle-orm";
import { db } from "../../database";
import { application, deployment, gitProvider, project, registry, service } from "../../database/schema";
import { decrypt } from "../../lib/crypto";
import { BadRequest, NotFound } from "../../lib/errors";
import { getGitClient, type CommitInfo } from "../git-provider/client";
import { buildImageRef } from "../registry/docker";
import { Application } from "./application";
import { Builder } from "./builder";

const POLL_INTERVAL = 3_000;
const activeWatcher = new Map<string, AbortController>();

function sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        if (signal.aborted) return resolve();
        const timer = setTimeout(resolve, ms);
        signal.addEventListener(
            "abort",
            () => {
                clearTimeout(timer);
                resolve();
            },
            { once: true },
        );
    });
}

type WatchParams = {
    deploymentId: string;
    namespace: string;
    release: string;
    jobName: string;
    image: string;
    port: number;
    replicas?: number;
};

export abstract class Deployment {
    static async trigger(params: { serviceId: string; trigger: "manual" | "webhook"; commit?: CommitInfo; initialReplicas?: number }) {
        const [row] = await db
            .select({
                service,
                project,
                application,
                gitProvider,
                registry,
            })
            .from(service)
            .innerJoin(project, eq(service.projectId, project.id))
            .innerJoin(application, eq(application.serviceId, service.id))
            .innerJoin(gitProvider, eq(application.gitProviderId, gitProvider.id))
            .innerJoin(registry, eq(application.registryId, registry.id))
            .where(eq(service.id, params.serviceId))
            .limit(1);

        if (!row) throw new NotFound("Application service not found");

        const gitClient = getGitClient(row.gitProvider.type);
        const commit =
            params.commit ?? (await gitClient.getCommitInfo(row.gitProvider.id, row.application.repository, row.application.branch));

        const jobName = Builder.createJobName(row.service.releaseName);

        const [created] = await db
            .insert(deployment)
            .values({
                applicationId: row.application.id,
                title: commit.message.slice(0, 500),
                repository: row.application.repository,
                branch: row.application.branch,
                commit: commit.sha,
                jobName,
                status: "running",
                trigger: params.trigger,
            })
            .returning();

        const image = buildImageRef(row.registry, row.project.namespace, row.service.releaseName, commit.sha);

        try {
            const registrySecretName = await Application.syncRegistrySecret(row.project.namespace, row.service.releaseName, {
                url: row.registry.url,
                username: row.registry.username,
                password: decrypt(row.registry.password),
            });

            const cloneAuth = await gitClient.getCloneAuth(row.gitProvider.id, row.application.repository);
            const gitSecretName = await Application.syncGitSecret(row.project.namespace, row.service.releaseName, cloneAuth);

            await Builder.startJob({
                namespace: row.project.namespace,
                release: row.service.releaseName,
                jobName,
                cloneUrl: cloneAuth.cloneUrl,
                gitSecretName,
                branch: row.application.branch,
                commit: commit.sha,
                buildPath: row.application.buildPath,
                buildTool: row.application.buildTool,
                dockerfilePath: row.application.dockerfilePath,
                image,
                registrySecretName,
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : "Failed to start build job";
            await db
                .update(deployment)
                .set({
                    status: "error",
                    logs: `Build initialization failed: ${message}`,
                    finishedAt: new Date(),
                })
                .where(eq(deployment.id, created.id));
            throw error;
        }

        Deployment.watch({
            deploymentId: created.id,
            namespace: row.project.namespace,
            release: row.service.releaseName,
            jobName,
            image,
            port: row.application.port,
            replicas: params.initialReplicas,
        });

        return created;
    }

    static watch(params: WatchParams) {
        if (activeWatcher.has(params.deploymentId)) return;

        const controller = new AbortController();
        activeWatcher.set(params.deploymentId, controller);

        void (async () => {
            try {
                while (!controller.signal.aborted) {
                    const status = await Builder.getJobStatus(params.namespace, params.jobName).catch(() => "running");
                    if (controller.signal.aborted) return;

                    if (status === "running") {
                        await sleep(POLL_INTERVAL, controller.signal);
                        continue;
                    }

                    const logs = await Builder.captureLogs(params.namespace, params.jobName).catch(() => "");

                    if (status === "succeeded") {
                        try {
                            await Application.deploy({
                                namespace: params.namespace,
                                release: params.release,
                                image: params.image,
                                port: params.port,
                                replicas: params.replicas,
                            });

                            await db
                                .update(deployment)
                                .set({
                                    status: "done",
                                    logs,
                                    finishedAt: new Date(),
                                })
                                .where(and(eq(deployment.id, params.deploymentId), eq(deployment.status, "running")));
                        } catch (error) {
                            const reason = error instanceof Error ? error.message : "Rollout failed";
                            await db
                                .update(deployment)
                                .set({
                                    status: "error",
                                    logs: logs ? `${logs}\n\n=== [rollout] ===\n${reason}` : `Rollout failed: ${reason}`,
                                    finishedAt: new Date(),
                                })
                                .where(and(eq(deployment.id, params.deploymentId), eq(deployment.status, "running")));
                        }
                    } else {
                        await db
                            .update(deployment)
                            .set({
                                status: "error",
                                logs: logs || (status === "missing" ? "Build job was removed before completion." : "Build job failed."),
                                finishedAt: new Date(),
                            })
                            .where(and(eq(deployment.id, params.deploymentId), eq(deployment.status, "running")));
                    }

                    return;
                }
            } finally {
                activeWatcher.delete(params.deploymentId);
            }
        })();
    }

    static async cancel(namespace: string, deploymentId: string) {
        const [row] = await db.select().from(deployment).where(eq(deployment.id, deploymentId)).limit(1);
        if (!row) throw new NotFound("Deployment not found");
        if (row.status !== "running") {
            throw new BadRequest("Only running deployments can be cancelled");
        }

        const watcher = activeWatcher.get(deploymentId);
        if (watcher) {
            watcher.abort();
            activeWatcher.delete(deploymentId);
        }

        const logs = row.jobName ? await Builder.captureLogs(namespace, row.jobName).catch(() => "") : "";
        if (row.jobName) {
            await Builder.cancelJob(namespace, row.jobName).catch(() => {});
        }

        const [updated] = await db
            .update(deployment)
            .set({
                status: "cancelled",
                logs: logs ? `${logs}\n\nDeployment cancelled by user.` : "Deployment cancelled by user.",
                finishedAt: new Date(),
            })
            .where(eq(deployment.id, deploymentId))
            .returning();

        return updated;
    }

    static async list(applicationId: string, limit = 20) {
        return db
            .select()
            .from(deployment)
            .where(eq(deployment.applicationId, applicationId))
            .orderBy(desc(deployment.createdAt))
            .limit(limit);
    }

    static async reconcileRunning() {
        const rows = await db
            .select({
                deployment,
                application,
                service,
                project,
                registry,
            })
            .from(deployment)
            .innerJoin(application, eq(deployment.applicationId, application.id))
            .innerJoin(service, eq(application.serviceId, service.id))
            .innerJoin(project, eq(service.projectId, project.id))
            .innerJoin(registry, eq(application.registryId, registry.id))
            .where(eq(deployment.status, "running"));

        for (const row of rows) {
            if (!row.deployment.jobName) {
                await db
                    .update(deployment)
                    .set({
                        status: "error",
                        logs: "Build job reference missing after restart.",
                        finishedAt: new Date(),
                    })
                    .where(eq(deployment.id, row.deployment.id));
                continue;
            }

            const image = buildImageRef(row.registry, row.project.namespace, row.service.releaseName, row.deployment.commit);

            Deployment.watch({
                deploymentId: row.deployment.id,
                namespace: row.project.namespace,
                release: row.service.releaseName,
                jobName: row.deployment.jobName,
                image,
                port: row.application.port,
            });
        }
    }
}
