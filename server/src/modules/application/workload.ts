import type { V1ConfigMap, V1Deployment, V1Ingress, V1OwnerReference, V1Secret, V1Service } from "@kubernetes/client-node";
import { PatchStrategy, setHeaderOptions } from "@kubernetes/client-node";
import { createHash, randomBytes } from "node:crypto";
import { Conflict, NotFound } from "../../lib/errors";
import { apps, batch, cluster, core, custom, ignore, networking } from "../../lib/kubernetes";
import type { CloneAuth } from "../git-provider/client";
import { buildDockerConfigJson } from "../registry/docker";
import type { ApplicationModel } from "./model";

type DomainBody = ApplicationModel["createDomainBody"];
type Domain = ApplicationModel["domainResponse"]["data"];

const gitcredSecretNameOf = (release: string) => `${release}-gitcred`;
const regcredSecretNameOf = (release: string) => `${release}-regcred`;
const envConfigMapNameOf = (release: string) => `${release}-env`;
const instanceSelectorOf = (release: string) => `app.kubernetes.io/instance=${release}`;
const releaseSelectorOf = (release: string) => `shiplet.dev/release=${release}`;
const ingressNameOf = (release: string) => `${release.slice(0, 50).replace(/-+$/, "")}-${randomBytes(4).toString("hex")}`;
const stripMiddlewareNameOf = (ingress: string) => `${ingress}-strip`;
const stripMiddlewareRefOf = (namespace: string, ingress: string) => `${namespace}-${stripMiddlewareNameOf(ingress)}@kubernetescrd`;
const tlsSecretNameOf = (ingress: string) => `${ingress}-tls`;

function deploymentOwnerRef(deployment?: V1Deployment): V1OwnerReference[] | undefined {
    const name = deployment?.metadata?.name;
    const uid = deployment?.metadata?.uid;
    if (!name || !uid) return undefined;
    return [{ apiVersion: "apps/v1", kind: "Deployment", name, uid, controller: true, blockOwnerDeletion: true }];
}

function ingressOwnerRef(ingress: V1Ingress): V1OwnerReference[] | undefined {
    const name = ingress.metadata?.name;
    const uid = ingress.metadata?.uid;
    if (!name || !uid) return undefined;
    return [{ apiVersion: "networking.k8s.io/v1", kind: "Ingress", name, uid, controller: true, blockOwnerDeletion: true }];
}

const ENV_CHECKSUM_ANNOTATION = "shiplet.dev/env-checksum";
const CERT_ISSUER_ANNOTATION = "cert-manager.io/cluster-issuer";
const TRAEFIK_MIDDLEWARES_ANNOTATION = "traefik.ingress.kubernetes.io/router.middlewares";
const CLUSTER_ISSUER_NAME = "letsencrypt-prod";
const INGRESS_CLASS_NAME = "traefik";

const TRAEFIK_MIDDLEWARE = { group: "traefik.io", version: "v1alpha1", plural: "middlewares" } as const;

function computeEnvChecksum(data: Record<string, string>) {
    const sorted = Object.keys(data)
        .sort()
        .map((key) => [key, data[key]]);
    return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

function ingressToDomain(ingress: V1Ingress): Domain | null {
    const id = ingress.metadata?.name;
    const rule = ingress.spec?.rules?.[0];
    const httpPath = rule?.http?.paths?.[0];
    const host = rule?.host;
    const port = httpPath?.backend?.service?.port?.number;

    if (!id || !host || !port) return null;

    const path = httpPath.path || "/";
    const https = Boolean(ingress.spec?.tls?.length);
    const stripPath = Boolean(ingress.metadata?.annotations?.[TRAEFIK_MIDDLEWARES_ANNOTATION]);

    return {
        id,
        host,
        path,
        port,
        https,
        stripPath,
        createdAt: ingress.metadata?.creationTimestamp ? new Date(ingress.metadata.creationTimestamp) : new Date(),
    };
}

export abstract class Workload {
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

        const replicas = existingDeployment?.spec?.replicas ?? 1;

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
                                imagePullPolicy: "Always",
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

    private static async getDeploymentOwnerRef(namespace: string, release: string): Promise<V1OwnerReference[] | undefined> {
        const deployment = await ignore(
            cluster(() => apps.readNamespacedDeployment({ namespace, name: release })),
            NotFound,
        );
        return deploymentOwnerRef(deployment);
    }

    private static async syncStripMiddleware(namespace: string, ingress: V1Ingress, path: string, enabled: boolean) {
        const ingressName = ingress.metadata?.name;
        if (!ingressName) return;

        const name = stripMiddlewareNameOf(ingressName);

        if (!enabled || path === "/") {
            await ignore(
                cluster(() => custom.deleteNamespacedCustomObject({ ...TRAEFIK_MIDDLEWARE, namespace, name })),
                NotFound,
            );
            return;
        }

        const existing = await ignore(
            cluster(() => custom.getNamespacedCustomObject({ ...TRAEFIK_MIDDLEWARE, namespace, name })),
            NotFound,
        );

        const ownerReferences = ingressOwnerRef(ingress);
        const body = {
            apiVersion: "traefik.io/v1alpha1",
            kind: "Middleware",
            metadata: {
                name,
                namespace,
                ...(ownerReferences && { ownerReferences }),
                ...(existing?.metadata?.resourceVersion && {
                    resourceVersion: existing.metadata.resourceVersion,
                }),
            },
            spec: {
                stripPrefix: {
                    prefixes: [path],
                },
            },
        };

        if (existing) {
            await cluster(() => custom.replaceNamespacedCustomObject({ ...TRAEFIK_MIDDLEWARE, namespace, name, body }));
        } else {
            await cluster(() => custom.createNamespacedCustomObject({ ...TRAEFIK_MIDDLEWARE, namespace, body }));
        }
    }

    private static async syncService(namespace: string, release: string, ownerReferences?: V1OwnerReference[]) {
        const ingresses = await cluster(() =>
            networking.listNamespacedIngress({
                namespace,
                labelSelector: instanceSelectorOf(release),
            }),
        );

        const portSet = new Set<number>();
        for (const item of ingresses.items) {
            for (const rule of item.spec?.rules ?? []) {
                for (const p of rule.http?.paths ?? []) {
                    const num = p.backend?.service?.port?.number;
                    if (num) portSet.add(num);
                }
            }
        }

        const ports = [...portSet].sort((a, b) => a - b);

        if (ports.length === 0) {
            await ignore(
                cluster(() => core.deleteNamespacedService({ namespace, name: release })),
                NotFound,
            );
            return;
        }

        const existingService = await ignore(
            cluster(() => core.readNamespacedService({ namespace, name: release })),
            NotFound,
        );

        const labels = { "app.kubernetes.io/instance": release };
        const serviceBody: V1Service = {
            apiVersion: "v1",
            kind: "Service",
            metadata: {
                name: release,
                namespace,
                labels,
                ...(ownerReferences && { ownerReferences }),
                ...(existingService?.metadata?.resourceVersion && {
                    resourceVersion: existingService.metadata.resourceVersion,
                }),
            },
            spec: {
                selector: labels,
                ...(existingService?.spec?.clusterIP && { clusterIP: existingService.spec.clusterIP }),
                ports: ports.map((port) => ({
                    name: `http-${port}`,
                    port,
                    targetPort: port,
                    protocol: "TCP",
                })),
            },
        };

        if (existingService) {
            await cluster(() => core.replaceNamespacedService({ namespace, name: release, body: serviceBody }));
        } else {
            await cluster(() => core.createNamespacedService({ namespace, body: serviceBody }));
        }
    }

    private static buildIngressBody(
        namespace: string,
        release: string,
        ingress: string,
        body: DomainBody,
        ownerReferences?: V1OwnerReference[],
        resourceVersion?: string,
    ): V1Ingress {
        const labels = { "app.kubernetes.io/instance": release };
        const annotations: Record<string, string> = {};
        if (body.https) {
            annotations[CERT_ISSUER_ANNOTATION] = CLUSTER_ISSUER_NAME;
        }
        if (body.stripPath && body.path !== "/") {
            annotations[TRAEFIK_MIDDLEWARES_ANNOTATION] = stripMiddlewareRefOf(namespace, ingress);
        }

        return {
            apiVersion: "networking.k8s.io/v1",
            kind: "Ingress",
            metadata: {
                name: ingress,
                namespace,
                labels,
                ...(ownerReferences && { ownerReferences }),
                ...(Object.keys(annotations).length > 0 && { annotations }),
                ...(resourceVersion && { resourceVersion }),
            },
            spec: {
                ingressClassName: INGRESS_CLASS_NAME,
                ...(body.https && {
                    tls: [
                        {
                            hosts: [body.host],
                            secretName: tlsSecretNameOf(ingress),
                        },
                    ],
                }),
                rules: [
                    {
                        host: body.host,
                        http: {
                            paths: [
                                {
                                    path: body.path,
                                    pathType: "Prefix",
                                    backend: {
                                        service: {
                                            name: release,
                                            port: { number: body.port },
                                        },
                                    },
                                },
                            ],
                        },
                    },
                ],
            },
        };
    }

    static async listDomains(namespace: string, release: string): Promise<Domain[]> {
        const ingresses = await cluster(() =>
            networking.listNamespacedIngress({
                namespace,
                labelSelector: instanceSelectorOf(release),
            }),
        );

        return ingresses.items
            .map(ingressToDomain)
            .filter((item): item is Domain => item !== null)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }

    static async createDomain(namespace: string, release: string, body: DomainBody): Promise<Domain> {
        const existing = await Workload.listDomains(namespace, release);
        if (existing.some((d) => d.host === body.host && d.path === body.path)) {
            throw new Conflict(`Domain "${body.host}${body.path}" is already configured`);
        }

        const ingressName = ingressNameOf(release);
        const stripPath = body.path !== "/" && body.stripPath;
        const ownerReferences = await Workload.getDeploymentOwnerRef(namespace, release);

        const ingressBody = Workload.buildIngressBody(namespace, release, ingressName, { ...body, stripPath }, ownerReferences);
        const created = await cluster(() => networking.createNamespacedIngress({ namespace, body: ingressBody }));
        await Workload.syncStripMiddleware(namespace, created, body.path, stripPath);
        await Workload.syncService(namespace, release, ownerReferences);

        return (
            ingressToDomain(created) ?? {
                id: ingressName,
                ...body,
                stripPath,
                createdAt: new Date(),
            }
        );
    }

    static async updateDomain(namespace: string, release: string, domainId: string, body: DomainBody): Promise<Domain> {
        const current = await cluster(() => networking.readNamespacedIngress({ namespace, name: domainId }));
        if (current.metadata?.labels?.["app.kubernetes.io/instance"] !== release) {
            throw new NotFound("Domain not found");
        }

        const existing = await Workload.listDomains(namespace, release);
        if (existing.some((d) => d.id !== domainId && d.host === body.host && d.path === body.path)) {
            throw new Conflict(`Domain "${body.host}${body.path}" is already configured`);
        }

        const stripPath = body.path !== "/" && body.stripPath;
        const ownerReferences = await Workload.getDeploymentOwnerRef(namespace, release);

        const ingressBody = Workload.buildIngressBody(
            namespace,
            release,
            domainId,
            { ...body, stripPath },
            ownerReferences,
            current.metadata?.resourceVersion,
        );
        const updated = await cluster(() => networking.replaceNamespacedIngress({ namespace, name: domainId, body: ingressBody }));
        await Workload.syncStripMiddleware(namespace, updated, body.path, stripPath);
        await Workload.syncService(namespace, release, ownerReferences);

        return (
            ingressToDomain(updated) ?? {
                id: domainId,
                ...body,
                stripPath,
                createdAt: current.metadata?.creationTimestamp ? new Date(current.metadata.creationTimestamp) : new Date(),
            }
        );
    }

    static async deleteDomain(namespace: string, release: string, domainId: string) {
        const current = await cluster(() => networking.readNamespacedIngress({ namespace, name: domainId }));
        if (current.metadata?.labels?.["app.kubernetes.io/instance"] !== release) {
            throw new NotFound("Domain not found");
        }

        await ignore(
            cluster(() => networking.deleteNamespacedIngress({ namespace, name: domainId })),
            NotFound,
        );

        const ownerReferences = await Workload.getDeploymentOwnerRef(namespace, release);
        await Workload.syncService(namespace, release, ownerReferences);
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
