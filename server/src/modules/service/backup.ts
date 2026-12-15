import type { V1Job } from "@kubernetes/client-node";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "../../database";
import { database, project, s3Backup, service } from "../../database/schema";
import { decrypt } from "../../lib/crypto";
import { BadRequest, NotFound } from "../../lib/errors";
import { batch, cluster, core, custom } from "../../lib/kubernetes";
import { deleteS3Object, listS3Objects, pruneS3Objects, type S3ConnectionConfig } from "../s3-backup/s3";
import { HELM_CHART, fullnameOf, truncate, type DatabaseEngine } from "./database";

const POLL_INTERVAL_MS = 5_000;
const WATCH_TIMEOUT_MS = 60 * 60 * 1000;
const RETENTION_SWEEP_INTERVAL_MS = 60 * 60 * 1000;

export const secretNameOf = (release: string) => `${truncate(release, 49)}-backup-secret`;
export const cronJobNameOf = (engine: DatabaseEngine, release: string) => `${fullnameOf(engine, release)}-backup`;
export const prefixOf = (namespace: string, release: string) => `${namespace}/${release}`;

export function toS3Config(row: typeof s3Backup.$inferSelect): S3ConnectionConfig {
    return {
        provider: row.provider,
        bucket: row.bucket,
        region: row.region,
        endpoint: row.endpoint,
        accessKeyId: row.accessKeyId,
        secretAccessKey: decrypt(row.secretAccessKey),
    };
}

export function isSupported(engine: DatabaseEngine): boolean {
    return engine === "postgresql" || engine === "mysql" || engine === "mongodb";
}

async function ignore<T>(call: Promise<T>, error: new (...args: never[]) => Error) {
    try {
        return await call;
    } catch (e) {
        if (e instanceof error) return undefined;
        throw e;
    }
}

export function assertValidCron(raw: string): string {
    const expression = raw.trim().replace(/\s+/g, " ");
    if (!expression) {
        throw new BadRequest("Cron expression is required");
    }

    let nextRun: Date | null;
    try {
        nextRun = Bun.cron.parse(expression);
    } catch {
        throw new BadRequest("Invalid cron expression. Use 5-field cron syntax (e.g. '0 3 * * *').");
    }

    if (nextRun === null) {
        throw new BadRequest("Cron expression never matches a valid calendar date.");
    }

    return expression;
}

export type BackupValuesParams = {
    namespace: string;
    release: string;
    enabled: boolean;
    schedule: string;
    s3: {
        endpoint: string;
        bucket: string;
    } | null;
};

export function buildBackupValues(params: BackupValuesParams): Record<string, unknown> {
    if (!params.s3) {
        return { enabled: false };
    }

    return {
        enabled: true,
        schedule: params.schedule,
        suspend: !params.enabled,
        archivePrefix: params.release,
        s3: {
            endpoint: params.s3.endpoint,
            bucket: params.s3.bucket,
            prefix: prefixOf(params.namespace, params.release),
            createBucketIfNotExists: false,
            existingSecret: secretNameOf(params.release),
        },
    };
}

type BackupJobSummary = {
    name: string;
    status: "running" | "success" | "failed";
    startedAt: Date;
};

function summarizeJob(job: V1Job): BackupJobSummary {
    const succeeded = (job.status?.succeeded ?? 0) > 0 || job.status?.conditions?.some((c) => c.type === "Complete" && c.status === "True");
    const failed = (job.status?.failed ?? 0) > 0 || job.status?.conditions?.some((c) => c.type === "Failed" && c.status === "True");

    let status: "running" | "success" | "failed" = "running";
    if (succeeded) {
        status = "success";
    } else if (failed && (job.status?.active ?? 0) === 0) {
        status = "failed";
    }

    return {
        name: job.metadata?.name ?? "",
        status,
        startedAt: job.status?.startTime ?? job.metadata?.creationTimestamp ?? new Date(),
    };
}

function watchForRetention(params: { namespace: string; release: string; jobName: string; s3: S3ConnectionConfig; retention: number }) {
    const deadline = Date.now() + WATCH_TIMEOUT_MS;

    void (async () => {
        while (Date.now() < deadline) {
            await Bun.sleep(POLL_INTERVAL_MS);

            const job = await ignore(
                cluster(() => batch.readNamespacedJobStatus({ namespace: params.namespace, name: params.jobName })),
                NotFound,
            ).catch(() => undefined);

            if (!job) return;

            const summary = summarizeJob(job);
            if (summary.status === "running") continue;

            if (summary.status === "success") {
                await pruneS3Objects(params.s3, `${prefixOf(params.namespace, params.release)}/`, params.retention).catch((error) => {
                    console.error(`Failed to prune old backups for ${params.namespace}/${params.release}:`, error);
                });
            }
            return;
        }
    })();
}

export abstract class Backup {
    static async config(params: {
        namespace: string;
        release: string;
        engine: DatabaseEngine;
        enabled: boolean;
        schedule: string;
        s3: S3ConnectionConfig | null;
    }) {
        const { namespace, release, engine, enabled, schedule, s3 } = params;
        if (!isSupported(engine)) {
            throw new BadRequest(`S3 backups are not supported for ${engine}`);
        }

        const secretName = secretNameOf(release);

        if (s3) {
            const secretBody = {
                metadata: { name: secretName, namespace },
                type: "Opaque",
                stringData: {
                    "access-key": s3.accessKeyId,
                    "secret-key": s3.secretAccessKey,
                },
            };

            const existingSecret = await ignore(
                cluster(() => core.readNamespacedSecret({ namespace, name: secretName })),
                NotFound,
            );

            if (existingSecret) {
                await cluster(() => core.replaceNamespacedSecret({ namespace, name: secretName, body: secretBody }));
            } else {
                await cluster(() => core.createNamespacedSecret({ namespace, body: secretBody }));
            }
        } else {
            await ignore(
                cluster(() => core.deleteNamespacedSecret({ namespace, name: secretName })),
                NotFound,
            );
        }

        await cluster(() =>
            custom.patchNamespacedCustomObject({
                ...HELM_CHART,
                namespace,
                name: release,
                body: [
                    {
                        op: "add",
                        path: "/spec/values/backup",
                        value: buildBackupValues({ namespace, release, enabled, schedule, s3 }),
                    },
                ],
            }),
        );
    }

    static async list(params: { namespace: string; release: string; engine: DatabaseEngine; s3: S3ConnectionConfig | null }) {
        const { namespace, release, engine, s3 } = params;
        if (!isSupported(engine) || !s3) return [];

        const prefix = `${prefixOf(namespace, release)}/`;
        const cronJobName = cronJobNameOf(engine, release);

        const [objects, jobs] = await Promise.all([
            listS3Objects(s3, prefix),
            cluster(() => batch.listNamespacedJob({ namespace }))
                .then(({ items }) =>
                    items
                        .filter((job) => job.metadata?.ownerReferences?.some((ref) => ref.kind === "CronJob" && ref.name === cronJobName))
                        .map(summarizeJob),
                )
                .catch(() => [] as BackupJobSummary[]),
        ]);

        const uploadedSnapshots = objects.map((obj) => ({
            id: obj.filename,
            filename: obj.filename,
            status: "success" as const,
            sizeBytes: obj.sizeBytes,
            createdAt: obj.lastModified,
        }));

        const jobSnapshots = jobs
            .filter((job) => job.status !== "success")
            .map((job) => ({
                id: `job:${job.name}`,
                filename: job.name,
                status: job.status,
                sizeBytes: 0,
                createdAt: job.startedAt,
            }));

        return [...jobSnapshots, ...uploadedSnapshots].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }

    static async trigger(params: {
        namespace: string;
        release: string;
        engine: DatabaseEngine;
        s3: S3ConnectionConfig | null;
        retention: number;
    }) {
        const { namespace, release, engine, s3, retention } = params;
        if (!isSupported(engine)) {
            throw new BadRequest(`S3 backups are not supported for ${engine}`);
        }
        if (!s3) {
            throw new BadRequest("S3 backup destination is not configured");
        }

        const cronJobName = cronJobNameOf(engine, release);
        const cronJob = await ignore(
            cluster(() => batch.readNamespacedCronJob({ namespace, name: cronJobName })),
            NotFound,
        );

        const jobTemplateSpec = cronJob?.spec?.jobTemplate.spec;
        const cronJobUid = cronJob?.metadata?.uid;
        if (!jobTemplateSpec || !cronJobUid) {
            throw new BadRequest("Backup schedule is still provisioning. Please retry in a few seconds.");
        }

        const created = await cluster(() =>
            batch.createNamespacedJob({
                namespace,
                body: {
                    apiVersion: "batch/v1",
                    kind: "Job",
                    metadata: {
                        generateName: `${truncate(cronJobName, 52)}-`,
                        namespace,
                        labels: cronJob.spec?.jobTemplate.metadata?.labels,
                        annotations: cronJob.spec?.jobTemplate.metadata?.annotations,
                        ownerReferences: [
                            {
                                apiVersion: "batch/v1",
                                kind: "CronJob",
                                name: cronJobName,
                                uid: cronJobUid,
                                controller: true,
                                blockOwnerDeletion: true,
                            },
                        ],
                    },
                    spec: jobTemplateSpec,
                },
            }),
        );

        const summary = summarizeJob(created);

        watchForRetention({ namespace, release, jobName: summary.name, s3, retention });

        return {
            id: `job:${summary.name}`,
            filename: summary.name,
            status: summary.status,
            sizeBytes: 0,
            createdAt: summary.startedAt,
        };
    }

    static async remove(params: {
        namespace: string;
        release: string;
        engine: DatabaseEngine;
        s3: S3ConnectionConfig | null;
        backupId: string;
    }) {
        const { namespace, release, engine, s3, backupId } = params;
        if (!isSupported(engine)) {
            throw new BadRequest(`S3 backups are not supported for ${engine}`);
        }
        if (!s3) {
            throw new BadRequest("S3 backup destination is not configured");
        }

        await deleteS3Object(s3, `${prefixOf(namespace, release)}/${backupId}`);
    }

    static async prune(namespace: string, release: string, s3: S3ConnectionConfig, retention: number) {
        return pruneS3Objects(s3, `${prefixOf(namespace, release)}/`, retention);
    }

    static async pruneAll() {
        const rows = await db
            .select({
                namespace: project.namespace,
                release: service.releaseName,
                database,
                s3Backup,
            })
            .from(database)
            .innerJoin(service, eq(database.serviceId, service.id))
            .innerJoin(project, eq(service.projectId, project.id))
            .innerJoin(s3Backup, eq(database.s3BackupId, s3Backup.id))
            .where(and(eq(database.backupEnabled, true), isNotNull(database.s3BackupId)));

        for (const row of rows) {
            if (!isSupported(row.database.engine)) continue;

            try {
                await Backup.prune(row.namespace, row.release, toS3Config(row.s3Backup), row.database.backupRetention);
            } catch (error) {
                console.error(`Failed to prune old backups for ${row.namespace}/${row.release}:`, error);
            }
        }
    }

    static startRetentionLoop() {
        setInterval(() => {
            void Backup.pruneAll().catch((error) => {
                console.error("Failed to sweep database backup retention:", error);
            });
        }, RETENTION_SWEEP_INTERVAL_MS);
    }

    static async cleanup(namespace: string, release: string) {
        await ignore(
            cluster(() => core.deleteNamespacedSecret({ namespace, name: secretNameOf(release) })),
            NotFound,
        );
    }
}
