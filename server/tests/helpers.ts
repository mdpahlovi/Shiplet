import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { app } from "../src/app";
import { db } from "../src/database";
import { member, organization, user } from "../src/database/schema";
import { auth } from "../src/lib/auth";

export type TestUser = {
    id: string;
    email: string;
    organizationId: string;
    cookie: string;
};

const PASSWORD = "Password123!";

async function signIn(email: string) {
    const res = await auth.api.signInEmail({ body: { email, password: PASSWORD }, asResponse: true });
    if (!res.ok) throw new Error(`Sign in failed: ${res.status} ${await res.text()}`);

    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
}

/**
 * Creates a verified user. When `organizationId` is omitted a new organization is created with the user as owner.
 * Returns a session cookie whose active organization is set.
 */
export async function createTestUser(options: { organizationId?: string; role?: string } = {}): Promise<TestUser> {
    const email = `user-${nanoid(8).toLowerCase()}@test.local`;

    const { user: created } = await auth.api.signUpEmail({ body: { email, password: PASSWORD, name: "Test User" } });
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, created.id));

    let organizationId = options.organizationId;
    if (!organizationId) {
        organizationId = nanoid();
        await db.insert(organization).values({ id: organizationId, name: "Test Org", slug: `org-${organizationId}`, createdAt: new Date() });
    }

    await db.insert(member).values({
        id: nanoid(),
        organizationId,
        userId: created.id,
        role: options.role ?? (options.organizationId ? "member" : "owner"),
        createdAt: new Date(),
    });

    return { id: created.id, email, organizationId, cookie: await signIn(email) };
}

type RequestOptions = {
    cookie?: string;
    body?: unknown;
    headers?: Record<string, string>;
};

/** Sends a request through the Elysia app without opening a port. */
export async function request<T = any>(method: string, path: string, { cookie, body, headers = {} }: RequestOptions = {}) {
    const init: RequestInit = { method, headers: { ...headers }, redirect: "manual" };
    if (cookie) (init.headers as Record<string, string>).cookie = cookie;
    if (body !== undefined) {
        (init.headers as Record<string, string>)["content-type"] ??= "application/json";
        init.body = typeof body === "string" ? body : JSON.stringify(body);
    }

    const res = await app.handle(new Request(`http://localhost:4000${path}`, init));
    const text = await res.text();
    let data: T;
    try {
        data = JSON.parse(text);
    } catch {
        data = text as T;
    }

    return { status: res.status, headers: res.headers, body: data };
}

type FetchHandler = (url: string, init: RequestInit) => Response | Promise<Response>;

/**
 * Replaces global `fetch` for outbound calls (GitHub, GitLab, registries). Returns a restore function and the call log.
 */
export function mockFetch(handler: FetchHandler) {
    const original = globalThis.fetch;
    const calls: { url: string; init: RequestInit }[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        calls.push({ url, init });
        return handler(url, init);
    }) as typeof fetch;

    return {
        calls,
        restore: () => {
            globalThis.fetch = original;
        },
    };
}

export const json = (data: unknown, init: ResponseInit = {}) =>
    new Response(JSON.stringify(data), { ...init, headers: { "content-type": "application/json", ...init.headers } });
