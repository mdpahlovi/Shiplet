import { BadRequest } from "../../lib/errors";
import type { RegistryModel } from "./model";

type RegistryType = RegistryModel["registryType"];

const TIMEOUT_MS = 10_000;

/** Default `docker login` hosts for well-known registries. */
export const REGISTRY_HOSTS: Record<Exclude<RegistryType, "custom">, string> = {
    dockerhub: "docker.io",
    ghcr: "ghcr.io",
    gitlab: "registry.gitlab.com",
};

/** Docker Hub's login host differs from the host that serves the Registry v2 API. */
const API_HOST_ALIASES: Record<string, string> = {
    "docker.io": "registry-1.docker.io",
    "index.docker.io": "registry-1.docker.io",
};

/**
 * Normalizes a registry URL to the host form used by `docker login` (e.g. `ghcr.io`, `registry.example.com:5000`).
 * An explicit `http://` scheme is preserved for insecure registries.
 */
export function normalizeRegistryUrl(type: RegistryType, url: string) {
    if (type !== "custom") return REGISTRY_HOSTS[type];

    const trimmed = url.trim().replace(/\/+$/, "");
    const insecure = /^http:\/\//i.test(trimmed);
    const host = trimmed.replace(/^https?:\/\//i, "").replace(/\/v2$/i, "");

    if (!host || /\s/.test(host)) throw new BadRequest("Invalid registry URL");
    return insecure ? `http://${host}` : host;
}

export function registryApiBase(url: string) {
    const insecure = /^http:\/\//i.test(url);
    const host = url.replace(/^https?:\/\//i, "");
    return `${insecure ? "http" : "https"}://${API_HOST_ALIASES[host] ?? host}`;
}

type Challenge = { scheme: "basic" | "bearer"; params: Record<string, string> };

/** Parses a `WWW-Authenticate` header, e.g. `Bearer realm="https://auth.docker.io/token",service="registry.docker.io"`. */
export function parseChallenge(header: string | null): Challenge | null {
    if (!header) return null;

    const match = header.trim().match(/^(\w+)\s*(.*)$/);
    if (!match) return null;

    const scheme = match[1].toLowerCase();
    if (scheme !== "basic" && scheme !== "bearer") return null;

    const params: Record<string, string> = {};
    for (const [, key, quoted, bare] of match[2].matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g)) {
        params[key.toLowerCase()] = quoted ?? bare;
    }

    return { scheme, params };
}

const request = (url: string, headers: Record<string, string> = {}) =>
    fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });

type Credentials = { url: string; username: string; password: string };

/**
 * Verifies registry credentials using the Docker Registry HTTP API v2 authentication handshake
 * (the same flow `docker login` performs), without requiring the Docker CLI.
 * Resolves with a success message or throws `BadRequest` with the reason.
 */
export async function verifyRegistryCredentials({ url, username, password }: Credentials): Promise<string> {
    const base = registryApiBase(url);
    const basic = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;

    try {
        const probe = await request(`${base}/v2/`);
        if (probe.ok) return "Registry is reachable and does not require authentication";
        if (probe.status !== 401) throw new BadRequest(`Unexpected response from registry (HTTP ${probe.status})`);

        const challenge = parseChallenge(probe.headers.get("www-authenticate"));

        if (!challenge || challenge.scheme === "basic") {
            const res = await request(`${base}/v2/`, { Authorization: basic });
            if (res.ok) return "Authenticated successfully";
            if (res.status === 401 || res.status === 403) throw new BadRequest("Invalid username or password");
            throw new BadRequest(`Unexpected response from registry (HTTP ${res.status})`);
        }

        const { realm, service } = challenge.params;
        if (!realm) throw new BadRequest("Registry returned an invalid authentication challenge");

        const tokenUrl = new URL(realm);
        if (service) tokenUrl.searchParams.set("service", service);
        tokenUrl.searchParams.set("account", username);

        const tokenRes = await request(tokenUrl.toString(), { Authorization: basic });
        if (tokenRes.status === 401 || tokenRes.status === 403) throw new BadRequest("Invalid username or password");
        if (!tokenRes.ok) throw new BadRequest(`Registry token service failed (HTTP ${tokenRes.status})`);

        const { token, access_token } = (await tokenRes.json()) as { token?: string; access_token?: string };
        const bearer = token ?? access_token;
        if (!bearer) throw new BadRequest("Registry token service returned no token");

        const verify = await request(`${base}/v2/`, { Authorization: `Bearer ${bearer}` });
        if (verify.ok) return "Authenticated successfully";
        throw new BadRequest("Invalid username or password");
    } catch (error) {
        if (error instanceof BadRequest) throw error;
        const reason = error instanceof Error ? error.message : String(error);
        throw new BadRequest(`Could not reach registry: ${reason}`);
    }
}
