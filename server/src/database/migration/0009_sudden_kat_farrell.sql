ALTER TABLE "deployment" ADD COLUMN IF NOT EXISTS "job_name" text;--> statement-breakpoint
ALTER TABLE "deployment" ADD COLUMN IF NOT EXISTS "logs" text;