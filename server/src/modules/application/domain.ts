import type { V1Deployment, V1Ingress, V1OwnerReference, V1Service } from "@kubernetes/client-node";
import { randomBytes } from "node:crypto";
import { Conflict, NotFound } from "../../lib/errors";
import { cluster, core, custom, ignore, networking } from "../../lib/kubernetes";
import { CERT_ISSUER_ANNOTATION, INGRESS_CLASS_NAME, resolveClusterIssuer } from "../shiplet/domain";
import type { ApplicationModel } from "./model";
import { Workload } from "./workload";

type DomainBody = ApplicationModel["createDomainBody"];
type DomainItem = ApplicationModel["domainResponse"]["data"];

const instanceSelectorOf = (release: string) => `app.kubernetes.io/instance=${release}`;
const ingressNameOf = (release: string) => `${release.slice(0, 50).replace(/-+$/, "")}-${randomBytes(4).toString("hex")}`;
const stripMiddlewareNameOf = (ingress: string) => `${ingress}-strip`;
const stripMiddlewareRefOf = (namespace: string, ingress: string) => `${namespace}-${stripMiddlewareNameOf(ingress)}@kubernetescrd`;
const tlsSecretNameOf = (ingress: string) => `${ingress}-tls`;

const TRAEFIK_MIDDLEWARES_ANNOTATION = "traefik.ingress.kubernetes.io/router.middlewares";
const TRAEFIK_MIDDLEWARE = { group: "traefik.io", version: "v1alpha1", plural: "middlewares" } as const;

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

function ingressToDomain(ingress: V1Ingress): DomainItem | null {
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

export abstract class Domain {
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

        if (portSet.size === 0) {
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
                ports: Array.from(portSet, (port) => ({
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
        clusterIssuer?: string,
        ownerReferences?: V1OwnerReference[],
        resourceVersion?: string,
    ): V1Ingress {
        const labels = { "app.kubernetes.io/instance": release };
        const annotations: Record<string, string> = {};
        if (body.https && clusterIssuer) {
            annotations[CERT_ISSUER_ANNOTATION] = clusterIssuer;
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

    static async list(namespace: string, release: string): Promise<DomainItem[]> {
        const ingresses = await cluster(() =>
            networking.listNamespacedIngress({
                namespace,
                labelSelector: instanceSelectorOf(release),
            }),
        );

        return ingresses.items
            .map(ingressToDomain)
            .filter((item): item is DomainItem => item !== null)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }

    static async create(namespace: string, release: string, body: DomainBody, ownerEmail: string): Promise<DomainItem> {
        const existing = await Domain.list(namespace, release);
        if (existing.some((d) => d.host === body.host && d.path === body.path)) {
            throw new Conflict(`Domain "${body.host}${body.path}" is already configured`);
        }

        const ingressName = ingressNameOf(release);
        const stripPath = body.path !== "/" && body.stripPath;
        const clusterIssuer = body.https ? await resolveClusterIssuer(ownerEmail) : undefined;
        const ownerReferences = deploymentOwnerRef(await Workload.find(namespace, release));

        const ingressBody = Domain.buildIngressBody(
            namespace,
            release,
            ingressName,
            { ...body, stripPath },
            clusterIssuer,
            ownerReferences,
        );
        const created = await cluster(() => networking.createNamespacedIngress({ namespace, body: ingressBody }));
        await Domain.syncStripMiddleware(namespace, created, body.path, stripPath);
        await Domain.syncService(namespace, release, ownerReferences);

        return (
            ingressToDomain(created) ?? {
                id: ingressName,
                ...body,
                stripPath,
                createdAt: new Date(),
            }
        );
    }

    static async update(namespace: string, release: string, domainId: string, body: DomainBody, ownerEmail: string): Promise<DomainItem> {
        const current = await cluster(() => networking.readNamespacedIngress({ namespace, name: domainId }));
        if (current.metadata?.labels?.["app.kubernetes.io/instance"] !== release) {
            throw new NotFound("Domain not found");
        }

        const existing = await Domain.list(namespace, release);
        if (existing.some((d) => d.id !== domainId && d.host === body.host && d.path === body.path)) {
            throw new Conflict(`Domain "${body.host}${body.path}" is already configured`);
        }

        const stripPath = body.path !== "/" && body.stripPath;
        const clusterIssuer = body.https ? await resolveClusterIssuer(ownerEmail) : undefined;
        const ownerReferences = deploymentOwnerRef(await Workload.find(namespace, release));

        const ingressBody = Domain.buildIngressBody(
            namespace,
            release,
            domainId,
            { ...body, stripPath },
            clusterIssuer,
            ownerReferences,
            current.metadata?.resourceVersion,
        );
        const updated = await cluster(() => networking.replaceNamespacedIngress({ namespace, name: domainId, body: ingressBody }));
        await Domain.syncStripMiddleware(namespace, updated, body.path, stripPath);
        await Domain.syncService(namespace, release, ownerReferences);

        return (
            ingressToDomain(updated) ?? {
                id: domainId,
                ...body,
                stripPath,
                createdAt: current.metadata?.creationTimestamp ? new Date(current.metadata.creationTimestamp) : new Date(),
            }
        );
    }

    static async remove(namespace: string, release: string, domainId: string) {
        const current = await cluster(() => networking.readNamespacedIngress({ namespace, name: domainId }));
        if (current.metadata?.labels?.["app.kubernetes.io/instance"] !== release) {
            throw new NotFound("Domain not found");
        }

        await ignore(
            cluster(() => networking.deleteNamespacedIngress({ namespace, name: domainId })),
            NotFound,
        );

        const ownerReferences = deploymentOwnerRef(await Workload.find(namespace, release));
        await Domain.syncService(namespace, release, ownerReferences);
    }

    static async cleanup(namespace: string, release: string) {
        await ignore(
            cluster(() =>
                networking.deleteCollectionNamespacedIngress({
                    namespace,
                    labelSelector: instanceSelectorOf(release),
                    propagationPolicy: "Background",
                }),
            ),
            NotFound,
        );
        await ignore(
            cluster(() => core.deleteNamespacedService({ namespace, name: release })),
            NotFound,
        );
    }
}
