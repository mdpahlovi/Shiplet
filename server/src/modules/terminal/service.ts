import { isOrganizationManager, type Actor } from "../../lib/access";
import { Forbidden, NotFound } from "../../lib/errors";
import { cluster, core, namespace as shipletNamespace, release as shipletRelease } from "../../lib/kubernetes";
import { Service } from "../service/service";
import type { TerminalModel } from "./model";
import { openExecSession, type TerminalSink } from "./session";

export abstract class Terminal {
    static async open(actor: Actor, query: TerminalModel["query"], sink: TerminalSink) {
        let namespace: string;
        let release: string;

        if (query.serviceId) {
            const row = await Service.find(actor, query.serviceId);
            namespace = row.namespace;
            release = row.releaseName;
        } else {
            if (!(await isOrganizationManager(actor))) {
                throw new Forbidden("Only organization owners and admins can open shiplet terminal");
            }
            namespace = shipletNamespace;
            release = shipletRelease;
        }

        const pod = await cluster(() =>
            core.readNamespacedPod({
                namespace,
                name: query.podName,
            }),
        );

        if (pod.metadata?.labels?.["app.kubernetes.io/instance"] !== release) {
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
                namespace,
                podName: query.podName,
                container: query.container,
                shell: query.shell,
                cols: query.cols,
                rows: query.rows,
            },
            sink,
        );
    }
}
