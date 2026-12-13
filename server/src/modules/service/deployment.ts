import { and, eq } from "drizzle-orm";
import { db } from "../../database";
import { application, deployment, project, service } from "../../database/schema";
import { BadRequest, NotFound } from "../../lib/errors";
import type { CommitInfo, GitClient } from "../git-provider/client";
import { buildImageRef } from "../registry/docker";
import { Application } from "./application";
import { Builder } from "./builder";

const CLUSTER_REGISTRY = {
    url: "127.0.0.1:5000",
    username: "shiplet",
    password: "shiplet",
    imagePrefix: null,
};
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
    static async trigger(params: {
        namespace: string;
        release: string;
        application: typeof application.$inferSelect;
        gitClient: GitClient;
        trigger: "manual" | "webhook";
        commit?: CommitInfo;
        initialReplicas?: number;
    }) {
        const { namespace, release, application, gitClient } = params;

        const commit =
            params.commit ?? (await gitClient.getCommitInfo(application.gitProviderId, application.repository, application.branch));

        const jobName = Builder.createJobName(release);

        const [created] = await db
            .insert(deployment)
            .values({
                applicationId: application.id,
                title: commit.message.slice(0, 500),
                repository: application.repository,
                branch: application.branch,
                commit: commit.sha,
                jobName,
                status: "running",
                trigger: params.trigger,
            })
            .returning();

        const image = buildImageRef(CLUSTER_REGISTRY, namespace, release, commit.sha);

        try {
            const registrySecretName = await Application.syncRegistrySecret(namespace, release, CLUSTER_REGISTRY);

            const cloneAuth = await gitClient.getCloneAuth(application.gitProviderId, application.repository);
            const gitSecretName = await Application.syncGitSecret(namespace, release, cloneAuth);

            await Builder.startJob({
                namespace,
                release,
                jobName,
                cloneUrl: cloneAuth.cloneUrl,
                gitSecretName,
                branch: application.branch,
                commit: commit.sha,
                buildPath: application.buildPath,
                buildTool: application.buildTool,
                dockerfilePath: application.dockerfilePath,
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
            namespace,
            release,
            jobName,
            image,
            port: application.port,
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

    static async reconcileRunning() {
        const rows = await db
            .select({
                deployment,
                application,
                service,
                project,
            })
            .from(deployment)
            .innerJoin(application, eq(deployment.applicationId, application.id))
            .innerJoin(service, eq(application.serviceId, service.id))
            .innerJoin(project, eq(service.projectId, project.id))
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

            const image = buildImageRef(CLUSTER_REGISTRY, row.project.namespace, row.service.releaseName, row.deployment.commit);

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
