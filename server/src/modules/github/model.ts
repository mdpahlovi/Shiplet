import { t, type UnwrapSchema } from "elysia";

const manifestData = t.Object({
    actionUrl: t.String(),
    manifest: t.String(),
    state: t.String(),
});

export const GithubModel = {
    params: t.Object({ id: t.String() }),
    manifestQuery: t.Object({
        name: t.String({ minLength: 1, maxLength: 100 }),
        organization: t.Optional(t.String({ maxLength: 100 })),
        url: t.Optional(t.String({ maxLength: 255 })),
        shared: t.Optional(t.BooleanString()),
    }),
    callbackQuery: t.Object({
        code: t.Optional(t.String()),
        state: t.Optional(t.String()),
    }),
    setupQuery: t.Object({
        installation_id: t.Optional(t.String()),
        setup_action: t.Optional(t.String()),
        state: t.Optional(t.String()),
    }),
    manifestResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: manifestData,
    }),
    installResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({ installUrl: t.String() }),
    }),
    webhookResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        event: t.String(),
    }),
} as const;

export type GithubModel = {
    [k in keyof typeof GithubModel]: UnwrapSchema<(typeof GithubModel)[k]>;
};
