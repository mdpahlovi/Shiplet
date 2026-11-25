import { relations } from "drizzle-orm";
import { index, pgEnum, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { user } from "./auth";
import { chartSource } from "./chart-source";
import { project } from "./project";

// Live state (status, replicas, resources, pods) is read from Kubernetes, not stored here.

export const serviceKind = pgEnum("service_kind", ["application", "database", "template"]);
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
        origin: serviceOrigin("origin").notNull().default("created"),
        // HelmRelease metadata.name (DNS-1123). Immutable after creation.
        releaseName: text("release_name").notNull(),
        chartSourceId: text("chart_source_id").references(() => chartSource.id, { onDelete: "restrict" }),
        projectId: text("project_id")
            .notNull()
            // restrict: remove cluster resources first so workloads are never orphaned.
            .references(() => project.id, { onDelete: "restrict" }),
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
        unique("service_project_release_uq").on(table.projectId, table.releaseName),
        index("service_chartSourceId_idx").on(table.chartSourceId),
        index("service_projectId_idx").on(table.projectId),
    ],
);

export const serviceRelations = relations(service, ({ one }) => ({
    chartSource: one(chartSource, {
        fields: [service.chartSourceId],
        references: [chartSource.id],
    }),
    project: one(project, {
        fields: [service.projectId],
        references: [project.id],
    }),
    user: one(user, {
        fields: [service.userId],
        references: [user.id],
    }),
}));
