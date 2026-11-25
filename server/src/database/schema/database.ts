import { relations } from "drizzle-orm";
import { pgEnum, pgTable, text } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { service } from "./service";

export const databaseEngine = pgEnum("database_engine", ["postgresql", "mysql", "mongodb", "redis"]);

export const database = pgTable("database", {
    id: text("id")
        .notNull()
        .primaryKey()
        .$defaultFn(() => nanoid()),
    engine: databaseEngine("engine").notNull(),
    serviceId: text("service_id")
        .notNull()
        .unique()
        .references(() => service.id, { onDelete: "cascade" }),
});

export const databaseRelations = relations(database, ({ one }) => ({
    service: one(service, {
        fields: [database.serviceId],
        references: [service.id],
    }),
}));
