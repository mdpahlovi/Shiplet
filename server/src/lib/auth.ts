import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { openAPI, organization } from "better-auth/plugins";
import { db } from "../database";
import { email } from "./email";

const clientOrigins = (process.env.CLIENT ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
const allowAll = clientOrigins.includes("*");

const isProduction = process.env.NODE_ENV === "production";

export const auth = betterAuth({
    appName: process.env.APP_NAME || "Shiplet",
    baseURL: process.env.BETTER_AUTH_URL!,
    secret: process.env.BETTER_AUTH_SECRET!,
    database: drizzleAdapter(db, {
        provider: "pg",
    }),
    emailVerification: {
        sendOnSignUp: true,
        sendVerificationEmail: async (data) => {
            await email.verifyEmail({
                email: data.user.email,
                url: data.url,
            });
        },
    },
    emailAndPassword: {
        enabled: true,
        sendResetPassword: async (data) => {
            await email.resetPassword({
                email: data.user.email,
                url: data.url,
            });
        },
    },
    plugins: [organization(), openAPI()],
    trustedOrigins: allowAll ? ["*"] : clientOrigins,
    advanced: {
        defaultCookieAttributes: {
            sameSite: isProduction ? "none" : "lax",
            secure: isProduction,
        },
    },
});

let _schema: ReturnType<typeof auth.api.generateOpenAPISchema>;
const getSchema = async () => (_schema ??= auth.api.generateOpenAPISchema());

export const OpenAPI = {
    getPaths: (prefix = "/api/auth") =>
        getSchema().then(({ paths }) => {
            const reference: typeof paths = Object.create(null);
            for (const path of Object.keys(paths)) {
                const key = prefix + path;
                reference[key] = paths[path];
                for (const method of Object.keys(paths[path])) {
                    const operation = (reference[key] as any)[method];
                    operation.tags = ["Better Auth"];
                }
            }
            return reference;
        }) as Promise<any>,
    components: getSchema().then(({ components }) => components) as Promise<any>,
} as const;
