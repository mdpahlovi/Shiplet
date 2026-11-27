import { relations } from "drizzle-orm";
import { index, pgEnum, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { organization, user } from "./auth";
import { service } from "./service";

// created: Shiplet created the namespace. imported: it already existed and was adopted.
export const projectOrigin = pgEnum("project_origin", ["created", "imported"]);

export const project = pgTable(
    "project",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => nanoid()),
        name: text("name").notNull(),
        description: text("description").notNull().default(""),
        namespace: text("namespace").notNull(),
        origin: projectOrigin("origin").notNull().default("created"),
        organizationId: text("organization_id")
            .notNull()
            .references(() => organization.id, { onDelete: "restrict" }),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "restrict" }),
        createdAt: timestamp("created_at").notNull().defaultNow(),
        updatedAt: timestamp("updated_at")
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [uniqueIndex("project_namespace_uidx").on(table.namespace), index("project_organizationId_idx").on(table.organizationId)],
);

export const projectRelations = relations(project, ({ one, many }) => ({
    organization: one(organization, {
        fields: [project.organizationId],
        references: [organization.id],
    }),
    user: one(user, {
        fields: [project.userId],
        references: [user.id],
    }),
    services: many(service),
}));
