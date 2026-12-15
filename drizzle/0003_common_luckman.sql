ALTER TABLE "local_project_snapshots" ADD COLUMN "meta_json" jsonb;--> statement-breakpoint
ALTER TABLE "local_project_snapshots" ADD COLUMN "versions_json" jsonb;--> statement-breakpoint
ALTER TABLE "local_project_snapshots" ADD COLUMN "uploads_json" jsonb;