import { relations } from "drizzle-orm";
import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { gitProvider } from "./git-provider";

export const gitlab = pgTable("gitlab", {
    id: text("id")
        .notNull()
        .primaryKey()
        .$defaultFn(() => nanoid()),
    url: text("url").default("https://gitlab.com").notNull(),
    internalUrl: text("internal_url"),
    applicationId: text("application_id"),
    redirectUri: text("redirect_uri"),
    secret: text("secret"),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    webhookSecret: text("webhook_secret"),
    groupName: text("group_name"),
    expiresAt: integer("expires_at"),
    gitProviderId: text("git_provider_id")
        .notNull()
        .unique()
        .references(() => gitProvider.id, { onDelete: "cascade" }),
});

export const gitlabProviderRelations = relations(gitlab, ({ one }) => ({
    gitProvider: one(gitProvider, {
        fields: [gitlab.gitProviderId],
        references: [gitProvider.id],
    }),
}));
