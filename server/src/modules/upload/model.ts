import { t, type UnwrapSchema } from "elysia";

export const UploadModel = {
    uploadBody: t.Object({ file: t.Files({ format: "image/*" }) }),
    uploadResponse: t.Object({
        success: t.Boolean(),
        message: t.Optional(t.String()),
        data: t.Array(t.String()),
    }),
    deleteBody: t.Object({ urls: t.Array(t.String({ minLength: 1 })) }),
    deleteResponse: t.Object({
        success: t.Boolean(),
        message: t.Optional(t.String()),
    }),
} as const;

export type UploadModel = {
    [k in keyof typeof UploadModel]: UnwrapSchema<(typeof UploadModel)[k]>;
};
