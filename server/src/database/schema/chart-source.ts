import { relations } from "drizzle-orm";
import { index, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { organization, user } from "./auth";
import { service } from "./service";

export const chartSourceType = pgEnum("chart_source_type", ["helm", "oci"]);

export const chartSource = pgTable(
    "chart_source",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => nanoid()),
        name: text("name").notNull(),
        type: chartSourceType("type").notNull().default("helm"),
        url: text("url").notNull(),
        username: text("username"),
        password: text("password"),
        organizationId: text("organization_id")
            .notNull()
            .references(() => organization.id, { onDelete: "cascade" }),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "restrict" }),
        createdAt: timestamp("created_at").notNull().defaultNow(),
        updatedAt: timestamp("updated_at")
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [index("chartSource_organizationId_idx").on(table.organizationId)],
);

export const chartSourceRelations = relations(chartSource, ({ one, many }) => ({
    organization: one(organization, {
        fields: [chartSource.organizationId],
        references: [organization.id],
    }),
    user: one(user, {
        fields: [chartSource.userId],
        references: [user.id],
    }),
    services: many(service),
}));
