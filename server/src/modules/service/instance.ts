import type { V1Container, V1Pod, V1PodCondition, V1Service } from "@kubernetes/client-node";
import { NotFound } from "../../lib/errors";
import { cluster, core, streamPodLogs } from "../../lib/kubernetes";

const instanceSelectorOf = (release: string) => `app.kubernetes.io/instance=${release}`;

const isRestartableInitContainer = (container?: V1Container) => container?.restartPolicy === "Always";

function isPodInitializedConditionTrue(conditions?: V1PodCondition[]): boolean {
    const condition = conditions?.find((c) => c.type === "Initialized");
    return condition?.status === "True";
}

function hasPodReadyCondition(conditions?: V1PodCondition[]): boolean {
    return conditions?.some((c) => c.type === "Ready" && c.status === "True") ?? false;
}

function validDate(date?: Date): Date | null {
    if (!date) return null;
    const time = date.getTime();
    return Number.isNaN(time) || time <= 0 ? null : date;
}

function latestDate(current: Date | null, candidate?: Date): Date | null {
    const valid = validDate(candidate);
    if (!valid) return current;
    return !current || valid.getTime() > current.getTime() ? valid : current;
}

function summarizePod(pod: V1Pod) {
    let restarts = 0;
    let restartableInitContainerRestarts = 0;
    let totalContainers = pod.spec?.containers.length ?? 0;
    let readyContainers = 0;
    let lastRestartDate: Date | null = null;
    let lastRestartableInitContainerRestartDate: Date | null = null;

    const podPhase = pod.status?.phase ?? "";
    let reason = podPhase;
    if (pod.status?.reason) {
        reason = pod.status.reason;
    }

    for (const condition of pod.status?.conditions ?? []) {
        if (condition.type === "PodScheduled" && condition.reason === "SchedulingGated") {
            reason = "SchedulingGated";
        }
    }

    const initContainers = new Map<string, V1Container>();
    for (const ic of pod.spec?.initContainers ?? []) {
        initContainers.set(ic.name, ic);
        if (isRestartableInitContainer(ic)) {
            totalContainers++;
        }
    }

    let initializing = false;
    const initStatuses = pod.status?.initContainerStatuses ?? [];
    const totalInitContainers = pod.spec?.initContainers?.length ?? 0;

    for (let i = 0; i < initStatuses.length; i++) {
        const container = initStatuses[i];
        const isSidecar = isRestartableInitContainer(initContainers.get(container.name));
        const terminatedAt = container.lastState?.terminated?.finishedAt;

        restarts += container.restartCount;
        lastRestartDate = latestDate(lastRestartDate, terminatedAt);

        if (isSidecar) {
            restartableInitContainerRestarts += container.restartCount;
            lastRestartableInitContainerRestartDate = latestDate(lastRestartableInitContainerRestartDate, terminatedAt);
        }

        const terminated = container.state?.terminated;
        const waiting = container.state?.waiting;

        if (terminated && terminated.exitCode === 0) {
            continue;
        }
        if (isSidecar && container.started) {
            if (container.ready) {
                readyContainers++;
            }
            continue;
        }
        if (terminated) {
            if (!terminated.reason) {
                reason = terminated.signal ? `Init:Signal:${terminated.signal}` : `Init:ExitCode:${terminated.exitCode}`;
            } else {
                reason = `Init:${terminated.reason}`;
            }
            initializing = true;
        } else if (waiting?.reason && waiting.reason !== "PodInitializing") {
            reason = `Init:${waiting.reason}`;
            initializing = true;
        } else {
            reason = `Init:${i}/${totalInitContainers}`;
            initializing = true;
        }
        break;
    }

    if (!initializing || isPodInitializedConditionTrue(pod.status?.conditions)) {
        restarts = restartableInitContainerRestarts;
        lastRestartDate = lastRestartableInitContainerRestartDate;
        let hasRunning = false;
        let errorReason = "";
        const containerStatuses = pod.status?.containerStatuses ?? [];

        for (let i = containerStatuses.length - 1; i >= 0; i--) {
            const container = containerStatuses[i];

            restarts += container.restartCount;
            lastRestartDate = latestDate(lastRestartDate, container.lastState?.terminated?.finishedAt);

            const waiting = container.state?.waiting;
            const terminated = container.state?.terminated;

            if (waiting?.reason) {
                reason = waiting.reason;
            } else if (terminated) {
                if (terminated.reason) {
                    reason = terminated.reason;
                } else if (terminated.signal) {
                    reason = `Signal:${terminated.signal}`;
                } else {
                    reason = `ExitCode:${terminated.exitCode}`;
                }
                if (terminated.exitCode !== 0) {
                    errorReason = reason;
                }
            } else if (container.ready && container.state?.running) {
                hasRunning = true;
                readyContainers++;
            }
        }

        if (reason === "Completed") {
            if (hasRunning && hasPodReadyCondition(pod.status?.conditions)) {
                reason = "Running";
            } else if (errorReason) {
                reason = errorReason;
            } else if (hasRunning) {
                reason = "NotReady";
            }
        }
    }

    if (pod.metadata?.deletionTimestamp && pod.status?.reason === "NodeLost") {
        reason = "Unknown";
    } else if (pod.metadata?.deletionTimestamp && podPhase !== "Succeeded" && podPhase !== "Failed") {
        reason = "Terminating";
    }

    return {
        ready: {
            ready: readyContainers,
            total: totalContainers,
        },
        status: reason || "Unknown",
        restarts,
        lastRestartAt: restarts > 0 ? lastRestartDate : null,
    };
}

function resolveServiceExternalIp(service: V1Service, type: string): string | null {
    const externalIps = (service.spec?.externalIPs ?? []).filter(Boolean);

    switch (type) {
        case "ClusterIP":
        case "NodePort":
            return externalIps.length ? externalIps.join(",") : null;
        case "LoadBalancer": {
            const lbIps: string[] = [];
            for (const ingress of service.status?.loadBalancer?.ingress ?? []) {
                const value = ingress.ip || ingress.hostname;
                if (value && !lbIps.includes(value)) {
                    lbIps.push(value);
                }
            }
            const combined = [...lbIps, ...externalIps.filter((ip) => !lbIps.includes(ip))];
            return combined.length ? combined.join(",") : "<pending>";
        }
        case "ExternalName":
            return service.spec?.externalName || null;
        default:
            return null;
    }
}

function summarizeService(service: V1Service) {
    const type = service.spec?.type || "ClusterIP";

    return {
        name: service.metadata?.name ?? "",
        type,
        clusterIp: service.spec?.clusterIPs?.[0] || service.spec?.clusterIP || null,
        externalIp: resolveServiceExternalIp(service, type),
        ports: (service.spec?.ports ?? []).map((p) => ({
            name: p.name || null,
            port: p.port,
            targetPort: p.targetPort || null,
            nodePort: p.nodePort || null,
            protocol: p.protocol || "TCP",
        })),
        createdAt: validDate(service.metadata?.creationTimestamp),
    };
}

export abstract class Instance {
    static async list(namespace: string, release: string) {
        const { items } = await cluster(() =>
            core.listNamespacedPod({
                namespace,
                labelSelector: `${instanceSelectorOf(release)},!batch.kubernetes.io/job-name`,
            }),
        );

        return items.map((pod) => {
            const summary = summarizePod(pod);
            const specInitContainers = pod.spec?.initContainers ?? [];
            const appContainers = pod.spec?.containers.map((c) => c.name) ?? [];
            const sidecarContainers = specInitContainers.filter(isRestartableInitContainer).map((c) => c.name);
            const initContainers = specInitContainers.filter((c) => !isRestartableInitContainer(c)).map((c) => c.name);

            return {
                name: pod.metadata?.name ?? "",
                ready: summary.ready,
                status: summary.status,
                restarts: summary.restarts,
                lastRestartAt: summary.lastRestartAt,
                createdAt: validDate(pod.metadata?.creationTimestamp),
                ip: pod.status?.podIPs?.[0]?.ip || pod.status?.podIP || null,
                node: pod.spec?.nodeName || null,
                containers: [...appContainers, ...sidecarContainers],
                initContainers,
            };
        });
    }

    static async restart(namespace: string, release: string, podName: string) {
        const pod = await cluster(() =>
            core.readNamespacedPod({
                namespace,
                name: podName,
            }),
        );

        if (
            pod.metadata?.labels?.["app.kubernetes.io/instance"] !== release ||
            Boolean(pod.metadata?.labels?.["batch.kubernetes.io/job-name"])
        ) {
            throw new NotFound(`Pod "${podName}" not found`);
        }

        await cluster(() =>
            core.deleteNamespacedPod({
                namespace,
                name: podName,
            }),
        );
    }

    static async services(namespace: string, release: string) {
        const { items } = await cluster(() =>
            core.listNamespacedService({
                namespace,
                labelSelector: instanceSelectorOf(release),
            }),
        );

        return items.map(summarizeService);
    }

    static async logs(
        namespace: string,
        release: string,
        options: {
            podName: string;
            container: string;
            tailLines?: number;
            sinceSeconds?: number;
            signal: AbortSignal;
        },
    ) {
        const pod = await cluster(() =>
            core.readNamespacedPod({
                namespace,
                name: options.podName,
            }),
        );

        if (pod.metadata?.labels?.["app.kubernetes.io/instance"] !== release) {
            throw new NotFound(`Pod "${options.podName}" not found`);
        }

        const hasContainer =
            pod.spec?.containers.some((c) => c.name === options.container) ||
            pod.spec?.initContainers?.some((c) => c.name === options.container);

        if (!hasContainer) {
            throw new NotFound(`Container "${options.container}" not found`);
        }

        return streamPodLogs({
            namespace,
            name: options.podName,
            container: options.container,
            tailLines: options.tailLines,
            sinceSeconds: options.sinceSeconds,
            signal: options.signal,
        });
    }
}
