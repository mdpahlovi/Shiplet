import {
    ApiException,
    AppsV1Api,
    BatchV1Api,
    CoreV1Api,
    createConfiguration,
    CustomObjectsApi,
    Exec,
    HttpMethod,
    KubeConfig,
    NetworkingV1Api,
    RequestContext,
    ResponseContext,
    ServerConfiguration,
    wrapHttpLibrary,
    type V1Status,
} from "@kubernetes/client-node";
import { WebSocketHandler } from "@kubernetes/client-node/dist/web-socket-handler.js";
import { readFileSync } from "node:fs";
import type { Readable, Writable } from "node:stream";
import { BadRequest, Conflict, Forbidden, HttpError, NotFound } from "./errors";

const kubeConfig = new KubeConfig();
kubeConfig.loadFromDefault();

function resolvePem(data?: string, file?: string) {
    if (data) return Buffer.from(data, "base64");
    if (file) return readFileSync(file);
    return undefined;
}

// Bun's fetch ignores undici's dispatcher, so pass kubeconfig TLS certs directly.
function buildTls(): BunFetchRequestInitTLS | undefined {
    const activeCluster = kubeConfig.getCurrentCluster();
    if (!activeCluster) return undefined;

    const activeUser = kubeConfig.getCurrentUser();
    return {
        ca: resolvePem(activeCluster.caData, activeCluster.caFile),
        cert: resolvePem(activeUser?.certData, activeUser?.certFile),
        key: resolvePem(activeUser?.keyData, activeUser?.keyFile),
        serverName: activeCluster.tlsServerName,
        rejectUnauthorized: !activeCluster.skipTLSVerify,
    };
}

const tls = buildTls();

function buildConfiguration() {
    const activeCluster = kubeConfig.getCurrentCluster();
    if (!activeCluster) return null;

    const httpApi = wrapHttpLibrary({
        async send(request: RequestContext) {
            const resp = await fetch(request.getUrl(), {
                method: request.getHttpMethod(),
                body: request.getBody() as RequestInit["body"],
                headers: request.getHeaders(),
                signal: request.getSignal(),
                tls,
            });
            const headers: Record<string, string> = {};
            resp.headers.forEach((value, name) => {
                headers[name] = value;
            });
            return new ResponseContext(resp.status, headers, {
                text: () => resp.text(),
                binary: async () => Buffer.from(await resp.arrayBuffer()),
                stream: () => resp.body,
            });
        },
    });

    return createConfiguration({
        baseServer: new ServerConfiguration(activeCluster.server, {}),
        authMethods: { default: kubeConfig },
        httpApi,
    });
}

const config = buildConfiguration();

export const core = config ? new CoreV1Api(config) : kubeConfig.makeApiClient(CoreV1Api);
export const apps = config ? new AppsV1Api(config) : kubeConfig.makeApiClient(AppsV1Api);
export const batch = config ? new BatchV1Api(config) : kubeConfig.makeApiClient(BatchV1Api);
export const custom = config ? new CustomObjectsApi(config) : kubeConfig.makeApiClient(CustomObjectsApi);
export const networking = config ? new NetworkingV1Api(config) : kubeConfig.makeApiClient(NetworkingV1Api);

export const namespace = process.env.NAMESPACE!;
export const release = process.env.RELEASE_NAME!;

function parseMessage(body: unknown): string | undefined {
    try {
        const parsed = typeof body === "string" ? JSON.parse(body) : body;
        return parsed?.message;
    } catch {
        return undefined;
    }
}

/** Runs a Kubernetes API call and maps its failures to HTTP errors. */
export async function cluster<T>(call: () => Promise<T>): Promise<T> {
    try {
        return await call();
    } catch (error) {
        if (error instanceof HttpError) throw error;

        if (error instanceof ApiException) {
            const message = parseMessage(error.body) ?? error.message;

            if (error.code === 404) throw new NotFound(message);
            if (error.code === 409) throw new Conflict(message);
            if (error.code === 403) throw new Forbidden(`Cluster denied the request: ${message}`);
            if (error.code === 400 || error.code === 422) throw new BadRequest(message);
        }

        throw new HttpError(502, "CLUSTER_UNAVAILABLE", "Unable to reach the Kubernetes cluster");
    }
}

export async function ignore<T>(call: Promise<T>, error: new (...args: never[]) => Error): Promise<T | undefined> {
    try {
        return await call;
    } catch (e) {
        if (e instanceof error) return undefined;
        throw e;
    }
}

export type PodLogStreamOptions = {
    namespace: string;
    name: string;
    container?: string;
    tailLines?: number;
    sinceSeconds?: number;
    signal: AbortSignal;
};

export async function streamPodLogs(options: PodLogStreamOptions): Promise<ReadableStream<Uint8Array> | null> {
    const activeCluster = kubeConfig.getCurrentCluster();
    if (!activeCluster) {
        throw new HttpError(502, "CLUSTER_UNAVAILABLE", "Unable to reach the Kubernetes cluster");
    }

    const baseUrl = `${activeCluster.server.replace(/\/+$/, "")}/api/v1/namespaces/${encodeURIComponent(
        options.namespace,
    )}/pods/${encodeURIComponent(options.name)}/log`;

    const ctx = new RequestContext(baseUrl, HttpMethod.GET);
    ctx.setQueryParam("follow", "true");
    ctx.setQueryParam("timestamps", "true");
    if (options.container) ctx.setQueryParam("container", options.container);
    if (options.tailLines !== undefined) ctx.setQueryParam("tailLines", String(options.tailLines));
    if (options.sinceSeconds !== undefined) ctx.setQueryParam("sinceSeconds", String(options.sinceSeconds));

    await kubeConfig.applySecurityAuthentication(ctx);

    let resp: Response;
    try {
        resp = await fetch(ctx.getUrl(), {
            method: ctx.getHttpMethod(),
            headers: ctx.getHeaders(),
            signal: options.signal,
            tls,
        });
    } catch {
        if (options.signal.aborted) return null;
        throw new HttpError(502, "CLUSTER_UNAVAILABLE", "Unable to reach the Kubernetes cluster");
    }

    if (resp.status === 400 || resp.status === 404) {
        return null;
    }
    if (!resp.ok) {
        const text = await resp.text().catch(() => "");
        const message = parseMessage(text) || `Kubernetes returned HTTP ${resp.status}`;
        if (resp.status === 403) throw new Forbidden(`Cluster denied the request: ${message}`);
        throw new HttpError(502, "CLUSTER_UNAVAILABLE", message);
    }

    return resp.body;
}

export type ExecInPodOptions = {
    namespace: string;
    name: string;
    container: string;
    command: string[];
    stdin: Readable;
    stdout: Writable;
    tty: boolean;
    onStatus: (status: V1Status) => void;
};

export function execInPod(options: ExecInPodOptions) {
    const handler = new WebSocketHandler(kubeConfig, undefined, {
        stdin: options.stdin,
        stdout: options.stdout,
        stderr: options.stdout,
    });

    return new Exec(kubeConfig, handler).exec(
        options.namespace,
        options.name,
        options.container,
        options.command,
        options.stdout,
        null,
        options.stdin,
        options.tty,
        options.onStatus,
    );
}
