import type { V1Job } from "@kubernetes/client-node";
import { randomBytes } from "node:crypto";
import path from "node:path/posix";
import { NotFound } from "../../lib/errors";
import { batch, cluster, core, streamPodLogs } from "../../lib/kubernetes";

const BUILDKIT_ADDR = process.env.BUILDKIT_ADDR || "tcp://buildkitd.shiplet.svc.cluster.local:1234";
const BUILDER_IMAGE = process.env.BUILDER_IMAGE || "ghcr.io/mdpahlovi/shiplet-builder:latest";
const RAILPACK_FRONTEND = process.env.RAILPACK_FRONTEND || "ghcr.io/railwayapp/railpack-frontend:v0.46.1";

async function ignore<T>(call: Promise<T>, error: new (...args: never[]) => Error) {
    try {
        return await call;
    } catch (e) {
        if (e instanceof error) return undefined;
        throw e;
    }
}

function normalizeRelativePath(raw: string): string {
    const cleaned = path.normalize(`/${raw.trim()}`).replace(/^\/+/, "");
    if (cleaned === "." || cleaned === "") return "";
    return cleaned;
}

export type StartBuildJobParams = {
    namespace: string;
    release: string;
    jobName: string;
    cloneUrl: string;
    gitSecretName: string;
    branch: string;
    commit: string;
    buildPath: string;
    buildTool: "dockerfile" | "railpack";
    dockerfilePath: string;
    image: string;
    registrySecretName: string;
};

export type BuildJobStatus = "running" | "succeeded" | "failed" | "missing";

export abstract class Builder {
    static createJobName(release: string): string {
        const prefix = release.slice(0, 40).replace(/-+$/, "");
        const suffix = randomBytes(4).toString("hex");
        return `build-${prefix}-${suffix}`;
    }

    static async startJob(params: StartBuildJobParams) {
        const {
            namespace,
            release,
            jobName,
            cloneUrl,
            gitSecretName,
            branch,
            commit,
            buildPath,
            buildTool,
            dockerfilePath,
            image,
            registrySecretName,
        } = params;

        const labels = { "shiplet.dev/release": release };

        const relBuildPath = normalizeRelativePath(buildPath);
        const contextDir = relBuildPath ? path.join("/workspace", relBuildPath) : "/workspace";

        const relDockerfile = normalizeRelativePath(dockerfilePath || "Dockerfile") || "Dockerfile";
        const fullDockerfilePath = path.join(contextDir, relDockerfile);
        const dockerfileDir = path.dirname(fullDockerfilePath);
        const dockerfileName = path.basename(fullDockerfilePath);

        const cloneSteps = [
            "set -eu",
            'echo "Cloning $CLONE_URL (branch: $BRANCH)..."',
            'git -c credential.helper=\'!f() { if [ "$1" = get ]; then git credential-store --file=/git-config/.git-credentials get; fi; }; f\' clone --depth 50 --branch "$BRANCH" "$CLONE_URL" /workspace',
            "cd /workspace",
            'git checkout --detach "$COMMIT"',
            'echo "Checked out $(git rev-parse --short HEAD)"',
        ];

        const buildSteps =
            buildTool === "dockerfile"
                ? [
                      'echo "Building Dockerfile ($DOCKERFILE_DIR/$DOCKERFILE_NAME) -> $IMAGE"',
                      'buildctl --addr "$BUILDKIT_ADDR" build \\',
                      "  --frontend dockerfile.v0 \\",
                      '  --local context="$CONTEXT_DIR" \\',
                      '  --local dockerfile="$DOCKERFILE_DIR" \\',
                      '  --opt filename="$DOCKERFILE_NAME" \\',
                      '  --output "type=image,name=$IMAGE,push=true,registry.insecure=true"',
                  ]
                : [
                      'echo "Preparing Railpack plan for $CONTEXT_DIR -> $IMAGE"',
                      'railpack prepare "$CONTEXT_DIR" --plan-out /tmp/railpack-plan.json --info-out /tmp/railpack-info.json',
                      'buildctl --addr "$BUILDKIT_ADDR" build \\',
                      "  --frontend gateway.v0 \\",
                      '  --opt source="$RAILPACK_FRONTEND" \\',
                      '  --local context="$CONTEXT_DIR" \\',
                      "  --local dockerfile=/tmp \\",
                      "  --opt filename=railpack-plan.json \\",
                      '  --output "type=image,name=$IMAGE,push=true,registry.insecure=true"',
                  ];

        const env = [
            { name: "CLONE_URL", value: cloneUrl },
            { name: "BRANCH", value: branch },
            { name: "COMMIT", value: commit },
            { name: "BUILDKIT_ADDR", value: BUILDKIT_ADDR },
            { name: "CONTEXT_DIR", value: contextDir },
            { name: "IMAGE", value: image },
            { name: "DOCKER_CONFIG", value: "/docker-config" },
            ...(buildTool === "dockerfile"
                ? [
                      { name: "DOCKERFILE_DIR", value: dockerfileDir },
                      { name: "DOCKERFILE_NAME", value: dockerfileName },
                  ]
                : [{ name: "RAILPACK_FRONTEND", value: RAILPACK_FRONTEND }]),
        ];

        const jobBody: V1Job = {
            apiVersion: "batch/v1",
            kind: "Job",
            metadata: {
                name: jobName,
                namespace,
                labels,
            },
            spec: {
                backoffLimit: 0,
                activeDeadlineSeconds: 1800,
                ttlSecondsAfterFinished: 3600,
                template: {
                    metadata: { labels },
                    spec: {
                        restartPolicy: "Never",
                        containers: [
                            {
                                name: "build",
                                image: BUILDER_IMAGE,
                                command: ["sh", "-c"],
                                args: [[...cloneSteps, ...buildSteps].join("\n")],
                                env,
                                volumeMounts: [
                                    { name: "git-config", mountPath: "/git-config", readOnly: true },
                                    { name: "docker-config", mountPath: "/docker-config", readOnly: true },
                                ],
                            },
                        ],
                        volumes: [
                            {
                                name: "git-config",
                                secret: {
                                    secretName: gitSecretName,
                                },
                            },
                            {
                                name: "docker-config",
                                secret: {
                                    secretName: registrySecretName,
                                    items: [{ key: ".dockerconfigjson", path: "config.json" }],
                                },
                            },
                        ],
                    },
                },
            },
        };

        await cluster(() => batch.createNamespacedJob({ namespace, body: jobBody }));
    }

    static async getJobStatus(namespace: string, jobName: string): Promise<BuildJobStatus> {
        const job = await ignore(
            cluster(() => batch.readNamespacedJob({ namespace, name: jobName })),
            NotFound,
        );

        if (!job) return "missing";
        if ((job.status?.succeeded ?? 0) > 0) return "succeeded";
        if ((job.status?.failed ?? 0) > 0) return "failed";

        for (const cond of job.status?.conditions ?? []) {
            if (cond.type === "Complete" && cond.status === "True") return "succeeded";
            if (cond.type === "Failed" && cond.status === "True") return "failed";
        }

        return "running";
    }

    static async findJobPod(namespace: string, jobName: string) {
        const { items } = await cluster(() =>
            core.listNamespacedPod({
                namespace,
                labelSelector: `job-name=${jobName}`,
            }),
        );
        return items[0] ?? null;
    }

    static async captureLogs(namespace: string, jobName: string): Promise<string> {
        const pod = await Builder.findJobPod(namespace, jobName);
        const podName = pod?.metadata?.name;
        if (!podName) return "";

        const text = await cluster(() =>
            core.readNamespacedPodLog({
                namespace,
                name: podName,
                container: "build",
                timestamps: true,
            }),
        ).catch(() => "");

        return text.trimEnd();
    }

    static async streamLogs(namespace: string, jobName: string, options: { tailLines?: number; signal: AbortSignal }) {
        const pod = await Builder.findJobPod(namespace, jobName);
        const podName = pod?.metadata?.name;
        if (!podName) return null;

        return streamPodLogs({
            namespace,
            name: podName,
            container: "build",
            tailLines: options.tailLines,
            signal: options.signal,
        });
    }

    static async cancelJob(namespace: string, jobName: string) {
        await ignore(
            cluster(() =>
                batch.deleteNamespacedJob({
                    namespace,
                    name: jobName,
                    propagationPolicy: "Background",
                }),
            ),
            NotFound,
        );
    }
}
