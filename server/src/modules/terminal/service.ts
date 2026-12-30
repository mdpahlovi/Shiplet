import { assertCanManage, isOrganizationManager, type Actor } from "../../lib/access";
import { Forbidden, NotFound } from "../../lib/errors";
import { cluster, core, namespace, release } from "../../lib/kubernetes";
import { Server } from "../server/service";
import { Service } from "../service/service";
import type { TerminalModel } from "./model";
import { openExecSession, openSshSession, type TerminalSink } from "./session";

async function resolvePodTarget(actor: Actor, serviceId?: string) {
    if (serviceId) {
        const row = await Service.find(actor, serviceId);
        await assertCanManage(actor, row.userId);
        return { namespace: row.namespace, release: row.releaseName };
    }
    if (!(await isOrganizationManager(actor))) {
        throw new Forbidden("Only organization owners and admins can open shiplet terminal");
    }
    return { namespace, release };
}

export abstract class Terminal {
    static async openPod(actor: Actor, query: TerminalModel["podQuery"], sink: TerminalSink) {
        const target = await resolvePodTarget(actor, query.serviceId);

        const pod = await cluster(() =>
            core.readNamespacedPod({
                namespace: target.namespace,
                name: query.podName,
            }),
        );

        if (pod.metadata?.labels?.["app.kubernetes.io/instance"] !== target.release) {
            throw new NotFound(`Pod "${query.podName}" not found`);
        }

        const hasContainer =
            pod.spec?.containers.some((c) => c.name === query.container) ||
            pod.spec?.initContainers?.some((c) => c.name === query.container);

        if (!hasContainer) {
            throw new NotFound(`Container "${query.container}" not found`);
        }

        return openExecSession(
            {
                namespace: target.namespace,
                podName: query.podName,
                container: query.container,
                shell: query.shell,
                cols: query.cols,
                rows: query.rows,
            },
            sink,
        );
    }

    static async openServer(actor: Actor, query: TerminalModel["serverQuery"], sink: TerminalSink) {
        const row = await Server.find(actor, query.serverId);
        await assertCanManage(actor, row.userId);
        const config = await Server.resolveConnectionConfig(actor, row);

        return openSshSession(
            {
                config,
                shell: query.shell,
                cols: query.cols,
                rows: query.rows,
            },
            sink,
        );
    }
}
