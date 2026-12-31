CREATE TABLE "template" (
	"id" text PRIMARY KEY NOT NULL,
	"service_id" text NOT NULL,
	"chart" text NOT NULL,
	"values" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "template_service_id_unique" UNIQUE("service_id")
);
--> statement-breakpoint
ALTER TABLE "chart_source" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "chart_source" CASCADE;--> statement-breakpoint
ALTER TABLE "service" DROP CONSTRAINT "service_chart_source_id_chart_source_id_fk";
--> statement-breakpoint
DROP INDEX "service_chartSourceId_idx";--> statement-breakpoint
ALTER TABLE "template" ADD CONSTRAINT "template_service_id_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service" DROP COLUMN "chart_source_id";--> statement-breakpoint
DROP TYPE "public"."chart_source_type";