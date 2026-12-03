CREATE TYPE "public"."build_tool" AS ENUM('dockerfile', 'railpack');--> statement-breakpoint
CREATE TYPE "public"."deployment_status" AS ENUM('running', 'done', 'error', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."deployment_trigger" AS ENUM('manual', 'webhook');--> statement-breakpoint
CREATE TABLE "application" (
	"id" text PRIMARY KEY NOT NULL,
	"service_id" text NOT NULL,
	"git_provider_id" text NOT NULL,
	"registry_id" text NOT NULL,
	"repository" text NOT NULL,
	"branch" text DEFAULT 'main' NOT NULL,
	"build_path" text DEFAULT '/' NOT NULL,
	"build_tool" "build_tool" DEFAULT 'railpack' NOT NULL,
	"dockerfile_path" text DEFAULT 'Dockerfile' NOT NULL,
	"port" integer DEFAULT 3000 NOT NULL,
	"auto_deploy" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "application_service_id_unique" UNIQUE("service_id")
);
--> statement-breakpoint
CREATE TABLE "deployment" (
	"id" text PRIMARY KEY NOT NULL,
	"application_id" text NOT NULL,
	"title" text NOT NULL,
	"repository" text NOT NULL,
	"branch" text NOT NULL,
	"commit" text NOT NULL,
	"status" "deployment_status" DEFAULT 'running' NOT NULL,
	"trigger" "deployment_trigger" DEFAULT 'manual' NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "application" ADD CONSTRAINT "application_service_id_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application" ADD CONSTRAINT "application_git_provider_id_git_provider_id_fk" FOREIGN KEY ("git_provider_id") REFERENCES "public"."git_provider"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application" ADD CONSTRAINT "application_registry_id_registry_id_fk" FOREIGN KEY ("registry_id") REFERENCES "public"."registry"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deployment" ADD CONSTRAINT "deployment_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_gitProviderId_idx" ON "application" USING btree ("git_provider_id");--> statement-breakpoint
CREATE INDEX "application_registryId_idx" ON "application" USING btree ("registry_id");--> statement-breakpoint
CREATE INDEX "deployment_applicationId_idx" ON "deployment" USING btree ("application_id");