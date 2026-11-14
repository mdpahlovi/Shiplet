import { relations } from "drizzle-orm";
import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { gitProvider } from "./git-provider";

export const github = pgTable("github", {
    id: text("id")
        .notNull()
        .primaryKey()
        .$defaultFn(() => nanoid()),
    appName: text("app_name"),
    appSlug: text("app_slug"),
    appId: integer("app_id"),
    clientId: text("client_id"),
    clientSecret: text("client_secret"),
    installationId: text("installation_id"),
    privateKey: text("private_key"),
    webhookSecret: text("webhook_secret"),
    url: text("url").default("https://github.com").notNull(),
    gitProviderId: text("git_provider_id")
        .notNull()
        .unique()
        .references(() => gitProvider.id, { onDelete: "cascade" }),
});

export const githubProviderRelations = relations(github, ({ one }) => ({
    gitProvider: one(gitProvider, {
        fields: [github.gitProviderId],
        references: [gitProvider.id],
    }),
}));
