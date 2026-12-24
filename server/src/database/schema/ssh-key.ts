import { relations } from "drizzle-orm";
import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { organization, user } from "./auth";
import { server } from "./server";

export const sshKey = pgTable(
    "ssh_key",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => nanoid()),
        name: text("name").notNull(),
        description: text("description"),
        publicKey: text("public_key").notNull(),
        privateKey: text("private_key").notNull(),
        fingerprint: text("fingerprint").notNull(),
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
    (table) => [index("ssh_key_organizationId_idx").on(table.organizationId)],
);

export const sshKeyRelations = relations(sshKey, ({ one, many }) => ({
    organization: one(organization, {
        fields: [sshKey.organizationId],
        references: [organization.id],
    }),
    user: one(user, {
        fields: [sshKey.userId],
        references: [user.id],
    }),
    servers: many(server),
}));
