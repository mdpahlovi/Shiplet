import { randomBytes } from "node:crypto";
import { Conflict, NotFound } from "../../lib/errors";
import { cluster, core, custom } from "../../lib/kubernetes";
import { ServiceModel } from "./model";

type DatabaseBody = ServiceModel["createDatabaseBody"];
type DatabaseEngine = DatabaseBody["engine"];
type BodyOf<E extends DatabaseEngine> = Extract<DatabaseBody, { engine: E }>;

const FLUX_HELM = { group: "helm.toolkit.fluxcd.io", version: "v2", plural: "helmreleases" } as const;
const FLUX_SOURCE = { group: "source.toolkit.fluxcd.io", version: "v1", plural: "helmrepositories" } as const;
const REPOSITORY_NAME = "bitnami";

type EngineSpec<E extends DatabaseEngine> = {
    chart: string;
    version: string;
    configTargets?: { username: string; database: string };
    secret: (body: BodyOf<E>) => Record<string, string>;
    values: (body: BodyOf<E>, secretName: string) => Record<string, unknown>;
};

const randomKey = () => randomBytes(24).toString("base64");

export const ENGINES: { [E in DatabaseEngine]: EngineSpec<E> } = {
    postgresql: {
        chart: "postgresql",
        version: "18.12.28",
        configTargets: { username: "auth.username", database: "auth.database" },
        secret: (body) => ({
            password: body.password,
            "postgres-password": body.rootPassword,
            "replication-password": body.password,
        }),
        values: (body, secretName) => ({
            architecture: body.replica > 0 ? "replication" : "standalone",
            readReplicas: { replicaCount: body.replica },
            auth: { enablePostgresUser: true, existingSecret: secretName, usePasswordFiles: true },
        }),
    },
    mysql: {
        chart: "mysql",
        version: "14.0.3",
        configTargets: { username: "auth.username", database: "auth.database" },
        secret: (body) => ({
            "mysql-password": body.password,
            "mysql-root-password": body.rootPassword,
            "mysql-replication-password": body.password,
        }),
        values: (body, secretName) => ({
            image: { repository: "bitnamilegacy/mysql" },
            architecture: body.replica > 0 ? "replication" : "standalone",
            secondary: { replicaCount: body.replica },
            auth: { createDatabase: true, existingSecret: secretName, usePasswordFiles: true },
        }),
    },
    mongodb: {
        chart: "mongodb",
        version: "20.0.23",
        configTargets: { username: "auth.usernames[0]", database: "auth.databases[0]" },
        secret: (body) => ({
            "mongodb-passwords": body.password,
            "mongodb-root-password": body.rootPassword,
            "mongodb-replica-set-key": randomKey(),
        }),
        values: (body, secretName) => ({
            architecture: body.replica > 0 ? "replicaset" : "standalone",
            // replica = extra members besides the primary
            ...(body.replica > 0 && { replicaCount: body.replica + 1 }),
            auth: { enabled: true, existingSecret: secretName },
            usePasswordFiles: true,
        }),
    },
    redis: {
        chart: "redis",
        version: "28.3.16",
        secret: (body) => ({ password: body.password }),
        values: (body, secretName) => ({
            architecture: body.replica > 0 ? "replication" : "standalone",
            replica: { replicaCount: body.replica },
            auth: {
                enabled: true,
                existingSecret: secretName,
                existingSecretPasswordKey: "password",
                usePasswordFiles: true,
            },
        }),
    },
};

const secretNameOf = (release: string) => `${release}-secret`;
const configMapNameOf = (release: string) => `${release}-configmap`;

async function ignore<T>(call: Promise<T>, error: new (...args: never[]) => Error) {
    try {
        return await call;
    } catch (e) {
        if (e instanceof error) return undefined;
        throw e;
    }
}

export abstract class DatabaseDeployer {
    static async deploy<E extends DatabaseEngine>(params: { namespace: string; release: string; body: BodyOf<E> }) {
        const { namespace, release, body } = params;
        const spec = ENGINES[body.engine];
        const secretName = secretNameOf(release);
        const configMapName = configMapNameOf(release);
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
                            spec: { type: "oci", interval: "1h", url: "oci://registry-1.docker.io/bitnamicharts" },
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

            if (spec.configTargets && "database" in body && "username" in body) {
                await cluster(() =>
                    core.createNamespacedConfigMap({
                        namespace,
                        body: {
                            metadata: { name: configMapName, namespace },
                            data: { database: body.database, username: body.username },
                        },
                    }),
                );
                undo.push(() => cluster(() => core.deleteNamespacedConfigMap({ namespace, name: configMapName })));
            }

            const targets = spec.configTargets;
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
                            ...(targets && {
                                valuesFrom: [
                                    {
                                        kind: "ConfigMap",
                                        name: configMapName,
                                        valuesKey: "username",
                                        targetPath: targets.username,
                                        literal: true,
                                    },
                                    {
                                        kind: "ConfigMap",
                                        name: configMapName,
                                        valuesKey: "database",
                                        targetPath: targets.database,
                                        literal: true,
                                    },
                                ],
                            }),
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

    /** PVCs created by the chart are intentionally kept. */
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
            cluster(() => core.deleteNamespacedConfigMap({ namespace, name: configMapNameOf(release) })),
            NotFound,
        );
    }
}
