import { relations } from "drizzle-orm";
import { boolean, index, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { organization, user } from "./auth";
import { github } from "./github";
import { gitlab } from "./gitlab";

export const gitProviderType = pgEnum("git_provider_type", ["github", "gitlab"]);

export const gitProvider = pgTable(
    "git_provider",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => nanoid()),
        name: text("name").notNull(),
        type: gitProviderType("type").notNull().default("github"),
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
    (table) => [index("git_provider_organizationId_idx").on(table.organizationId)],
);

export const gitProviderRelations = relations(gitProvider, ({ one }) => ({
    github: one(github, {
        fields: [gitProvider.id],
        references: [github.gitProviderId],
    }),
    gitlab: one(gitlab, {
        fields: [gitProvider.id],
        references: [gitlab.gitProviderId],
    }),
    organization: one(organization, {
        fields: [gitProvider.organizationId],
        references: [organization.id],
    }),
    user: one(user, {
        fields: [gitProvider.userId],
        references: [user.id],
    }),
}));
