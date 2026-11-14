import { t, type UnwrapSchema } from "elysia";
import { GitProviderModel } from "../git-provider/model";

export const GitlabModel = {
    params: t.Object({ id: t.String() }),
    createBody: t.Object({
        name: t.String({ minLength: 1, maxLength: 100 }),
        url: t.Optional(t.String({ maxLength: 255 })),
        internalUrl: t.Optional(t.Nullable(t.String({ maxLength: 255 }))),
        applicationId: t.String({ minLength: 1, maxLength: 255 }),
        secret: t.String({ minLength: 1, maxLength: 255 }),
        groupName: t.Optional(t.Nullable(t.String({ maxLength: 255 }))),
        shared: t.Optional(t.Boolean()),
    }),
    updateBody: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
        url: t.Optional(t.String({ maxLength: 255 })),
        internalUrl: t.Optional(t.Nullable(t.String({ maxLength: 255 }))),
        applicationId: t.Optional(t.String({ minLength: 1, maxLength: 255 })),
        secret: t.Optional(t.String({ maxLength: 255 })),
        groupName: t.Optional(t.Nullable(t.String({ maxLength: 255 }))),
        shared: t.Optional(t.Boolean()),
    }),
    callbackQuery: t.Object({
        code: t.Optional(t.String()),
        state: t.Optional(t.String()),
        error: t.Optional(t.String()),
        error_description: t.Optional(t.String()),
    }),
    createResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({
            provider: GitProviderModel.gitProvider,
            authorizeUrl: t.String(),
        }),
    }),
    updateResponse: GitProviderModel.providerResponse,
    authorizeResponse: t.Object({
        success: t.Boolean(),
        message: t.String(),
        data: t.Object({ authorizeUrl: t.String() }),
    }),
} as const;

export type GitlabModel = {
    [k in keyof typeof GitlabModel]: UnwrapSchema<(typeof GitlabModel)[k]>;
};
