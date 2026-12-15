CREATE TABLE "enterprise_cloud_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"organization_id" uuid,
	"cloud_provider" text DEFAULT 'hyper-managed' NOT NULL,
	"deploy_mode" text DEFAULT 'managed' NOT NULL,
	"region" text DEFAULT 'us-east-1' NOT NULL,
	"vpc_or_vnet_id" text,
	"subnet_ids_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cidr_allowlist_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"private_endpoint_url" text,
	"byoc_runner_webhook_url" text,
	"byoc_webhook_secret_enc" text,
	"kms_provider" text DEFAULT 'platform-default' NOT NULL,
	"kms_key_identifier" text,
	"iam_role_or_tenant_id" text,
	"kms_key_status" text DEFAULT 'unverified' NOT NULL,
	"kms_key_digest" text,
	"envelope_test_ok" boolean DEFAULT false NOT NULL,
	"last_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"owner_user_id" text NOT NULL,
	"plan" text DEFAULT 'enterprise' NOT NULL,
	"block_public_publish_on_pii" boolean DEFAULT true NOT NULL,
	"block_public_publish_on_critical" boolean DEFAULT true NOT NULL,
	"require_approval_for_public_publish" boolean DEFAULT false NOT NULL,
	"require_approval_for_byoc_deploy" boolean DEFAULT false NOT NULL,
	"enforce_sso_across_org" boolean DEFAULT false NOT NULL,
	"default_data_residency" text DEFAULT 'global' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "project_collab_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vcaas_project_id" text NOT NULL,
	"path" text NOT NULL,
	"content" text NOT NULL,
	"author_user_id" text NOT NULL,
	"author_tab_id" text,
	"author_name" text NOT NULL,
	"saved_revision" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publish_approval_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"workspace_id" uuid NOT NULL,
	"vcaas_project_id" text NOT NULL,
	"requested_by_user_id" text NOT NULL,
	"request_type" text DEFAULT 'public-publish' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text NOT NULL,
	"findings_count" integer DEFAULT 0 NOT NULL,
	"pii_count" integer DEFAULT 0 NOT NULL,
	"critical_count" integer DEFAULT 0 NOT NULL,
	"findings_snapshot_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reviewed_by_user_id" text,
	"review_note" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scim_group_role_mappings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"external_group_id" text NOT NULL,
	"display_name" text NOT NULL,
	"mapped_role" text DEFAULT 'editor' NOT NULL,
	"member_user_ids_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "security_integrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"organization_id" uuid,
	"vendor" text NOT NULL,
	"auth_mode" text DEFAULT 'oauth2' NOT NULL,
	"api_endpoint" text,
	"oauth_token_url" text,
	"client_id" text,
	"secret_enc" text,
	"external_tenant_or_repo_id" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_sync_status" text DEFAULT 'never' NOT NULL,
	"last_sync_at" timestamp with time zone,
	"last_findings_count" integer DEFAULT 0 NOT NULL,
	"last_summary_json" jsonb,
	"compliance_artifacts_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "siem_streams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"workspace_id" uuid,
	"name" text NOT NULL,
	"destination" text DEFAULT 'aws-s3' NOT NULL,
	"endpoint_url" text NOT NULL,
	"auth_header_enc" text,
	"signing_secret_enc" text,
	"format" text DEFAULT 'ocsf-1.1' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"events_delivered" integer DEFAULT 0 NOT NULL,
	"last_delivered_at" timestamp with time zone,
	"last_status_code" integer,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_presence" ADD COLUMN "active_tab_id" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "sso_protocol" text DEFAULT 'saml' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "oidc_client_id" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "oidc_client_secret_enc" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "oidc_issuer_url" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "oidc_auth_url" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "oidc_token_url" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "oidc_user_info_url" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "oidc_scopes" text DEFAULT 'openid profile email groups' NOT NULL;--> statement-breakpoint
ALTER TABLE "enterprise_cloud_profiles" ADD CONSTRAINT "enterprise_cloud_profiles_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enterprise_cloud_profiles" ADD CONSTRAINT "enterprise_cloud_profiles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_collab_drafts" ADD CONSTRAINT "project_collab_drafts_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publish_approval_requests" ADD CONSTRAINT "publish_approval_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publish_approval_requests" ADD CONSTRAINT "publish_approval_requests_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publish_approval_requests" ADD CONSTRAINT "publish_approval_requests_requested_by_user_id_user_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publish_approval_requests" ADD CONSTRAINT "publish_approval_requests_reviewed_by_user_id_user_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scim_group_role_mappings" ADD CONSTRAINT "scim_group_role_mappings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_integrations" ADD CONSTRAINT "security_integrations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_integrations" ADD CONSTRAINT "security_integrations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "siem_streams" ADD CONSTRAINT "siem_streams_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "siem_streams" ADD CONSTRAINT "siem_streams_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "enterprise_cloud_profiles_ws_uidx" ON "enterprise_cloud_profiles" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_members_org_user_uidx" ON "organization_members" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "organization_members_user_idx" ON "organization_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "organizations_owner_idx" ON "organizations" USING btree ("owner_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_collab_drafts_proj_path_uidx" ON "project_collab_drafts" USING btree ("vcaas_project_id","path");--> statement-breakpoint
CREATE INDEX "project_collab_drafts_proj_idx" ON "project_collab_drafts" USING btree ("vcaas_project_id");--> statement-breakpoint
CREATE INDEX "publish_approvals_ws_status_idx" ON "publish_approval_requests" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "publish_approvals_org_status_idx" ON "publish_approval_requests" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "publish_approvals_proj_idx" ON "publish_approval_requests" USING btree ("vcaas_project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scim_group_role_mappings_ws_ext_uidx" ON "scim_group_role_mappings" USING btree ("workspace_id","external_group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "security_integrations_ws_vendor_uidx" ON "security_integrations" USING btree ("workspace_id","vendor");--> statement-breakpoint
CREATE INDEX "siem_streams_org_idx" ON "siem_streams" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "siem_streams_ws_idx" ON "siem_streams" USING btree ("workspace_id");--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspaces_org_idx" ON "workspaces" USING btree ("organization_id");