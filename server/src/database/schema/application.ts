import { relations } from "drizzle-orm";
import { boolean, index, integer, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { gitProvider } from "./git-provider";
import { registry } from "./registry";
import { service } from "./service";

export const buildTool = pgEnum("build_tool", ["dockerfile", "railpack"]);

export const application = pgTable(
    "application",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => nanoid()),
        serviceId: text("service_id")
            .notNull()
            .unique()
            .references(() => service.id, { onDelete: "cascade" }),
        gitProviderId: text("git_provider_id")
            .notNull()
            .references(() => gitProvider.id, { onDelete: "restrict" }),
        registryId: text("registry_id")
            .notNull()
            .references(() => registry.id, { onDelete: "restrict" }),
        repository: text("repository").notNull(),
        branch: text("branch").notNull().default("main"),
        buildPath: text("build_path").notNull().default("/"),
        buildTool: buildTool("build_tool").notNull().default("railpack"),
        dockerfilePath: text("dockerfile_path").notNull().default("Dockerfile"),
        port: integer("port").notNull().default(3000),
        autoDeploy: boolean("auto_deploy").notNull().default(true),
        createdAt: timestamp("created_at").notNull().defaultNow(),
        updatedAt: timestamp("updated_at")
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [index("application_gitProviderId_idx").on(table.gitProviderId), index("application_registryId_idx").on(table.registryId)],
);

export const applicationRelations = relations(application, ({ one }) => ({
    service: one(service, {
        fields: [application.serviceId],
        references: [service.id],
    }),
    gitProvider: one(gitProvider, {
        fields: [application.gitProviderId],
        references: [gitProvider.id],
    }),
    registry: one(registry, {
        fields: [application.registryId],
        references: [registry.id],
    }),
}));
