import type { V1Job } from "@kubernetes/client-node";
import { randomBytes } from "node:crypto";
import path from "node:path/posix";
import { NotFound } from "../../lib/errors";
import { batch, cluster, core, streamPodLogs } from "../../lib/kubernetes";

const BUILDKIT_ADDR = process.env.BUILDKIT_ADDR || "tcp://buildkitd.shiplet.svc.cluster.local:1234";
const GIT_CLONE_IMAGE = process.env.GIT_CLONE_IMAGE || "alpine/git:2.47.2";
const BUILDKIT_CLIENT_IMAGE = process.env.BUILDKIT_CLIENT_IMAGE || "moby/buildkit:rootless";
const RAILPACK_VERSION = process.env.RAILPACK_VERSION || "v0.45.0";
const RAILPACK_FRONTEND = process.env.RAILPACK_FRONTEND || `ghcr.io/railwayapp/railpack-frontend:${RAILPACK_VERSION}`;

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
    gitUsername: string;
    gitToken: string;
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
            gitUsername,
            gitToken,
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

        const gitCloneScript = [
            "set -eu",
            'printf "https://%s:%s@%s\\n" "$GIT_USERNAME" "$GIT_TOKEN" "$(echo "$CLONE_URL" | sed -E \'s#^https?://([^/]+).*#\\1#\')" > /tmp/.git-credentials',
            'git config --global credential.helper "store --file=/tmp/.git-credentials"',
            'echo "Cloning $CLONE_URL (branch: $BRANCH)..."',
            'git clone --depth 50 --branch "$BRANCH" "$CLONE_URL" /workspace',
            "cd /workspace",
            'git checkout --detach "$COMMIT"',
            'echo "Checked out $(git rev-parse --short HEAD)"',
            "rm -f /tmp/.git-credentials",
        ].join("\n");

        const buildContainer =
            buildTool === "dockerfile"
                ? {
                      name: "build",
                      image: BUILDKIT_CLIENT_IMAGE,
                      command: ["sh", "-c"],
                      args: [
                          [
                              "set -eu",
                              'echo "Building Dockerfile ($DOCKERFILE_DIR/$DOCKERFILE_NAME) -> $IMAGE"',
                              'buildctl --addr "$BUILDKIT_ADDR" build \\',
                              "  --frontend dockerfile.v0 \\",
                              '  --local context="$CONTEXT_DIR" \\',
                              '  --local dockerfile="$DOCKERFILE_DIR" \\',
                              '  --opt filename="$DOCKERFILE_NAME" \\',
                              '  --output "type=image,name=$IMAGE,push=true"',
                          ].join("\n"),
                      ],
                      env: [
                          { name: "BUILDKIT_ADDR", value: BUILDKIT_ADDR },
                          { name: "CONTEXT_DIR", value: contextDir },
                          { name: "DOCKERFILE_DIR", value: dockerfileDir },
                          { name: "DOCKERFILE_NAME", value: dockerfileName },
                          { name: "IMAGE", value: image },
                          { name: "DOCKER_CONFIG", value: "/docker-config" },
                      ],
                      volumeMounts: [
                          { name: "workspace", mountPath: "/workspace" },
                          { name: "docker-config", mountPath: "/docker-config", readOnly: true },
                      ],
                  }
                : {
                      name: "build",
                      image: BUILDKIT_CLIENT_IMAGE,
                      command: ["sh", "-c"],
                      args: [
                          [
                              "set -eu",
                              'ARCH="$(uname -m)"',
                              'case "$ARCH" in x86_64) RP_ARCH="x86_64" ;; aarch64|arm64) RP_ARCH="arm64" ;; *) echo "Unsupported arch: $ARCH" >&2; exit 1 ;; esac',
                              'echo "Downloading railpack $RAILPACK_VERSION ($RP_ARCH)..."',
                              "mkdir -p /tmp/bin",
                              'wget -qO /tmp/railpack.tar.gz "https://github.com/railwayapp/railpack/releases/download/${RAILPACK_VERSION}/railpack-${RAILPACK_VERSION}-${RP_ARCH}-unknown-linux-musl.tar.gz"',
                              "tar -xzf /tmp/railpack.tar.gz -C /tmp/bin railpack",
                              "chmod +x /tmp/bin/railpack",
                              'echo "Preparing Railpack plan for $CONTEXT_DIR -> $IMAGE"',
                              '/tmp/bin/railpack prepare "$CONTEXT_DIR" --plan-out /tmp/railpack-plan.json --info-out /tmp/railpack-info.json',
                              'buildctl --addr "$BUILDKIT_ADDR" build \\',
                              "  --frontend gateway.v0 \\",
                              '  --opt source="$RAILPACK_FRONTEND" \\',
                              '  --local context="$CONTEXT_DIR" \\',
                              "  --local dockerfile=/tmp \\",
                              "  --opt filename=railpack-plan.json \\",
                              '  --output "type=image,name=$IMAGE,push=true"',
                          ].join("\n"),
                      ],
                      env: [
                          { name: "BUILDKIT_ADDR", value: BUILDKIT_ADDR },
                          { name: "RAILPACK_VERSION", value: RAILPACK_VERSION },
                          { name: "RAILPACK_FRONTEND", value: RAILPACK_FRONTEND },
                          { name: "CONTEXT_DIR", value: contextDir },
                          { name: "IMAGE", value: image },
                          { name: "DOCKER_CONFIG", value: "/docker-config" },
                      ],
                      volumeMounts: [
                          { name: "workspace", mountPath: "/workspace" },
                          { name: "docker-config", mountPath: "/docker-config", readOnly: true },
                      ],
                  };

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
                        initContainers: [
                            {
                                name: "git-clone",
                                image: GIT_CLONE_IMAGE,
                                command: ["sh", "-c"],
                                args: [gitCloneScript],
                                env: [
                                    { name: "CLONE_URL", value: cloneUrl },
                                    { name: "BRANCH", value: branch },
                                    { name: "COMMIT", value: commit },
                                    { name: "GIT_USERNAME", value: gitUsername },
                                    { name: "GIT_TOKEN", value: gitToken },
                                ],
                                volumeMounts: [{ name: "workspace", mountPath: "/workspace" }],
                            },
                        ],
                        containers: [buildContainer],
                        volumes: [
                            { name: "workspace", emptyDir: {} },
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

        const sections: string[] = [];

        for (const container of ["git-clone", "build"]) {
            const text = await cluster(() =>
                core.readNamespacedPodLog({
                    namespace,
                    name: podName,
                    container,
                    timestamps: true,
                }),
            ).catch(() => "");

            if (text.trim()) {
                sections.push(`=== [${container}] ===\n${text.trimEnd()}`);
            }
        }

        return sections.join("\n\n");
    }

    static async streamLogs(namespace: string, jobName: string, options: { container?: string; tailLines?: number; signal: AbortSignal }) {
        const pod = await Builder.findJobPod(namespace, jobName);
        const podName = pod?.metadata?.name;
        if (!podName) return null;

        let container = options.container;
        if (!container) {
            const initDone = pod.status?.initContainerStatuses?.every((c) => c.state?.terminated?.exitCode === 0) ?? false;
            container = initDone ? "build" : "git-clone";
        }

        return streamPodLogs({
            namespace,
            name: podName,
            container,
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
