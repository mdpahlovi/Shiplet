import type { V1Ingress, V1OwnerReference } from "@kubernetes/client-node";
import { Conflict, NotFound } from "../../lib/errors";
import { apps, cluster, core, custom, ignore, namespace, networking, release } from "../../lib/kubernetes";
import type { ShipletModel } from "./model";

type ShipletDomainBody = ShipletModel["updateDomainBody"];
type ShipletDomainItem = ShipletModel["domain"];

export const CERT_ISSUER_ANNOTATION = "cert-manager.io/cluster-issuer";
export const INGRESS_CLASS_NAME = "traefik";
const CLUSTER_ISSUER_NAME = process.env.CLUSTER_ISSUER_NAME?.trim() || "letsencrypt-prod";
const ACME_SERVER = "https://acme-v02.api.letsencrypt.org/directory";
const CERT_MANAGER = { group: "cert-manager.io", version: "v1", plural: "clusterissuers" } as const;

const labels = {
    "app.kubernetes.io/instance": release,
    "app.kubernetes.io/component": "app",
};
const selector = `app.kubernetes.io/instance=${release},app.kubernetes.io/component=app`;
const tlsSecretNameOf = (ingress: string) => `${ingress}-tls`;

export async function resolveClusterIssuer(email: string, name = CLUSTER_ISSUER_NAME): Promise<string> {
    const existing = await ignore(
        cluster(() => custom.getClusterCustomObject({ ...CERT_MANAGER, name })),
        NotFound,
    );
    if (existing) return name;

    const body = {
        apiVersion: "cert-manager.io/v1",
        kind: "ClusterIssuer",
        metadata: {
            name,
        },
        spec: {
            acme: {
                email,
                server: ACME_SERVER,
                privateKeySecretRef: {
                    name: `${name}-key`,
                },
                solvers: [
                    {
                        http01: {
                            ingress: {
                                ingressClassName: INGRESS_CLASS_NAME,
                            },
                        },
                    },
                ],
            },
        },
    };

    await ignore(
        cluster(() => custom.createClusterCustomObject({ ...CERT_MANAGER, body })),
        Conflict,
    );

    return name;
}

function ingressToDomain(ingress: V1Ingress): ShipletDomainItem | null {
    const host = ingress.spec?.rules?.[0]?.host;
    if (!host) return null;

    return {
        host,
        https: Boolean(ingress.spec?.tls?.length),
        createdAt: ingress.metadata?.creationTimestamp ? new Date(ingress.metadata.creationTimestamp) : new Date(),
    };
}

async function resolveService(): Promise<string> {
    const { items } = await cluster(() =>
        core.listNamespacedService({
            namespace,
            labelSelector: selector,
        }),
    );

    return items[0]?.metadata?.name ?? release;
}

async function resolveDeploymentOwnerRef(): Promise<V1OwnerReference[] | undefined> {
    const { items } = await cluster(() =>
        apps.listNamespacedDeployment({
            namespace,
            labelSelector: selector,
        }),
    );

    const deployment = items[0];
    const name = deployment?.metadata?.name;
    const uid = deployment?.metadata?.uid;
    if (!name || !uid) return undefined;
    return [{ apiVersion: "apps/v1", kind: "Deployment", name, uid, controller: true, blockOwnerDeletion: true }];
}

async function findIngress(): Promise<V1Ingress | undefined> {
    const { items } = await cluster(() =>
        networking.listNamespacedIngress({
            namespace,
            labelSelector: selector,
        }),
    );
    return items[0];
}

export abstract class Domain {
    static async find(): Promise<ShipletDomainItem | null> {
        const ingress = await findIngress();
        return ingress ? ingressToDomain(ingress) : null;
    }

    static async update(body: ShipletDomainBody, ownerEmail: string): Promise<ShipletDomainItem> {
        const clusterIssuer = body.https ? await resolveClusterIssuer(ownerEmail) : undefined;
        const [existing, serviceName, ownerReferences] = await Promise.all([findIngress(), resolveService(), resolveDeploymentOwnerRef()]);

        const ingressName = existing?.metadata?.name ?? serviceName;
        const annotations: Record<string, string> = {};
        if (body.https && clusterIssuer) {
            annotations[CERT_ISSUER_ANNOTATION] = clusterIssuer;
        }

        const ingressBody: V1Ingress = {
            apiVersion: "networking.k8s.io/v1",
            kind: "Ingress",
            metadata: {
                name: ingressName,
                namespace,
                labels,
                ...(ownerReferences && { ownerReferences }),
                ...(Object.keys(annotations).length > 0 && { annotations }),
                ...(existing?.metadata?.resourceVersion && {
                    resourceVersion: existing.metadata.resourceVersion,
                }),
            },
            spec: {
                ingressClassName: INGRESS_CLASS_NAME,
                ...(body.https && {
                    tls: [
                        {
                            hosts: [body.host],
                            secretName: tlsSecretNameOf(ingressName),
                        },
                    ],
                }),
                rules: [
                    {
                        host: body.host,
                        http: {
                            paths: [
                                {
                                    path: "/",
                                    pathType: "Prefix",
                                    backend: {
                                        service: {
                                            name: serviceName,
                                            port: { name: "http" },
                                        },
                                    },
                                },
                            ],
                        },
                    },
                ],
            },
        };

        const saved = existing
            ? await cluster(() => networking.replaceNamespacedIngress({ namespace, name: ingressName, body: ingressBody }))
            : await cluster(() => networking.createNamespacedIngress({ namespace, body: ingressBody }));

        return (
            ingressToDomain(saved) ?? {
                host: body.host,
                https: body.https,
                createdAt: existing?.metadata?.creationTimestamp ? new Date(existing.metadata.creationTimestamp) : new Date(),
            }
        );
    }

    static async remove() {
        const existing = await findIngress();
        const name = existing?.metadata?.name;
        if (!name) {
            throw new NotFound("Shiplet domain is not configured");
        }

        await ignore(
            cluster(() => networking.deleteNamespacedIngress({ namespace, name })),
            NotFound,
        );
    }
}
