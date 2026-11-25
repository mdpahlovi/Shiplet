CREATE TYPE "public"."chart_source_type" AS ENUM('helm', 'oci');--> statement-breakpoint
CREATE TYPE "public"."database_engine" AS ENUM('postgresql', 'mysql', 'mongodb', 'redis');--> statement-breakpoint
ALTER TYPE "public"."service_kind" ADD VALUE 'database' BEFORE 'template';--> statement-breakpoint
CREATE TABLE "chart_source" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" chart_source_type DEFAULT 'helm' NOT NULL,
	"url" text NOT NULL,
	"username" text,
	"password" text,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "database" (
	"id" text PRIMARY KEY NOT NULL,
	"engine" "database_engine" NOT NULL,
	"service_id" text NOT NULL,
	CONSTRAINT "database_service_id_unique" UNIQUE("service_id")
);
--> statement-breakpoint
ALTER TABLE "service" DROP CONSTRAINT "service_project_workload_uq";--> statement-breakpoint
ALTER TABLE "service" DROP CONSTRAINT "service_project_id_project_id_fk";
--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "release_name" text NOT NULL;--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "chart_source_id" text;--> statement-breakpoint
ALTER TABLE "chart_source" ADD CONSTRAINT "chart_source_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_source" ADD CONSTRAINT "chart_source_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "database" ADD CONSTRAINT "database_service_id_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chartSource_organizationId_idx" ON "chart_source" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "service" ADD CONSTRAINT "service_chart_source_id_chart_source_id_fk" FOREIGN KEY ("chart_source_id") REFERENCES "public"."chart_source"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service" ADD CONSTRAINT "service_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "service_chartSourceId_idx" ON "service" USING btree ("chart_source_id");--> statement-breakpoint
ALTER TABLE "service" DROP COLUMN "workload_name";--> statement-breakpoint
ALTER TABLE "service" DROP COLUMN "workload_type";--> statement-breakpoint
ALTER TABLE "service" ADD CONSTRAINT "service_project_release_uq" UNIQUE("project_id","release_name");