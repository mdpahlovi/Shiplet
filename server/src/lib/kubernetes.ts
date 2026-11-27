import {
    ApiException,
    AppsV1Api,
    BatchV1Api,
    CoreV1Api,
    createConfiguration,
    CustomObjectsApi,
    type HttpLibrary,
    KubeConfig,
    type RequestContext,
    ResponseContext,
    ServerConfiguration,
} from "@kubernetes/client-node";
import { readFileSync } from "node:fs";
import { BadRequest, Conflict, Forbidden, HttpError, NotFound } from "./errors";

const kubeConfig = new KubeConfig();
kubeConfig.loadFromDefault();

function resolvePem(data?: string, file?: string) {
    if (data) return Buffer.from(data, "base64");
    if (file) return readFileSync(file);
    return undefined;
}

// Bun's fetch ignores undici's dispatcher, so pass kubeconfig TLS certs directly.
function buildConfiguration() {
    const activeCluster = kubeConfig.getCurrentCluster();
    if (!activeCluster) return null;

    const activeUser = kubeConfig.getCurrentUser();
    const tls = {
        ca: resolvePem(activeCluster.caData, activeCluster.caFile),
        cert: resolvePem(activeUser?.certData, activeUser?.certFile),
        key: resolvePem(activeUser?.keyData, activeUser?.keyFile),
        rejectUnauthorized: !activeCluster.skipTLSVerify,
    };

    const httpApi: HttpLibrary = {
        send(request: RequestContext) {
            const promise = fetch(request.getUrl(), {
                method: request.getHttpMethod().toString(),
                body: request.getBody() as RequestInit["body"],
                headers: request.getHeaders(),
                signal: request.getSignal(),
                tls,
            }).then((resp) => {
                const headers: Record<string, string> = {};
                resp.headers.forEach((value, name) => {
                    headers[name] = value;
                });
                return new ResponseContext(resp.status, headers, {
                    text: () => resp.text(),
                    binary: async () => Buffer.from(await resp.arrayBuffer()),
                    stream: () => resp.body as never,
                });
            });
            return { toPromise: () => promise } as ReturnType<HttpLibrary["send"]>;
        },
    };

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
