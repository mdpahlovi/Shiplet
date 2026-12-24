ALTER TABLE "application" ALTER COLUMN "dockerfile_path" SET DEFAULT '/Dockerfile';--> statement-breakpoint
DELETE FROM "ssh_key" WHERE "private_key" IS NULL;--> statement-breakpoint
ALTER TABLE "ssh_key" ALTER COLUMN "private_key" SET NOT NULL;