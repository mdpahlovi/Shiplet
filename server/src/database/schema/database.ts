import { relations } from "drizzle-orm";
import { boolean, integer, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { s3Backup } from "./s3-backup";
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
    backupEnabled: boolean("backup_enabled").notNull().default(false),
    backupCron: text("backup_cron").notNull().default("0 0 * * *"),
    backupRetention: integer("backup_retention").notNull().default(7),
    s3BackupId: text("s3_backup_id").references(() => s3Backup.id, { onDelete: "restrict" }),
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
    s3Backup: one(s3Backup, {
        fields: [database.s3BackupId],
        references: [s3Backup.id],
    }),
}));
