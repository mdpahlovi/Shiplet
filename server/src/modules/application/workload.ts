import type { V1ConfigMap, V1Deployment, V1Secret } from "@kubernetes/client-node";
import { PatchStrategy, setHeaderOptions } from "@kubernetes/client-node";
import { createHash } from "node:crypto";
import { NotFound } from "../../lib/errors";
import { apps, batch, cluster, core, ignore } from "../../lib/kubernetes";
import type { CloneAuth } from "../git-provider/client";
import { buildDockerConfigJson } from "../registry/docker";

const gitcredSecretNameOf = (release: string) => `${release}-gitcred`;
const regcredSecretNameOf = (release: string) => `${release}-regcred`;
const envConfigMapNameOf = (release: string) => `${release}-env`;
const releaseSelectorOf = (release: string) => `shiplet.dev/release=${release}`;

const ENV_CHECKSUM_ANNOTATION = "shiplet.dev/env-checksum";

function computeEnvChecksum(data: Record<string, string>) {
    const sorted = Object.keys(data)
        .sort()
        .map((key) => [key, data[key]]);
    return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

export abstract class Workload {
    static async find(namespace: string, release: string) {
        return await ignore(
            cluster(() => apps.readNamespacedDeployment({ namespace, name: release })),
            NotFound,
        );
    }

    static async syncGitSecret(namespace: string, release: string, git: CloneAuth) {
        const name = gitcredSecretNameOf(release);
        const url = new URL(git.cloneUrl);
        const gitCredentials = `${url.protocol}//${encodeURIComponent(git.username)}:${encodeURIComponent(git.token)}@${url.host}\n`;
        const body: V1Secret = {
            metadata: {
                name,
                namespace,
            },
            type: "Opaque",
            stringData: {
                ".git-credentials": gitCredentials,
            },
        };

        const existing = await ignore(
            cluster(() => core.readNamespacedSecret({ namespace, name })),
            NotFound,
        );

        if (existing) {
            await cluster(() => core.replaceNamespacedSecret({ namespace, name, body }));
        } else {
            await cluster(() => core.createNamespacedSecret({ namespace, body }));
        }

        return name;
    }

    static async syncRegistrySecret(namespace: string, release: string, registry: { url: string; username: string; password: string }) {
        const name = regcredSecretNameOf(release);
        const dockerConfig = buildDockerConfigJson(registry);
        const body: V1Secret = {
            metadata: {
                name,
                namespace,
            },
            type: "kubernetes.io/dockerconfigjson",
            stringData: {
                ".dockerconfigjson": dockerConfig,
            },
        };

        const existing = await ignore(
            cluster(() => core.readNamespacedSecret({ namespace, name })),
            NotFound,
        );

        if (existing) {
            await cluster(() => core.replaceNamespacedSecret({ namespace, name, body }));
        } else {
            await cluster(() => core.createNamespacedSecret({ namespace, body }));
        }

        return name;
    }

    static async getEnv(namespace: string, release: string): Promise<Record<string, string>> {
        const name = envConfigMapNameOf(release);
        const existing = await ignore(
            cluster(() => core.readNamespacedConfigMap({ namespace, name })),
            NotFound,
        );

        return existing?.data ?? {};
    }

    static async syncEnv(namespace: string, release: string, env: Record<string, string>) {
        const name = envConfigMapNameOf(release);
        const body: V1ConfigMap = {
            apiVersion: "v1",
            kind: "ConfigMap",
            metadata: {
                name,
                namespace,
            },
            data: env,
        };

        const existingConfigMap = await ignore(
            cluster(() => core.readNamespacedConfigMap({ namespace, name })),
            NotFound,
        );

        if (existingConfigMap) {
            await cluster(() => core.replaceNamespacedConfigMap({ namespace, name, body }));
        } else {
            await cluster(() => core.createNamespacedConfigMap({ namespace, body }));
        }

        await ignore(
            cluster(() =>
                apps.patchNamespacedDeployment(
                    {
                        namespace,
                        name: release,
                        body: {
                            spec: {
                                template: {
                                    metadata: {
                                        annotations: {
                                            [ENV_CHECKSUM_ANNOTATION]: computeEnvChecksum(env),
                                        },
                                    },
                                    spec: {
                                        containers: [
                                            {
                                                name: release,
                                                envFrom: [{ configMapRef: { name, optional: true } }],
                                            },
                                        ],
                                    },
                                },
                            },
                        },
                    },
                    setHeaderOptions("Content-Type", PatchStrategy.StrategicMergePatch),
                ),
            ),
            NotFound,
        );

        return name;
    }

    static async deploy(params: { namespace: string; release: string; image: string }) {
        const { namespace, release, image } = params;
        const labels = { "app.kubernetes.io/instance": release };
        const regcred = regcredSecretNameOf(release);
        const envConfigMap = envConfigMapNameOf(release);

        const existingDeployment = await ignore(
            cluster(() => apps.readNamespacedDeployment({ namespace, name: release })),
            NotFound,
        );

        const deploymentBody: V1Deployment = {
            apiVersion: "apps/v1",
            kind: "Deployment",
            metadata: {
                name: release,
                namespace,
                labels,
            },
            spec: {
                replicas: existingDeployment?.spec?.replicas ?? 1,
                selector: { matchLabels: labels },
                strategy: {
                    type: "RollingUpdate",
                    rollingUpdate: { maxUnavailable: 0, maxSurge: 1 },
                },
                template: {
                    metadata: {
                        labels,
                        ...(existingDeployment?.spec?.template?.metadata?.annotations && {
                            annotations: existingDeployment.spec.template.metadata.annotations,
                        }),
                    },
                    spec: {
                        imagePullSecrets: [{ name: regcred }],
                        containers: [
                            {
                                name: release,
                                image,
                                envFrom: [{ configMapRef: { name: envConfigMap, optional: true } }],
                            },
                        ],
                    },
                },
            },
        };

        if (existingDeployment) {
            await cluster(() => apps.replaceNamespacedDeployment({ namespace, name: release, body: deploymentBody }));
        } else {
            await cluster(() => apps.createNamespacedDeployment({ namespace, body: deploymentBody }));
        }
    }

    static async remove(namespace: string, release: string) {
        await ignore(
            cluster(() => apps.deleteNamespacedDeployment({ namespace, name: release })),
            NotFound,
        );
        await ignore(
            cluster(() => core.deleteNamespacedConfigMap({ namespace, name: envConfigMapNameOf(release) })),
            NotFound,
        );
        await ignore(
            cluster(() => core.deleteNamespacedSecret({ namespace, name: gitcredSecretNameOf(release) })),
            NotFound,
        );
        await ignore(
            cluster(() => core.deleteNamespacedSecret({ namespace, name: regcredSecretNameOf(release) })),
            NotFound,
        );
        await ignore(
            cluster(() =>
                batch.deleteCollectionNamespacedJob({
                    namespace,
                    labelSelector: releaseSelectorOf(release),
                    propagationPolicy: "Background",
                }),
            ),
            NotFound,
        );
    }
}
