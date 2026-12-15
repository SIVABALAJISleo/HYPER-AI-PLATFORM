CREATE TABLE "security_memories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"vcaas_project_id" text,
	"rule" text NOT NULL,
	"file_pattern" text DEFAULT '*' NOT NULL,
	"status" text DEFAULT 'accepted-risk' NOT NULL,
	"note" text NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "security_sweeps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"vcaas_project_id" text NOT NULL,
	"scan_type" text DEFAULT 'scheduled-deep' NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"score" integer DEFAULT 100 NOT NULL,
	"critical_count" integer DEFAULT 0 NOT NULL,
	"warning_count" integer DEFAULT 0 NOT NULL,
	"pii_count" integer DEFAULT 0 NOT NULL,
	"credits_charged" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"findings_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary" text,
	"triggered_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_presence" ADD COLUMN "active_file" text;--> statement-breakpoint
ALTER TABLE "project_presence" ADD COLUMN "cursor_line" integer;--> statement-breakpoint
ALTER TABLE "project_presence" ADD COLUMN "cursor_column" integer;--> statement-breakpoint
ALTER TABLE "project_presence" ADD COLUMN "selection_end_line" integer;--> statement-breakpoint
ALTER TABLE "project_presence" ADD COLUMN "selection_end_column" integer;--> statement-breakpoint
ALTER TABLE "project_presence" ADD COLUMN "cursor_color" text DEFAULT '#2563eb' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_projects" ADD COLUMN "visibility" text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_projects" ADD COLUMN "security_review_priority" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_projects" ADD COLUMN "last_security_score" integer;--> statement-breakpoint
ALTER TABLE "user_projects" ADD COLUMN "last_security_scan_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_quotas" ADD COLUMN "rollover_credits_balance" numeric(12, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_quotas" ADD COLUMN "monthly_credits_grant" numeric(12, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_quotas" ADD COLUMN "plan" text DEFAULT 'free' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_quotas" ADD COLUMN "billing_cycle_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "sso_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "sso_domain" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "sso_entity_id" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "sso_sso_url" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "sso_certificate_pem" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "scim_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "scim_token_hash" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "internal_publish_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "security_scan_schedule" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "last_security_sweep_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "security_memories" ADD CONSTRAINT "security_memories_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_memories" ADD CONSTRAINT "security_memories_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_sweeps" ADD CONSTRAINT "security_sweeps_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_sweeps" ADD CONSTRAINT "security_sweeps_triggered_by_user_id_user_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "security_memories_ws_idx" ON "security_memories" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "security_memories_proj_idx" ON "security_memories" USING btree ("vcaas_project_id");--> statement-breakpoint
CREATE INDEX "security_sweeps_ws_created_idx" ON "security_sweeps" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "security_sweeps_proj_created_idx" ON "security_sweeps" USING btree ("vcaas_project_id","created_at");