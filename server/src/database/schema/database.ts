import { relations } from "drizzle-orm";
import { pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { service } from "./service";

export const databaseEngine = pgEnum("database_engine", ["postgresql", "mysql", "mongodb", "redis"]);

export const database = pgTable("database", {
    id: text("id")
        .notNull()
        .primaryKey()
        .$defaultFn(() => nanoid()),
    serviceId: text("service_id")
        .notNull()
        .unique()
        .references(() => service.id, { onDelete: "cascade" }),
    engine: databaseEngine("engine").notNull(),
    database: text("database"), // null for redis
    username: text("username"), // null for redis
    password: text("password").notNull(), // encrypted (lib/crypto)
    rootPassword: text("root_password"), // encrypted, null for redis
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at")
        .notNull()
        .defaultNow()
        .$onUpdate(() => new Date()),
});

export const databaseRelations = relations(database, ({ one }) => ({
    service: one(service, {
        fields: [database.serviceId],
        references: [service.id],
    }),
}));
