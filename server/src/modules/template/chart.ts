import { NotFound } from "../../lib/errors";
import { cluster, core, custom, ignore } from "../../lib/kubernetes";
import type { ChartSource } from "./source";

export const HELM_CHART = { group: "helm.cattle.io", version: "v1", plural: "helmcharts" } as const;

const instanceSelectorOf = (release: string) => `app.kubernetes.io/instance=${release}`;

export type HelmChartSpec = {
    chart: string;
    repo?: string;
    version?: string;
    timeout: string;
    backOffLimit: number;
    failurePolicy: string;
    valuesContent: string;
};

export function buildChartSpec(source: ChartSource, values: string): HelmChartSpec {
    const common = {
        timeout: "10m",
        backOffLimit: 3,
        failurePolicy: "retry",
        valuesContent: values,
    };

    if (source.kind === "oci") {
        if (source.digest) {
            return { chart: `oci://${source.host}/${source.repository}@${source.digest}`, ...common };
        }
        return {
            chart: `oci://${source.host}/${source.repository}`,
            ...(source.tag ? { version: source.tag } : {}),
            ...common,
        };
    }

    if (source.kind === "archive") {
        return {
            chart: source.archiveUrl.toString(),
            ...common,
        };
    }

    return {
        repo: source.repoUrl.toString(),
        chart: source.chart,
        ...(source.version ? { version: source.version } : {}),
        ...common,
    };
}

export abstract class Chart {
    static async find(namespace: string, release: string) {
        return await ignore(
            cluster(() => custom.getNamespacedCustomObject({ ...HELM_CHART, namespace, name: release })),
            NotFound,
        );
    }

    static async deploy(params: { namespace: string; release: string; source: ChartSource; values: string }) {
        const { namespace, release, source, values } = params;
        const spec = buildChartSpec(source, values);
        const existing = await Chart.find(namespace, release);

        const body = {
            apiVersion: "helm.cattle.io/v1",
            kind: "HelmChart",
            metadata: {
                name: release,
                namespace,
                ...(existing?.metadata?.resourceVersion && {
                    resourceVersion: existing.metadata.resourceVersion,
                }),
                ...(existing?.metadata?.finalizers && {
                    finalizers: existing.metadata.finalizers,
                }),
            },
            spec,
        };

        if (existing) {
            await cluster(() => custom.replaceNamespacedCustomObject({ ...HELM_CHART, namespace, name: release, body }));
        } else {
            await cluster(() => custom.createNamespacedCustomObject({ ...HELM_CHART, namespace, body }));
        }
    }

    static async remove(namespace: string, release: string) {
        await ignore(
            cluster(() => custom.deleteNamespacedCustomObject({ ...HELM_CHART, namespace, name: release })),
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
