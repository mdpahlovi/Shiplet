import { BadRequest } from "../../lib/errors";
import { parseChartUrl, type ChartSource, type OciChartSource, type RepoChartSource } from "./source";

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_INDEX_BYTES = 64 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 100 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const MAX_TAG_PAGES = 50;

const HELM_CHART_LAYER = "application/vnd.cncf.helm.chart.content.v1.tar+gzip";
const MANIFEST_ACCEPT = ["application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json"].join(", ");

export type ChartValues = {
    name: string;
    values: string;
    version: string;
};

type ChartFiles = { chartYaml: string | null; valuesYaml: string | null };

export async function fetchChartValues(source: ChartSource): Promise<ChartValues> {
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

    let archive: Uint8Array;
    try {
        if (source.kind === "oci") {
            archive = await downloadOciChart(source, signal);
        } else if (source.kind === "archive") {
            archive = await download(source.archiveUrl, { signal, maxBytes: MAX_ARCHIVE_BYTES, what: "chart archive" });
        } else {
            archive = await downloadRepoChart(source, signal);
        }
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

    const { chartYaml, valuesYaml } = await extractChartFiles(tar);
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

// "*" does not cross "/", so only the top-level chart is read, never subcharts in charts/.
export async function extractChartFiles(tar: Uint8Array): Promise<ChartFiles> {
    let entries: Map<string, File>;
    try {
        entries = await new Bun.Archive(tar).files(["*/Chart.yaml", "*/values.yaml"]);
    } catch {
        throw new BadRequest("Chart archive is not a valid tar file");
    }

    const read = async (name: string): Promise<string | null> => {
        for (const [path, file] of entries) {
            if (path.endsWith(`/${name}`)) return file.text();
        }
        return null;
    };

    return { chartYaml: await read("Chart.yaml"), valuesYaml: await read("values.yaml") };
}

async function downloadRepoChart(source: RepoChartSource, signal: AbortSignal): Promise<Uint8Array> {
    const { repoUrl, chart: chartName, version: requestedVersion } = source;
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

    if (resolved.protocol === "oci:") {
        const oci = parseChartUrl(archiveUrl);
        if (oci.kind === "oci") return downloadOciChart(oci, signal);
    }

    if (resolved.protocol !== "https:") throw new BadRequest("Chart archive must be served over https://");

    return download(resolved, { signal, maxBytes: MAX_ARCHIVE_BYTES, what: "chart archive" });
}

async function downloadOciChart(source: OciChartSource, signal: AbortSignal): Promise<Uint8Array> {
    const client = new RegistryClient(source.registry, source.repository, signal);

    let reference = source.digest ?? source.tag;
    if (!reference) {
        const tags = await client.listTags();
        if (tags.length === 0) throw new BadRequest(`No versions found for oci://${source.registry}/${source.repository}`);
        // Helm stores "+" in versions as "_" in OCI tags.
        reference = pickLatestVersion(tags.map((tag) => tag.replace(/_/g, "+"))).replace(/\+/g, "_");
    }

    const manifest = (await client.json(`manifests/${reference}`, MANIFEST_ACCEPT, source.digest)).body as {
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
        const tags: string[] = [];
        let path: string | null = "tags/list?n=1000";

        for (let page = 0; path; page++) {
            if (page === MAX_TAG_PAGES) throw new BadRequest("Too many versions to find the latest, add a tag to the URL");

            const response = await this.json(path, "application/json");
            const names = response.body?.tags;
            if (Array.isArray(names)) tags.push(...names.filter((tag): tag is string => typeof tag === "string"));

            // Only the query is reused, so the header cannot send us to another host.
            const next = /<([^>]*)>\s*;\s*rel="?next"?/.exec(response.headers.get("link") ?? "")?.[1];
            const query = next ? new URL(next, "https://registry.invalid").search : "";
            path = query ? `tags/list${query}` : null;
        }

        return tags;
    }

    async json(path: string, accept: string, digest?: string | null) {
        const res = await this.request(path, accept);
        const bytes = await readCapped(res.body, 4 * 1024 * 1024);
        if (digest) assertDigest(bytes, digest);
        try {
            return { body: JSON.parse(new TextDecoder().decode(bytes)), headers: res.headers };
        } catch {
            throw new BadRequest(`Registry ${this.registry} returned an invalid response`);
        }
    }

    async blob(digest: string): Promise<Uint8Array> {
        const res = await this.request(`blobs/${digest}`, "*/*");
        const bytes = await readCapped(res.body, MAX_ARCHIVE_BYTES, res.headers.get("content-length"));
        assertDigest(bytes, digest);
        return bytes;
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

        const res = await fetchFollowing(realm, { headers: { Accept: "application/json" }, signal: this.signal });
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

function assertDigest(bytes: Uint8Array, digest: string): void {
    const [algorithm, expected] = digest.split(":");
    if (algorithm !== "sha256" && algorithm !== "sha512") throw new BadRequest(`Unsupported digest: ${digest}`);
    if (new Bun.CryptoHasher(algorithm).update(bytes).digest("hex") !== expected) {
        throw new BadRequest("Downloaded content does not match its digest");
    }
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
