import { t, type UnwrapSchema } from "elysia";

const sshKeyType = t.Union([t.Literal("ed25519"), t.Literal("rsa")]);

const sshKey = t.Object({
    id: t.String(),
    name: t.String(),
    description: t.Nullable(t.String()),
    publicKey: t.String(),
    fingerprint: t.String(),
    hasPrivateKey: t.Boolean(),
    shared: t.Boolean(),
    userId: t.String(),
    canManage: t.Boolean(),
    createdAt: t.Date(),
    updatedAt: t.Date(),
});

export const SshKeyModel = {
    sshKeyType,
    sshKey,
    params: t.Object({ id: t.String() }),
    createBody: t.Object({
        name: t.String({ minLength: 1, maxLength: 100 }),
        description: t.Optional(t.Nullable(t.String({ maxLength: 500 }))),
        type: t.Optional(sshKeyType),
        publicKey: t.Optional(t.String()),
        privateKey: t.Optional(t.String()),
        shared: t.Optional(t.Boolean()),
    }),
    updateBody: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
        description: t.Optional(t.Nullable(t.String({ maxLength: 500 }))),
        publicKey: t.Optional(t.String()),
        privateKey: t.Optional(t.String()),
        shared: t.Optional(t.Boolean()),
    }),
    sshKeyResponse: t.Object({ success: t.Boolean(), message: t.String(), data: sshKey }),
    listResponse: t.Object({ success: t.Boolean(), message: t.String(), data: t.Array(sshKey) }),
    deleteResponse: t.Object({ success: t.Boolean(), message: t.String() }),
} as const;

export type SshKeyModel = {
    [k in keyof typeof SshKeyModel]: UnwrapSchema<(typeof SshKeyModel)[k]>;
};
