import crypto from "node:crypto";
import { BadRequest } from "../../lib/errors";
import type { S3BackupModel } from "./model";

export type S3BackupProvider = S3BackupModel["s3BackupProvider"];

export type S3ConnectionConfig = {
    provider: S3BackupProvider;
    bucket: string;
    region: string;
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
};

export type S3TestResult = {
    ok: boolean;
    message: string;
    bucket: string;
    region: string;
    endpoint: string;
    latencyMs: number;
};

const TIMEOUT_MS = 10_000;
const EMPTY_PAYLOAD_HASH = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

export function defaultRegion(provider: S3BackupProvider): string {
    return provider === "r2" ? "auto" : "us-east-1";
}

export function normalizeBucket(raw: string): string {
    const cleaned = raw
        .trim()
        .replace(/^s3:\/\//i, "")
        .replace(/^\/+|\/+$/g, "");

    if (!cleaned) {
        throw new BadRequest("Bucket name is required");
    }

    if (cleaned.length < 3 || cleaned.length > 63 || /\s/.test(cleaned) || cleaned.includes("..") || !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(cleaned)) {
        throw new BadRequest("Invalid S3 bucket name. Use 3-63 lowercase letters, numbers, dots, or hyphens.");
    }

    return cleaned;
}

export function normalizeRegion(provider: S3BackupProvider, raw?: string | null): string {
    const trimmed = raw?.trim();
    const region = trimmed || defaultRegion(provider);

    if (!/^[A-Za-z0-9-]+$/.test(region)) {
        throw new BadRequest("Invalid S3 region format");
    }

    return region;
}

export function normalizeEndpoint(provider: S3BackupProvider, region: string, raw?: string | null): string {
    const trimmed = raw?.trim().replace(/\/+$/, "");

    if (!trimmed) {
        if (provider === "s3") {
            return `https://s3.${region}.amazonaws.com`;
        }
        throw new BadRequest("S3 endpoint URL is required for this provider");
    }

    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;

    let parsed: URL;
    try {
        parsed = new URL(withScheme);
    } catch {
        throw new BadRequest("Invalid S3 endpoint URL");
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new BadRequest("S3 endpoint URL must use http:// or https://");
    }

    if (!parsed.hostname) {
        throw new BadRequest("Invalid S3 endpoint URL");
    }

    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}

function isIpOrLocalhost(hostname: string): boolean {
    const unwrapped = hostname.replace(/^\[|\]$/g, "");
    return unwrapped === "localhost" || unwrapped.endsWith(".localhost") || /^\d{1,3}(\.\d{1,3}){3}$/.test(unwrapped) || unwrapped.includes(":");
}

export function buildS3RequestUrl(
    provider: S3BackupProvider,
    endpoint: string,
    bucket: string,
    key?: string,
    query?: Record<string, string>,
): URL {
    const url = new URL(endpoint);
    const basePath = url.pathname.replace(/\/+$/, "");
    const cleanKey = key?.replace(/^\/+/, "");

    const usePathStyle = provider === "minio" || isIpOrLocalhost(url.hostname) || url.hostname.startsWith(`${bucket}.`);

    if (usePathStyle) {
        const segments = [basePath, encodeURIComponent(bucket), ...(cleanKey ? cleanKey.split("/").map(encodeURIComponent) : [])].filter(Boolean);
        url.pathname = `/${segments.join("/")}`;
    } else {
        url.hostname = `${bucket}.${url.hostname}`;
        const segments = [basePath, ...(cleanKey ? cleanKey.split("/").map(encodeURIComponent) : [])].filter(Boolean);
        url.pathname = segments.length > 0 ? `/${segments.join("/")}` : "/";
    }

    if (query) {
        for (const [k, v] of Object.entries(query)) {
            url.searchParams.set(k, v);
        }
    }

    return url;
}

function encodeRfc3986(value: string): string {
    return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function sha256Hex(data: string | Buffer): string {
    return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
    return crypto.createHmac("sha256", key).update(data).digest();
}

export function signAwsV4Request(params: {
    method: string;
    url: URL;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    payloadHash?: string;
    now?: Date;
}): Record<string, string> {
    const now = params.now ?? new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = params.payloadHash ?? EMPTY_PAYLOAD_HASH;

    const canonicalUri =
        params.url.pathname
            .split("/")
            .map((seg) => encodeRfc3986(decodeURIComponent(seg)))
            .join("/") || "/";

    const sortedQuery = Array.from(params.url.searchParams.entries())
        .sort(([aKey, aVal], [bKey, bVal]) => (aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey)))
        .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
        .join("&");

    const host = params.url.host;
    const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";

    const canonicalRequest = [params.method.toUpperCase(), canonicalUri, sortedQuery, canonicalHeaders, signedHeaders, payloadHash].join("\n");

    const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
    const stringToSign = ["AWS4-HMAC-SHA256", amzDate, credentialScope, sha256Hex(canonicalRequest)].join("\n");

    const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, params.region);
    const kService = hmacSha256(kRegion, "s3");
    const kSigning = hmacSha256(kService, "aws4_request");
    const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

    return {
        Host: host,
        "x-amz-content-sha256": payloadHash,
        "x-amz-date": amzDate,
        Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
}

export async function testS3Connection(config: S3ConnectionConfig): Promise<S3TestResult> {
    const startedAt = Date.now();
    const url = buildS3RequestUrl(config.provider, config.endpoint, config.bucket);
    const headers = signAwsV4Request({
        method: "HEAD",
        url,
        region: config.region,
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
    });

    try {
        const res = await fetch(url.toString(), {
            method: "HEAD",
            headers,
            redirect: "manual",
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        const latencyMs = Date.now() - startedAt;

        if (res.ok) {
            return {
                ok: true,
                message: `Connected to bucket "${config.bucket}"`,
                bucket: config.bucket,
                region: config.region,
                endpoint: config.endpoint,
                latencyMs,
            };
        }

        if (res.status === 301 || res.status === 307) {
            const actualRegion = res.headers.get("x-amz-bucket-region");
            const hint = actualRegion ? ` Expected region "${actualRegion}".` : "";
            throw new BadRequest(`S3 bucket "${config.bucket}" is in a different region or endpoint.${hint}`);
        }

        if (res.status === 401 || res.status === 403) {
            throw new BadRequest(
                `S3 authentication failed for bucket "${config.bucket}". Verify your access key, secret key, and permissions.`,
            );
        }

        if (res.status === 404) {
            throw new BadRequest(`S3 bucket "${config.bucket}" not found at ${config.endpoint}.`);
        }

        throw new BadRequest(`Unexpected response from S3 endpoint (HTTP ${res.status})`);
    } catch (error) {
        if (error instanceof BadRequest) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        throw new BadRequest(`Could not reach S3 endpoint: ${reason}`);
    }
}
