import { relations } from "drizzle-orm";
import { boolean, index, integer, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { organization, user } from "./auth";
import { sshKey } from "./ssh-key";

export const serverAuthType = pgEnum("server_auth_type", ["ssh_key", "password"]);

export const server = pgTable(
    "server",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => nanoid()),
        name: text("name").notNull(),
        description: text("description"),
        host: text("host").notNull(),
        port: integer("port").notNull().default(22),
        username: text("username").notNull().default("root"),
        authType: serverAuthType("auth_type").notNull().default("ssh_key"),
        sshKeyId: text("ssh_key_id").references(() => sshKey.id, { onDelete: "set null" }),
        password: text("password"),
        shared: boolean("shared").notNull().default(false),
        organizationId: text("organization_id")
            .notNull()
            .references(() => organization.id, { onDelete: "cascade" }),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "cascade" }),
        createdAt: timestamp("created_at").notNull().defaultNow(),
        updatedAt: timestamp("updated_at")
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [index("server_organizationId_idx").on(table.organizationId), index("server_sshKeyId_idx").on(table.sshKeyId)],
);

export const serverRelations = relations(server, ({ one }) => ({
    organization: one(organization, {
        fields: [server.organizationId],
        references: [organization.id],
    }),
    user: one(user, {
        fields: [server.userId],
        references: [user.id],
    }),
    sshKey: one(sshKey, {
        fields: [server.sshKeyId],
        references: [sshKey.id],
    }),
}));
