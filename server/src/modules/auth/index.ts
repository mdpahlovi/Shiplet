import { Elysia } from "elysia";
import { auth as betterAuth } from "../../lib/auth";
import { Forbidden, Unauthorized } from "../../lib/errors";

export const auth = new Elysia({ name: "auth" })
    .all("/api/auth/*", ({ request }) => betterAuth.handler(request), { detail: { hide: true } })
    .macro({
        auth: {
            async resolve({ status, request: { headers } }) {
                const session = await betterAuth.api.getSession({
                    headers,
                });
                if (!session) throw new Unauthorized();
                if (!session.user.emailVerified) throw new Forbidden("Email not verified");
                if (!session.session.activeOrganizationId) throw new Forbidden("No active organization");
                return {
                    user: session.user,
                    session: session.session,
                };
            },
        },
    });
