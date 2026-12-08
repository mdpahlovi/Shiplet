import { relations } from "drizzle-orm";
import { boolean, index, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { organization, user } from "./auth";

export const s3BackupProvider = pgEnum("s3_backup_provider", ["s3", "r2", "b2", "minio", "custom"]);

export const s3Backup = pgTable(
    "s3_backup",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => nanoid()),
        name: text("name").notNull(),
        description: text("description"),
        provider: s3BackupProvider("provider").notNull().default("s3"),
        bucket: text("bucket").notNull(),
        region: text("region").notNull().default("us-east-1"),
        endpoint: text("endpoint").notNull(),
        accessKeyId: text("access_key_id").notNull(),
        secretAccessKey: text("secret_access_key").notNull(),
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
    (table) => [index("s3_backup_organizationId_idx").on(table.organizationId)],
);

export const s3BackupRelations = relations(s3Backup, ({ one }) => ({
    organization: one(organization, {
        fields: [s3Backup.organizationId],
        references: [organization.id],
    }),
    user: one(user, {
        fields: [s3Backup.userId],
        references: [user.id],
    }),
}));
