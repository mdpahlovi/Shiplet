import crypto from "node:crypto";
import { deriveKey } from "./crypto";
import { BadRequest } from "./errors";

const hmac = (data: string) => crypto.createHmac("sha256", deriveKey("oauth-state")).update(data).digest("base64url");

/**
 * Creates a short-lived, tamper-proof token used as the `state` parameter of OAuth / GitHub App flows.
 */
export function signState<T extends object>(payload: T, ttlSeconds = 15 * 60): string {
    const body = Buffer.from(
        JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds, nonce: crypto.randomBytes(8).toString("hex") }),
    ).toString("base64url");

    return `${body}.${hmac(body)}`;
}

/** Verifies a token created by `signState` and returns its payload. Throws `BadRequest` when invalid or expired. */
export function verifyState<T extends object>(token: string | undefined | null): T {
    const invalid = new BadRequest("Invalid or expired state");
    if (!token) throw invalid;

    const [body, signature] = token.split(".");
    if (!body || !signature) throw invalid;

    const expected = Buffer.from(hmac(body));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) throw invalid;

    let payload: T & { exp: number };
    try {
        payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    } catch {
        throw invalid;
    }

    if (typeof payload.exp !== "number" || payload.exp < Math.floor(Date.now() / 1000)) throw invalid;

    return payload;
}
