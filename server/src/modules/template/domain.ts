import type { V1Ingress, V1OwnerReference } from "@kubernetes/client-node";
import { randomBytes } from "node:crypto";
import { BadRequest, Conflict, NotFound } from "../../lib/errors";
import { cluster, core, custom, ignore, networking } from "../../lib/kubernetes";
import { CERT_ISSUER_ANNOTATION, INGRESS_CLASS_NAME, resolveClusterIssuer } from "../shiplet/domain";
import { Chart } from "./chart";
import type { TemplateModel } from "./model";

type DomainBody = TemplateModel["createDomainBody"];
type DomainItem = TemplateModel["domainResponse"]["data"];

const instanceSelectorOf = (release: string) => `app.kubernetes.io/instance=${release}`;
const ingressNameOf = (release: string) => `${release.slice(0, 50).replace(/-+$/, "")}-${randomBytes(4).toString("hex")}`;
const stripMiddlewareNameOf = (ingress: string) => `${ingress}-strip`;
const stripMiddlewareRefOf = (namespace: string, ingress: string) => `${namespace}-${stripMiddlewareNameOf(ingress)}@kubernetescrd`;
const tlsSecretNameOf = (ingress: string) => `${ingress}-tls`;

const TRAEFIK_MIDDLEWARES_ANNOTATION = "traefik.ingress.kubernetes.io/router.middlewares";
const TRAEFIK_MIDDLEWARE = { group: "traefik.io", version: "v1alpha1", plural: "middlewares" } as const;

function chartOwnerRef(chart?: { metadata?: { name?: string; uid?: string } }): V1OwnerReference[] | undefined {
    const name = chart?.metadata?.name;
    const uid = chart?.metadata?.uid;
    if (!name || !uid) return undefined;
    return [{ apiVersion: "helm.cattle.io/v1", kind: "HelmChart", name, uid, controller: true, blockOwnerDeletion: true }];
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
    const service = httpPath?.backend?.service?.name;
    const port = httpPath?.backend?.service?.port?.number;

    if (!id || !host || !service || !port) return null;

    const path = httpPath.path || "/";
    const https = Boolean(ingress.spec?.tls?.length);
    const stripPath = Boolean(ingress.metadata?.annotations?.[TRAEFIK_MIDDLEWARES_ANNOTATION]);

    return {
        id,
        host,
        path,
        service,
        port,
        https,
        stripPath,
        createdAt: ingress.metadata?.creationTimestamp ? new Date(ingress.metadata.creationTimestamp) : new Date(),
    };
}

export abstract class Domain {
    private static async assertTargetService(namespace: string, release: string, serviceName: string, port: number) {
        const target = await ignore(
            cluster(() => core.readNamespacedService({ namespace, name: serviceName })),
            NotFound,
        );

        if (!target || target.metadata?.labels?.["app.kubernetes.io/instance"] !== release) {
            throw new BadRequest(`Service "${serviceName}" was not found in this template`);
        }

        if (target.spec?.type === "ExternalName") {
            throw new BadRequest(`ExternalName service "${serviceName}" cannot be attached to a domain`);
        }

        const hasTcpPort = (target.spec?.ports ?? []).some((p) => p.port === port && (p.protocol || "TCP").toUpperCase() === "TCP");
        if (!hasTcpPort) {
            throw new BadRequest(`Service "${serviceName}" does not expose TCP port ${port}`);
        }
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
                                            name: body.service,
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
        await Domain.assertTargetService(namespace, release, body.service, body.port);

        const existing = await Domain.list(namespace, release);
        if (existing.some((d) => d.host === body.host && d.path === body.path)) {
            throw new Conflict(`Domain "${body.host}${body.path}" is already configured`);
        }

        const ingressName = ingressNameOf(release);
        const stripPath = body.path !== "/" && body.stripPath;
        const [clusterIssuer, chart] = await Promise.all([
            body.https ? resolveClusterIssuer(ownerEmail) : Promise.resolve(undefined),
            Chart.find(namespace, release),
        ]);
        const ownerReferences = chartOwnerRef(chart);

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

        await Domain.assertTargetService(namespace, release, body.service, body.port);

        const existing = await Domain.list(namespace, release);
        if (existing.some((d) => d.id !== domainId && d.host === body.host && d.path === body.path)) {
            throw new Conflict(`Domain "${body.host}${body.path}" is already configured`);
        }

        const stripPath = body.path !== "/" && body.stripPath;
        const [clusterIssuer, chart] = await Promise.all([
            body.https ? resolveClusterIssuer(ownerEmail) : Promise.resolve(undefined),
            Chart.find(namespace, release),
        ]);
        const ownerReferences = chartOwnerRef(chart);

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
    }
}
