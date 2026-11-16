import { BadRequest } from "./errors";

/** Returns the public URL derived from the incoming request, respecting reverse proxy headers. */
export const requestUrl = (request: Request) => {
    const headers = request.headers;
    const url = new URL(request.url);
    const host = headers.get("x-forwarded-host")?.split(",")[0]?.trim() || headers.get("host") || url.host;
    if (!host) {
        throw new BadRequest("Unable to determine the request origin");
    }
    const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(/:$/, "");
    return `${proto}://${host}`;
};

/** Returns whether a URL points to a localhost, private, or otherwise non-public host. */
export const isLocalUrl = (url: string) => {
    let hostname: string;
    try {
        hostname = new URL(url).hostname.replace(/^\[|\]$/g, "");
    } catch {
        return true;
    }

    return (
        hostname === "localhost" ||
        hostname.endsWith(".localhost") ||
        hostname.endsWith(".local") ||
        hostname === "::1" ||
        /^127\./.test(hostname) ||
        /^10\./.test(hostname) ||
        /^192\.168\./.test(hostname) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
    );
};
