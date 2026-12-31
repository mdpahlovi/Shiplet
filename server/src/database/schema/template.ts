import { relations } from "drizzle-orm";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { service } from "./service";

export const template = pgTable("template", {
    id: text("id")
        .notNull()
        .primaryKey()
        .$defaultFn(() => nanoid()),
    serviceId: text("service_id")
        .notNull()
        .unique()
        .references(() => service.id, { onDelete: "cascade" }),
    chart: text("chart").notNull(),
    values: text("values").notNull().default(""),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at")
        .notNull()
        .defaultNow()
        .$onUpdate(() => new Date()),
});

export const templateRelations = relations(template, ({ one }) => ({
    service: one(service, {
        fields: [template.serviceId],
        references: [service.id],
    }),
}));
