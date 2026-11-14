import { relations } from "drizzle-orm";
import { boolean, index, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { organization, user } from "./auth";

export const registryType = pgEnum("registry_type", ["dockerhub", "ghcr", "gitlab", "custom"]);

export const registry = pgTable(
    "registry",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => nanoid()),
        name: text("name").notNull(),
        type: registryType("type").notNull().default("custom"),
        url: text("url").notNull(),
        username: text("username").notNull(),
        password: text("password").notNull(),
        imagePrefix: text("image_prefix"),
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
    (table) => [index("registry_organizationId_idx").on(table.organizationId)],
);

export const registryRelations = relations(registry, ({ one }) => ({
    organization: one(organization, {
        fields: [registry.organizationId],
        references: [organization.id],
    }),
    user: one(user, {
        fields: [registry.userId],
        references: [user.id],
    }),
}));
