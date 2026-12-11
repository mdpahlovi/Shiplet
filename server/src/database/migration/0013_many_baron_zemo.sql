ALTER TABLE "database" ADD COLUMN "backup_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "database" ADD COLUMN "backup_cron" text DEFAULT '0 0 * * *' NOT NULL;--> statement-breakpoint
ALTER TABLE "database" ADD COLUMN "backup_retention" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "database" ADD COLUMN "s3_backup_id" text;--> statement-breakpoint
ALTER TABLE "database" ADD CONSTRAINT "database_s3_backup_id_s3_backup_id_fk" FOREIGN KEY ("s3_backup_id") REFERENCES "public"."s3_backup"("id") ON DELETE restrict ON UPDATE no action;