import { relations } from "drizzle-orm";
import { index, pgEnum, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { user } from "./auth";
import { project } from "./project";

// Live state (status, replicas, resources, pods) is read from Kubernetes, not stored here.

export const serviceKind = pgEnum("service_kind", ["application", "template"]);
export const serviceOrigin = pgEnum("service_origin", ["created", "imported"]);

export const service = pgTable(
    "service",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => nanoid()),
        name: text("name").notNull(),
        description: text("description").notNull().default(""),
        kind: serviceKind("kind").notNull().default("application"),
        // Kubernetes resource name (DNS-1123). Immutable after creation.
        workloadName: text("workload_name").notNull(),
        workloadType: text("workload_type").notNull(),
        origin: serviceOrigin("origin").notNull().default("created"),
        projectId: text("project_id")
            .notNull()
            .references(() => project.id, { onDelete: "cascade" }),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "restrict" }),
        createdAt: timestamp("created_at").notNull().defaultNow(),
        updatedAt: timestamp("updated_at")
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [
        unique("service_project_workload_uq").on(table.projectId, table.workloadName),
        index("service_projectId_idx").on(table.projectId),
    ],
);

export const serviceRelations = relations(service, ({ one }) => ({
    project: one(project, {
        fields: [service.projectId],
        references: [project.id],
    }),
    user: one(user, {
        fields: [service.userId],
        references: [user.id],
    }),
}));
