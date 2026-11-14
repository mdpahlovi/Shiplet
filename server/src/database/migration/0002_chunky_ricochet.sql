CREATE TYPE "public"."git_provider_type" AS ENUM('github', 'gitlab');--> statement-breakpoint
CREATE TYPE "public"."registry_type" AS ENUM('dockerhub', 'ghcr', 'gitlab', 'custom');--> statement-breakpoint
CREATE TABLE "git_provider" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" "git_provider_type" DEFAULT 'github' NOT NULL,
	"shared" boolean DEFAULT false NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "github" (
	"id" text PRIMARY KEY NOT NULL,
	"app_name" text,
	"app_slug" text,
	"app_id" integer,
	"client_id" text,
	"client_secret" text,
	"installation_id" text,
	"private_key" text,
	"webhook_secret" text,
	"url" text DEFAULT 'https://github.com' NOT NULL,
	"git_provider_id" text NOT NULL,
	CONSTRAINT "github_git_provider_id_unique" UNIQUE("git_provider_id")
);
--> statement-breakpoint
CREATE TABLE "gitlab" (
	"id" text PRIMARY KEY NOT NULL,
	"url" text DEFAULT 'https://gitlab.com' NOT NULL,
	"internal_url" text,
	"application_id" text,
	"redirect_uri" text,
	"secret" text,
	"access_token" text,
	"refresh_token" text,
	"webhook_secret" text,
	"group_name" text,
	"expires_at" integer,
	"git_provider_id" text NOT NULL,
	CONSTRAINT "gitlab_git_provider_id_unique" UNIQUE("git_provider_id")
);
--> statement-breakpoint
CREATE TABLE "registry" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" "registry_type" DEFAULT 'custom' NOT NULL,
	"url" text NOT NULL,
	"username" text NOT NULL,
	"password" text NOT NULL,
	"image_prefix" text,
	"shared" boolean DEFAULT false NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "git_provider" ADD CONSTRAINT "git_provider_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "git_provider" ADD CONSTRAINT "git_provider_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github" ADD CONSTRAINT "github_git_provider_id_git_provider_id_fk" FOREIGN KEY ("git_provider_id") REFERENCES "public"."git_provider"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gitlab" ADD CONSTRAINT "gitlab_git_provider_id_git_provider_id_fk" FOREIGN KEY ("git_provider_id") REFERENCES "public"."git_provider"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registry" ADD CONSTRAINT "registry_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registry" ADD CONSTRAINT "registry_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "git_provider_organizationId_idx" ON "git_provider" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "registry_organizationId_idx" ON "registry" USING btree ("organization_id");