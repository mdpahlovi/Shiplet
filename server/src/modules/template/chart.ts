import { BadRequest } from "../../lib/errors";

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_INDEX_BYTES = 64 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 100 * 1024 * 1024;
const MAX_REDIRECTS = 5;

const HELM_CHART_LAYER = "application/vnd.cncf.helm.chart.content.v1.tar+gzip";
const MANIFEST_ACCEPT = ["application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json"].join(", ");

export type ChartValues = {
    name: string;
    values: string;
    version: string;
};

type ChartFiles = { chartYaml: string | null; valuesYaml: string | null };

export async function fetchChartValues(chartUrl: string): Promise<ChartValues> {
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const url = new URL(chartUrl);

    let archive: Uint8Array;
    try {
        archive = url.protocol === "oci:" ? await downloadOciChart(url, signal) : await downloadHttpsChart(url, signal);
    } catch (error) {
        throw toChartError(error);
    }

    return readChartValues(archive);
}

export async function readChartValues(archive: Uint8Array): Promise<ChartValues> {
    let tar: Uint8Array;
    try {
        tar = await readCapped(
            new Response(archive as Uint8Array<ArrayBuffer>).body!.pipeThrough(new DecompressionStream("gzip")),
            MAX_UNPACKED_BYTES,
        );
    } catch (error) {
        if (error instanceof BadRequest) throw error;
        throw new BadRequest("Chart archive is not a valid gzip file");
    }

    const { chartYaml, valuesYaml } = extractChartFiles(tar);
    if (chartYaml === null) throw new BadRequest("Chart archive does not contain a Chart.yaml");

    let meta: { name?: unknown; version?: unknown } = {};
    try {
        meta = Bun.YAML.parse(chartYaml) ?? {};
    } catch {
        throw new BadRequest("Chart.yaml is not valid YAML");
    }

    return {
        name: typeof meta.name === "string" ? meta.name : "",
        values: valuesYaml ?? "",
        version: meta.version === undefined || meta.version === null ? "" : String(meta.version),
    };
}

export function extractChartFiles(tar: Uint8Array): ChartFiles {
    const decoder = new TextDecoder();
    const files: ChartFiles = { chartYaml: null, valuesYaml: null };

    let offset = 0;
    let longName: string | null = null;

    while (offset + 512 <= tar.length) {
        const header = tar.subarray(offset, offset + 512);
        if (header.every((byte) => byte === 0)) break;

        const size = parseOctal(header.subarray(124, 136));
        const type = String.fromCharCode(header[156] || 48); // '\0' => '0'
        const dataStart = offset + 512;
        const data = tar.subarray(dataStart, dataStart + size);
        offset = dataStart + Math.ceil(size / 512) * 512;

        if (type === "x") {
            longName = parsePaxPath(decoder.decode(data)) ?? longName;
            continue;
        }
        if (type === "L") {
            longName = cString(decoder.decode(data));
            continue;
        }
        if (type === "g") continue;

        const prefix = isUstar(header) ? cString(decoder.decode(header.subarray(345, 500))) : "";
        const baseName = cString(decoder.decode(header.subarray(0, 100)));
        const path = normalizeTarPath(longName ?? (prefix ? `${prefix}/${baseName}` : baseName));
        longName = null;

        if (type !== "0" && type !== "7") continue;

        const segments = path.split("/");
        if (segments.length !== 2) continue; // only the top-level chart, never subcharts in charts/

        if (segments[1] === "Chart.yaml" && files.chartYaml === null) files.chartYaml = decoder.decode(data);
        if (segments[1] === "values.yaml" && files.valuesYaml === null) files.valuesYaml = decoder.decode(data);
        if (files.chartYaml !== null && files.valuesYaml !== null) break;
    }

    return files;
}

async function downloadHttpsChart(url: URL, signal: AbortSignal): Promise<Uint8Array> {
    if (/\.(tgz|tar\.gz)$/i.test(url.pathname)) {
        return download(url, { signal, maxBytes: MAX_ARCHIVE_BYTES, what: "chart archive" });
    }

    // Classic Helm repository: https://<repo>/<chart>[@<version>]
    const segments = url.pathname.split("/").filter(Boolean);
    const last = segments.pop();
    if (!last) throw new BadRequest("Chart URL must include a chart name, e.g. https://charts.example.com/<chart>");

    const [chartName, requestedVersion] = splitOnce(decodeURIComponent(last), "@");
    const repoUrl = new URL(url.origin);
    repoUrl.pathname = segments.length ? `/${segments.join("/")}/` : "/";

    const indexUrl = new URL("index.yaml", repoUrl);
    const indexBytes = await download(indexUrl, { signal, maxBytes: MAX_INDEX_BYTES, what: "repository index" });

    let index: { entries?: Record<string, Array<{ version?: unknown; urls?: unknown }>> };
    try {
        index = Bun.YAML.parse(new TextDecoder().decode(indexBytes)) as typeof index;
    } catch {
        throw new BadRequest(`Repository index at ${indexUrl} is not valid YAML`);
    }

    const entries = index?.entries?.[chartName];
    if (!Array.isArray(entries) || entries.length === 0) {
        throw new BadRequest(`Chart "${chartName}" was not found in repository ${repoUrl}`);
    }

    const versions = entries.filter((entry) => entry && entry.version !== undefined).map((entry) => String(entry.version));
    const version = requestedVersion ?? pickLatestVersion(versions);
    const entry = entries.find((item) => String(item.version) === version);
    if (!entry) throw new BadRequest(`Version "${requestedVersion}" of chart "${chartName}" was not found`);

    const archiveUrl = Array.isArray(entry.urls) ? entry.urls.find((item): item is string => typeof item === "string") : undefined;
    if (!archiveUrl) throw new BadRequest(`Chart "${chartName}" has no download URL in the repository index`);

    const resolved = new URL(archiveUrl, repoUrl);
    if (resolved.protocol !== "https:") throw new BadRequest("Chart archive must be served over https://");

    return download(resolved, { signal, maxBytes: MAX_ARCHIVE_BYTES, what: "chart archive" });
}

type OciReference = { registry: string; repository: string; tag: string | null; digest: string | null };

export function parseOciReference(url: URL): OciReference {
    const host = url.host === "docker.io" ? "registry-1.docker.io" : url.host;
    let path = url.pathname.replace(/^\/+|\/+$/g, "");

    let digest: string | null = null;
    const at = path.indexOf("@");
    if (at !== -1) {
        digest = path.slice(at + 1);
        path = path.slice(0, at);
    }

    let tag: string | null = null;
    const lastSlash = path.lastIndexOf("/");
    const colon = path.lastIndexOf(":");
    if (colon > lastSlash) {
        tag = path.slice(colon + 1);
        path = path.slice(0, colon);
    }

    if (!path) throw new BadRequest("OCI chart URL must include a repository, e.g. oci://ghcr.io/org/charts/app");
    return { registry: host, repository: path, tag: tag || null, digest };
}

async function downloadOciChart(url: URL, signal: AbortSignal): Promise<Uint8Array> {
    const ref = parseOciReference(url);
    const client = new RegistryClient(ref.registry, ref.repository, signal);

    let reference = ref.digest ?? ref.tag;
    if (!reference) {
        const tags = await client.listTags();
        if (tags.length === 0) throw new BadRequest(`No versions found for oci://${ref.registry}/${ref.repository}`);
        // Helm stores "+" in versions as "_" in OCI tags.
        reference = pickLatestVersion(tags.map((tag) => tag.replace(/_/g, "+"))).replace(/\+/g, "_");
    }

    const manifest = (await client.json(`manifests/${reference}`, MANIFEST_ACCEPT)) as {
        layers?: Array<{ mediaType?: string; digest?: string; size?: number }>;
    };

    const layer = manifest.layers?.find((item) => item.mediaType === HELM_CHART_LAYER);
    if (!layer?.digest) throw new BadRequest("The OCI artifact is not a Helm chart");
    if (typeof layer.size === "number" && layer.size > MAX_ARCHIVE_BYTES) throw new BadRequest("Chart archive is too large");

    return client.blob(layer.digest);
}

class RegistryClient {
    private token: string | null = null;

    constructor(
        private registry: string,
        private repository: string,
        private signal: AbortSignal,
    ) {}

    async listTags(): Promise<string[]> {
        const body = (await this.json("tags/list?n=1000", "application/json")) as { tags?: unknown };
        return Array.isArray(body.tags) ? body.tags.filter((tag): tag is string => typeof tag === "string") : [];
    }

    async json(path: string, accept: string): Promise<unknown> {
        const res = await this.request(path, accept);
        const bytes = await readCapped(res.body, 4 * 1024 * 1024);
        try {
            return JSON.parse(new TextDecoder().decode(bytes));
        } catch {
            throw new BadRequest(`Registry ${this.registry} returned an invalid response`);
        }
    }

    async blob(digest: string): Promise<Uint8Array> {
        const res = await this.request(`blobs/${digest}`, "*/*");
        return readCapped(res.body, MAX_ARCHIVE_BYTES, res.headers.get("content-length"));
    }

    private async request(path: string, accept: string, retried = false): Promise<Response> {
        const url = new URL(`https://${this.registry}/v2/${this.repository}/${path}`);
        const headers: Record<string, string> = { Accept: accept };
        if (this.token) headers.Authorization = `Bearer ${this.token}`;

        const res = await fetchFollowing(url, { headers, signal: this.signal });

        if (res.status === 401 && !retried) {
            await res.body?.cancel();
            const challenge = res.headers.get("www-authenticate");
            if (challenge && (await this.authenticate(challenge))) return this.request(path, accept, true);
        }

        if (res.ok) return res;
        await res.body?.cancel();

        const target = `oci://${this.registry}/${this.repository}`;
        if (res.status === 401 || res.status === 403)
            throw new BadRequest(`Chart not found or registry requires authentication: ${target}`);
        if (res.status === 404) throw new BadRequest(`Chart not found at ${target}`);
        throw new BadRequest(`Registry ${this.registry} responded with HTTP ${res.status}`);
    }

    private async authenticate(challenge: string): Promise<boolean> {
        const match = /^Bearer\s+(.*)$/i.exec(challenge.trim());
        if (!match) return false;

        const params: Record<string, string> = {};
        for (const [, key, value] of match[1].matchAll(/(\w+)="([^"]*)"/g)) params[key.toLowerCase()] = value;
        if (!params.realm) return false;

        let realm: URL;
        try {
            realm = new URL(params.realm);
        } catch {
            return false;
        }
        if (realm.protocol !== "https:") return false;

        if (params.service) realm.searchParams.set("service", params.service);
        realm.searchParams.set("scope", params.scope ?? `repository:${this.repository}:pull`);

        const res = await fetch(realm, { signal: this.signal });
        if (!res.ok) {
            await res.body?.cancel();
            return false;
        }

        const body = (await res.json().catch(() => ({}))) as { token?: string; access_token?: string };
        this.token = body.token ?? body.access_token ?? null;
        return Boolean(this.token);
    }
}

// Follow redirects manually so Authorization headers are stripped on cross-origin redirects.
async function fetchFollowing(url: URL, init: { headers: Record<string, string>; signal: AbortSignal }): Promise<Response> {
    let current = url;
    let headers = init.headers;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const res = await fetch(current, { headers, signal: init.signal, redirect: "manual" });
        const location = res.headers.get("location");
        if (res.status < 300 || res.status >= 400 || !location) return res;

        await res.body?.cancel();
        const next = new URL(location, current);
        if (next.protocol !== "https:") throw new BadRequest("Refusing to follow a redirect to a non-https URL");
        if (next.origin !== current.origin) {
            const { Authorization: _drop, ...rest } = headers;
            headers = rest;
        }
        current = next;
    }

    throw new BadRequest("Too many redirects while fetching the chart");
}

async function download(url: URL, opts: { signal: AbortSignal; maxBytes: number; what: string }): Promise<Uint8Array> {
    const res = await fetchFollowing(url, { headers: { Accept: "*/*" }, signal: opts.signal });
    if (!res.ok) {
        await res.body?.cancel();
        if (res.status === 404) throw new BadRequest(`The ${opts.what} was not found at ${url}`);
        if (res.status === 401 || res.status === 403) throw new BadRequest(`The ${opts.what} at ${url} requires authentication`);
        throw new BadRequest(`Failed to download the ${opts.what} (HTTP ${res.status})`);
    }
    return readCapped(res.body, opts.maxBytes, res.headers.get("content-length"));
}

async function readCapped(stream: ReadableStream<Uint8Array> | null, maxBytes: number, contentLength?: string | null): Promise<Uint8Array> {
    if (contentLength && Number(contentLength) > maxBytes) {
        await stream?.cancel();
        throw new BadRequest("Chart is too large");
    }
    if (!stream) return new Uint8Array();

    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = stream.getReader();
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            throw new BadRequest("Chart is too large");
        }
        chunks.push(value);
    }

    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}

function toChartError(error: unknown): Error {
    if (error instanceof BadRequest) return error;
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        return new BadRequest("Timed out while fetching the chart");
    }
    return new BadRequest("Unable to reach the chart location");
}

export function pickLatestVersion(versions: string[]): string {
    const parsed = versions
        .map((raw) => ({ raw, semver: parseSemver(raw) }))
        .filter((item): item is { raw: string; semver: Semver } => item.semver !== null);

    if (parsed.length === 0) return versions[0];

    const stable = parsed.filter((item) => item.semver.pre.length === 0);
    const pool = stable.length ? stable : parsed;
    pool.sort((a, b) => compareSemver(b.semver, a.semver));
    return pool[0].raw;
}

type Semver = { major: number; minor: number; patch: number; pre: string[] };

function parseSemver(raw: string): Semver | null {
    const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(raw.trim());
    if (!match) return null;
    return {
        major: Number(match[1]),
        minor: Number(match[2] ?? 0),
        patch: Number(match[3] ?? 0),
        pre: match[4] ? match[4].split(".") : [],
    };
}

function compareSemver(a: Semver, b: Semver): number {
    if (a.major !== b.major) return a.major - b.major;
    if (a.minor !== b.minor) return a.minor - b.minor;
    if (a.patch !== b.patch) return a.patch - b.patch;
    if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;

    for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
        const x = a.pre[i];
        const y = b.pre[i];
        if (x === undefined) return -1;
        if (y === undefined) return 1;
        const xn = /^\d+$/.test(x);
        const yn = /^\d+$/.test(y);
        if (xn && yn && Number(x) !== Number(y)) return Number(x) - Number(y);
        if (xn !== yn) return xn ? -1 : 1;
        if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
}

function splitOnce(value: string, separator: string): [string, string | undefined] {
    const index = value.indexOf(separator);
    return index === -1 ? [value, undefined] : [value.slice(0, index), value.slice(index + 1) || undefined];
}

function parseOctal(bytes: Uint8Array): number {
    const text = cString(new TextDecoder().decode(bytes)).trim();
    return text ? parseInt(text, 8) || 0 : 0;
}

function cString(value: string): string {
    const nul = value.indexOf("\0");
    return nul === -1 ? value : value.slice(0, nul);
}

function isUstar(header: Uint8Array): boolean {
    return new TextDecoder().decode(header.subarray(257, 262)) === "ustar";
}

function parsePaxPath(records: string): string | null {
    for (const line of records.split("\n")) {
        const match = /^\d+ path=(.*)$/.exec(line);
        if (match) return match[1];
    }
    return null;
}

function normalizeTarPath(path: string): string {
    return path.replace(/^(\.\/)+/, "").replace(/\/+$/, "");
}
