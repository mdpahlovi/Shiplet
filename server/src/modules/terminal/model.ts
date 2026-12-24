import { t, type UnwrapSchema } from "elysia";

const shell = t.Union([t.Literal("auto"), t.Literal("/bin/bash"), t.Literal("/bin/sh")], {
    default: "auto",
});

const size = {
    cols: t.Numeric({ minimum: 1, maximum: 1000, default: 80 }),
    rows: t.Numeric({ minimum: 1, maximum: 1000, default: 24 }),
};

export const TerminalModel = {
    podQuery: t.Object({
        serviceId: t.Optional(t.String({ minLength: 1 })),
        podName: t.String({ minLength: 1 }),
        container: t.String({ minLength: 1 }),
        shell,
        ...size,
    }),
    serverQuery: t.Object({
        serverId: t.String({ minLength: 1 }),
        shell,
        ...size,
    }),
    message: t.Union([
        t.Object({
            type: t.Literal("input"),
            data: t.String(),
        }),
        t.Object({
            type: t.Literal("resize"),
            cols: t.Integer({ minimum: 1, maximum: 1000 }),
            rows: t.Integer({ minimum: 1, maximum: 1000 }),
        }),
        t.Object({
            type: t.Literal("ping"),
        }),
    ]),
} as const;

export type TerminalModel = {
    [k in keyof typeof TerminalModel]: UnwrapSchema<(typeof TerminalModel)[k]>;
};
