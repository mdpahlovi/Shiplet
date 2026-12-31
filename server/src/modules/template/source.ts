import { BadRequest } from "../../lib/errors";

const CHART_URL_PROTOCOLS = new Set(["oci:", "https:"]);

const REPOSITORY_PATTERN = /^[a-z0-9]+(?:(?:\.|_|__|-+)[a-z0-9]+)*(?:\/[a-z0-9]+(?:(?:\.|_|__|-+)[a-z0-9]+)*)*$/;
const TAG_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const DIGEST_PATTERN = /^(?:sha256:[a-f0-9]{64}|sha512:[a-f0-9]{128})$/;

export type OciChartSource = {
    kind: "oci";
    url: string;
    host: string;
    registry: string;
    repository: string;
    tag: string | null;
    digest: string | null;
};

export type ArchiveChartSource = {
    kind: "archive";
    url: string;
    archiveUrl: URL;
};

export type RepoChartSource = {
    kind: "repo";
    url: string;
    repoUrl: URL;
    chart: string;
    version: string | null;
};

export type ChartSource = OciChartSource | ArchiveChartSource | RepoChartSource;

function splitOnce(value: string, separator: string): [string, string | undefined] {
    const index = value.indexOf(separator);
    return index === -1 ? [value, undefined] : [value.slice(0, index), value.slice(index + 1) || undefined];
}

export function parseChartUrl(rawUrl: string): ChartSource {
    const trimmed = rawUrl.trim();
    if (!trimmed || /\s/.test(trimmed)) {
        throw new BadRequest("Chart URL must be a valid oci:// or https:// URL");
    }

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new BadRequest("Chart URL must be a valid oci:// or https:// URL");
    }

    if (!CHART_URL_PROTOCOLS.has(parsed.protocol) || !parsed.hostname) {
        throw new BadRequest("Chart URL must be a valid oci:// or https:// URL");
    }

    if (parsed.username || parsed.password) {
        throw new BadRequest("Chart URL must not contain credentials");
    }

    const isArchive = parsed.protocol === "https:" && /\.(tgz|tar\.gz)$/i.test(parsed.pathname);

    // Only direct archive links may carry a query (signed URLs). Elsewhere it would be silently ignored.
    if (!isArchive && (parsed.search || parsed.hash)) {
        throw new BadRequest('Chart URL must not contain "?" or "#"');
    }

    if (parsed.protocol === "oci:") {
        const host = parsed.host;
        const registry = host === "docker.io" ? "registry-1.docker.io" : host;
        let path = parsed.pathname.replace(/^\/+|\/+$/g, "");

        let digest: string | null = null;
        const at = path.indexOf("@");
        if (at !== -1) {
            digest = path.slice(at + 1);
            path = path.slice(0, at);
            if (!DIGEST_PATTERN.test(digest)) throw new BadRequest("OCI chart URL has an invalid digest");
        }

        let tag: string | null = null;
        const lastSlash = path.lastIndexOf("/");
        const colon = path.lastIndexOf(":");
        if (colon > lastSlash) {
            // Helm stores "+" in versions as "_" in OCI tags.
            tag = path.slice(colon + 1).replace(/\+/g, "_");
            path = path.slice(0, colon);
            if (!TAG_PATTERN.test(tag)) throw new BadRequest("OCI chart URL has an invalid tag");
        }

        if (!REPOSITORY_PATTERN.test(path)) {
            throw new BadRequest("OCI chart URL must include a valid repository");
        }

        return {
            kind: "oci",
            url: trimmed,
            host,
            registry,
            repository: path,
            tag,
            digest,
        };
    }

    if (isArchive) {
        return {
            kind: "archive",
            url: trimmed,
            archiveUrl: parsed,
        };
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    const last = segments.pop();
    if (!last) {
        throw new BadRequest("Chart URL must include a chart name");
    }

    let decoded: string;
    try {
        decoded = decodeURIComponent(last);
    } catch {
        throw new BadRequest("Chart URL contains invalid percent-encoding");
    }

    const [chart, version] = splitOnce(decoded, "@");
    if (!chart) {
        throw new BadRequest("Chart URL must include a chart name");
    }

    const repoUrl = new URL(parsed.origin);
    repoUrl.pathname = segments.length ? `/${segments.join("/")}/` : "/";

    return {
        kind: "repo",
        url: trimmed,
        repoUrl,
        chart,
        version: version ?? null,
    };
}
