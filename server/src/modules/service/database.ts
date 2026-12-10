import { randomBytes } from "node:crypto";
import { Conflict, NotFound } from "../../lib/errors";
import { cluster, core, custom } from "../../lib/kubernetes";
import { ServiceModel } from "./model";

type DatabaseBody = ServiceModel["databaseBody"];
type DatabaseEngine = DatabaseBody["engine"];
type BodyOf<E extends DatabaseEngine> = Extract<DatabaseBody, { engine: E }>;

const FLUX_HELM = { group: "helm.toolkit.fluxcd.io", version: "v2", plural: "helmreleases" } as const;
const FLUX_SOURCE = { group: "source.toolkit.fluxcd.io", version: "v1", plural: "helmrepositories" } as const;
const REPOSITORY_NAME = "helmforge";

type EngineSpec<E extends DatabaseEngine> = {
    chart: string;
    version: string;
    secret: (body: BodyOf<E>) => Record<string, string>;
    values: (body: BodyOf<E>, secretName: string) => Record<string, unknown>;
};

const randomKey = () => randomBytes(24).toString("base64");

export const ENGINES: { [E in DatabaseEngine]: EngineSpec<E> } = {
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
            "replica-set-key": randomKey(),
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
                users: [{ username: body.username, password: body.password, database: body.database }],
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

async function ignore<T>(call: Promise<T>, error: new (...args: never[]) => Error) {
    try {
        return await call;
    } catch (e) {
        if (e instanceof error) return undefined;
        throw e;
    }
}

const PORTS: { [E in DatabaseEngine]: number } = { postgresql: 5432, mysql: 3306, mongodb: 27017, redis: 6379 };

const truncate = (value: string, max = 63) => value.slice(0, max).replace(/-+$/, "");

/** Mirrors HelmForge's `<chart>.fullname` helper (no fullnameOverride). */
function fullnameOf(engine: DatabaseEngine, release: string) {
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

export abstract class Database {
    static async endpoints(namespace: string, release: string, engine: DatabaseEngine) {
        const helmRelease = await cluster(() => custom.getNamespacedCustomObject({ ...FLUX_HELM, namespace, name: release }));

        const architecture = helmRelease.spec?.values?.architecture ?? "standalone";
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
            await ignore(
                cluster(() =>
                    custom.createNamespacedCustomObject({
                        ...FLUX_SOURCE,
                        namespace,
                        body: {
                            apiVersion: "source.toolkit.fluxcd.io/v1",
                            kind: "HelmRepository",
                            metadata: { name: REPOSITORY_NAME, namespace },
                            spec: { type: "oci", interval: "1h", url: "oci://ghcr.io/helmforgedev/helm" },
                        },
                    }),
                ),
                Conflict,
            );

            await cluster(() =>
                core.createNamespacedSecret({
                    namespace,
                    body: { metadata: { name: secretName, namespace }, type: "Opaque", stringData: spec.secret(body) },
                }),
            );
            undo.push(() => cluster(() => core.deleteNamespacedSecret({ namespace, name: secretName })));

            await cluster(() =>
                custom.createNamespacedCustomObject({
                    ...FLUX_HELM,
                    namespace,
                    body: {
                        apiVersion: "helm.toolkit.fluxcd.io/v2",
                        kind: "HelmRelease",
                        metadata: { name: release, namespace },
                        spec: {
                            interval: "30m",
                            timeout: "10m",
                            chart: {
                                spec: {
                                    chart: spec.chart,
                                    version: spec.version,
                                    sourceRef: { kind: "HelmRepository", name: REPOSITORY_NAME, namespace },
                                    interval: "12h",
                                },
                            },
                            install: { remediation: { retries: 3 } },
                            upgrade: { cleanupOnFail: true, remediation: { retries: 3 } },
                            values: spec.values(body, secretName),
                        },
                    },
                }),
            );
            undo.push(() => cluster(() => custom.deleteNamespacedCustomObject({ ...FLUX_HELM, namespace, name: release })));
        } catch (error) {
            for (const step of undo.reverse()) await step().catch(() => {});
            throw error;
        }
    }

    static async remove(namespace: string, release: string) {
        await ignore(
            cluster(() => custom.deleteNamespacedCustomObject({ ...FLUX_HELM, namespace, name: release })),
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
