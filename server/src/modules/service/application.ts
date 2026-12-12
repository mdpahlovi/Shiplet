import type { V1Deployment, V1Service } from "@kubernetes/client-node";
import { NotFound } from "../../lib/errors";
import { apps, batch, cluster, core } from "../../lib/kubernetes";
import type { CloneAuth } from "../git-provider/client";
import { buildDockerConfigJson } from "../registry/docker";

const gitcredSecretNameOf = (release: string) => `${release}-gitcred`;
const regcredSecretNameOf = (release: string) => `${release}-regcred`;
const releaseSelectorOf = (release: string) => `shiplet.dev/release=${release}`;

async function ignore<T>(call: Promise<T>, error: new (...args: never[]) => Error) {
    try {
        return await call;
    } catch (e) {
        if (e instanceof error) return undefined;
        throw e;
    }
}

export abstract class Application {
    static async syncGitSecret(namespace: string, release: string, git: CloneAuth) {
        const name = gitcredSecretNameOf(release);
        const { protocol, host } = new URL(git.cloneUrl);
        const gitCredentials = `${protocol}//${encodeURIComponent(git.username)}:${encodeURIComponent(git.token)}@${host}\n`;
        const body = {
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
        const body = {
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

    static async deploy(params: { namespace: string; release: string; image: string; port: number; replicas?: number }) {
        const { namespace, release, image, port } = params;
        const labels = { "app.kubernetes.io/instance": release };
        const regcred = regcredSecretNameOf(release);

        const existingDeployment = await ignore(
            cluster(() => apps.readNamespacedDeployment({ namespace, name: release })),
            NotFound,
        );

        const replicas = params.replicas ?? existingDeployment?.spec?.replicas ?? 1;

        const deploymentBody: V1Deployment = {
            apiVersion: "apps/v1",
            kind: "Deployment",
            metadata: {
                name: release,
                namespace,
                labels,
            },
            spec: {
                replicas,
                selector: { matchLabels: labels },
                strategy: {
                    type: "RollingUpdate",
                    rollingUpdate: { maxUnavailable: 0, maxSurge: 1 },
                },
                template: {
                    metadata: {
                        labels,
                    },
                    spec: {
                        imagePullSecrets: [{ name: regcred }],
                        containers: [
                            {
                                name: release,
                                image,
                                imagePullPolicy: "Always",
                                ports: [{ name: "http", containerPort: port }],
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

        const existingService = await ignore(
            cluster(() => core.readNamespacedService({ namespace, name: release })),
            NotFound,
        );

        const serviceBody: V1Service = {
            apiVersion: "v1",
            kind: "Service",
            metadata: {
                name: release,
                namespace,
                labels,
                ...(existingService?.metadata?.resourceVersion && {
                    resourceVersion: existingService.metadata.resourceVersion,
                }),
            },
            spec: {
                type: "ClusterIP",
                selector: labels,
                ...(existingService?.spec?.clusterIP && { clusterIP: existingService.spec.clusterIP }),
                ports: [{ name: "http", port, targetPort: port, protocol: "TCP" }],
            },
        };

        if (existingService) {
            await cluster(() => core.replaceNamespacedService({ namespace, name: release, body: serviceBody }));
        } else {
            await cluster(() => core.createNamespacedService({ namespace, body: serviceBody }));
        }
    }

    static async remove(namespace: string, release: string) {
        await ignore(
            cluster(() => apps.deleteNamespacedDeployment({ namespace, name: release })),
            NotFound,
        );
        await ignore(
            cluster(() => core.deleteNamespacedService({ namespace, name: release })),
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
