const trimSlash = (url: string) => url.replace(/\/+$/, "");

export const clientOrigins = (process.env.CLIENT ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

/** Public base URL of this API server (used for OAuth callbacks and webhooks). */
export const serverUrl = () => trimSlash(process.env.BETTER_AUTH_URL || `http://localhost:${process.env.PORT ?? 4000}`);

/** Base URL of the web client (used to redirect users back after OAuth flows). */
export const clientUrl = () => trimSlash(clientOrigins.find((o) => o !== "*") ?? "http://localhost:3000");

/** Whether a URL points to a host that external services (GitHub, GitLab) cannot reach. */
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
