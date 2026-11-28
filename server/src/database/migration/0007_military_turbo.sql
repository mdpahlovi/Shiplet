ALTER TABLE "database" ADD COLUMN "database" text;--> statement-breakpoint
ALTER TABLE "database" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "database" ADD COLUMN "password" text NOT NULL;--> statement-breakpoint
ALTER TABLE "database" ADD COLUMN "root_password" text;--> statement-breakpoint
ALTER TABLE "database" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "database" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;