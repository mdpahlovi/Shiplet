ALTER TABLE "application" DROP CONSTRAINT "application_registry_id_registry_id_fk";
--> statement-breakpoint
DROP INDEX "application_registryId_idx";--> statement-breakpoint
ALTER TABLE "application" DROP COLUMN "registry_id";