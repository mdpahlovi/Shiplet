import { relations } from "drizzle-orm";
import { index, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { customAlphabet } from "nanoid";
import { application } from "./application";

const createDeploymentId = customAlphabet("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz");

export const deploymentStatus = pgEnum("deployment_status", ["running", "done", "error", "cancelled"]);
export const deploymentTrigger = pgEnum("deployment_trigger", ["manual", "webhook"]);

export const deployment = pgTable(
    "deployment",
    {
        id: text("id")
            .notNull()
            .primaryKey()
            .$defaultFn(() => createDeploymentId()),
        applicationId: text("application_id")
            .notNull()
            .references(() => application.id, { onDelete: "cascade" }),
        title: text("title").notNull(), // commit message
        repository: text("repository").notNull(),
        branch: text("branch").notNull(),
        commit: text("commit").notNull(),
        jobName: text("job_name"),
        logs: text("logs"),
        status: deploymentStatus("status").notNull().default("running"),
        trigger: deploymentTrigger("trigger").notNull().default("manual"),
        startedAt: timestamp("started_at").notNull().defaultNow(),
        finishedAt: timestamp("finished_at"),
        createdAt: timestamp("created_at").notNull().defaultNow(),
    },
    (table) => [index("deployment_applicationId_idx").on(table.applicationId)],
);

export const deploymentRelations = relations(deployment, ({ one }) => ({
    application: one(application, {
        fields: [deployment.applicationId],
        references: [application.id],
    }),
}));
