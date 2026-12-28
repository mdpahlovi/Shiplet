import { randomBytes } from "node:crypto";
import { NotFound } from "../../lib/errors";
import { cluster, core, custom, ignore } from "../../lib/kubernetes";
import type { DatabaseModel } from "./model";

type DatabaseBody = DatabaseModel["createBody"];
export type DatabaseEngine = DatabaseBody["engine"];
type BodyOf<E extends DatabaseEngine> = Extract<DatabaseBody, { engine: E }>;

export const HELM_CHART = { group: "helm.cattle.io", version: "v1", plural: "helmcharts" } as const;
const REPOSITORY = "oci://ghcr.io/helmforgedev/helm";

type EngineSpec<E extends DatabaseEngine> = {
    chart: string;
    version: string;
    secret: (body: BodyOf<E>) => Record<string, string>;
    values: (body: BodyOf<E>, secretName: string) => Record<string, unknown>;
};

// HelmForge postgresql pre-creates auth.database owned by `postgres`, causing migration permission errors.
// Transfers database ownership to APP_USERNAME after 01-init-users.sh.
const PG_GRANT_OWNER_SQL = [
    "\\getenv app_db APP_DATABASE",
    "\\getenv app_user APP_USERNAME",
    "SELECT format('ALTER DATABASE %I OWNER TO %I', :'app_db', :'app_user')",
    "WHERE :'app_db' <> '' AND :'app_user' <> '' \\gexec",
].join("\n");

const ENGINES: { [E in DatabaseEngine]: EngineSpec<E> } = {
    postgresql: {
        chart: "postgresql",
        version: "3.0.0",
        secret: (body) => ({
            "postgres-password": body.rootPassword,
            "user-password": body.password,
            "replication-password": body.password,
        }),
        values: (body, secretName) => ({
            architecture: body.replica > 0 ? "replication" : "standalone",
            ...(body.replica > 0 && {
                replication: { readReplicas: { replicaCount: body.replica } },
            }),
            auth: {
                username: body.username,
                database: body.database,
                existingSecret: secretName,
            },
            initdb: {
                scripts: {
                    "02-grant-owner.sql": PG_GRANT_OWNER_SQL,
                },
            },
        }),
    },
    mysql: {
        chart: "mysql",
        version: "3.0.0",
        secret: (body) => ({
            "mysql-root-password": body.rootPassword,
            "mysql-user-password": body.password,
            "mysql-replication-password": body.password,
        }),
        values: (body, secretName) => ({
            architecture: body.replica > 0 ? "replication" : "standalone",
            ...(body.replica > 0 && {
                replication: { readReplicas: { replicaCount: body.replica } },
            }),
            auth: {
                username: body.username,
                database: body.database,
                existingSecret: secretName,
            },
        }),
    },
    mongodb: {
        chart: "mongodb",
        version: "1.9.2",
        secret: (body) => ({
            "mongodb-root-username": "root",
            "mongodb-root-password": body.rootPassword,
            "replica-set-key": randomBytes(24).toString("base64"),
        }),
        values: (body, secretName) => ({
            architecture: body.replica > 0 ? "replicaset" : "standalone",
            // replica = extra members besides the primary
            ...(body.replica > 0 && {
                replicaSet: { name: "rs0", members: body.replica + 1 },
                arbiter: { enabled: (body.replica + 1) % 2 === 0 },
            }),
            auth: {
                enabled: true,
                existingSecret: secretName,
                ...(body.replica > 0 && { existingKeySecret: secretName }),
                users: [
                    {
                        username: body.username,
                        password: body.password,
                        database: body.database,
                        roles: [{ role: "dbOwner", db: body.database }],
                    },
                ],
            },
        }),
    },
    redis: {
        chart: "redis",
        version: "4.0.0",
        secret: (body) => ({ "redis-password": body.password }),
        values: (body, secretName) => ({
            architecture: body.replica > 0 ? "replication" : "standalone",
            ...(body.replica > 0 && {
                replication: { replicaCount: body.replica },
            }),
            auth: {
                enabled: true,
                existingSecret: secretName,
            },
        }),
    },
};

const secretNameOf = (release: string) => `${release}-secret`;
const instanceSelectorOf = (release: string) => `app.kubernetes.io/instance=${release}`;

const PORTS: { [E in DatabaseEngine]: number } = { postgresql: 5432, mysql: 3306, mongodb: 27017, redis: 6379 };

export const truncate = (value: string, max = 63) => value.slice(0, max).replace(/-+$/, "");

/** Mirrors HelmForge's `<chart>.fullname` helper (no fullnameOverride). */
export function fullnameOf(engine: DatabaseEngine, release: string) {
    const chart = ENGINES[engine].chart;
    if (engine === "postgresql" || engine === "mysql") {
        return truncate(`${release}-${chart}`);
    }
    return truncate(release.includes(chart) ? release : `${release}-${chart}`);
}

/** Mirrors HelmForge's `postgresql.nameWithSuffix` helper. */
function nameWithSuffix(base: string, suffix: string) {
    return truncate(`${truncate(base, 63 - suffix.length)}${suffix}`);
}

function serviceNamesOf(engine: DatabaseEngine, release: string, replicated: boolean) {
    const full = fullnameOf(engine, release);
    switch (engine) {
        case "postgresql":
            return replicated
                ? { primary: nameWithSuffix(full, "-primary"), read: nameWithSuffix(full, "-replicas") }
                : { primary: full, read: null };
        case "mysql":
            return replicated ? { primary: `${full}-source`, read: `${full}-replicas` } : { primary: full, read: null };
        case "redis":
            return replicated ? { primary: `${full}-primary`, read: `${full}-replicas` } : { primary: `${full}-client`, read: null };
        case "mongodb":
            // Replica set: seed via the headless Service; the driver discovers members and routes reads.
            return { primary: replicated ? `${full}-headless` : full, read: null };
    }
}

export abstract class Chart {
    static async find(namespace: string, release: string) {
        return await ignore(
            cluster(() => custom.getNamespacedCustomObject({ ...HELM_CHART, namespace, name: release })),
            NotFound,
        );
    }

    static async endpoints(namespace: string, release: string, engine: DatabaseEngine) {
        const helmChart = await cluster(() => custom.getNamespacedCustomObject({ ...HELM_CHART, namespace, name: release }));

        const architecture = helmChart.spec?.values?.architecture ?? "standalone";
        const names = serviceNamesOf(engine, release, architecture !== "standalone");
        const fqdn = (name: string) => `${name}.${namespace}.svc.cluster.local`;

        return {
            host: fqdn(names.primary),
            readHost: names.read ? fqdn(names.read) : null,
            port: PORTS[engine],
            replicaSet: engine === "mongodb" && architecture !== "standalone" ? "rs0" : null,
        };
    }

    static async deploy<E extends DatabaseEngine>(params: { namespace: string; release: string; body: BodyOf<E> }) {
        const { namespace, release, body } = params;
        const spec = ENGINES[body.engine];
        const secretName = secretNameOf(release);
        const undo: (() => Promise<unknown>)[] = [];

        try {
            const existingSecret = await ignore(
                cluster(() => core.readNamespacedSecret({ namespace, name: secretName })),
                NotFound,
            );

            if (!existingSecret) {
                await cluster(() =>
                    core.createNamespacedSecret({
                        namespace,
                        body: { metadata: { name: secretName, namespace }, type: "Opaque", stringData: spec.secret(body) },
                    }),
                );
                undo.push(() => cluster(() => core.deleteNamespacedSecret({ namespace, name: secretName })));
            }

            const existingChart = await Chart.find(namespace, release);

            if (!existingChart) {
                await cluster(() =>
                    custom.createNamespacedCustomObject({
                        ...HELM_CHART,
                        namespace,
                        body: {
                            apiVersion: "helm.cattle.io/v1",
                            kind: "HelmChart",
                            metadata: { name: release, namespace },
                            spec: {
                                chart: `${REPOSITORY}/${spec.chart}`,
                                version: spec.version,
                                timeout: "10m",
                                backOffLimit: 3,
                                failurePolicy: "retry",
                                values: spec.values(body, secretName),
                            },
                        },
                    }),
                );
                undo.push(() => cluster(() => custom.deleteNamespacedCustomObject({ ...HELM_CHART, namespace, name: release })));
            }
        } catch (error) {
            for (const step of undo.reverse()) await step().catch(() => {});
            throw error;
        }
    }

    static async remove(namespace: string, release: string) {
        await ignore(
            cluster(() => custom.deleteNamespacedCustomObject({ ...HELM_CHART, namespace, name: release })),
            NotFound,
        );
        await ignore(
            cluster(() => core.deleteNamespacedSecret({ namespace, name: secretNameOf(release) })),
            NotFound,
        );
        await ignore(
            cluster(() =>
                core.deleteCollectionNamespacedPersistentVolumeClaim({
                    namespace,
                    labelSelector: instanceSelectorOf(release),
                }),
            ),
            NotFound,
        );
    }
}
