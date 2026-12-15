import { sql } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";

const GLOBAL_ENSURED_KEY = "__hyper_enterprise_schema_ensured__";
const GLOBAL_PROMISE_KEY = "__hyper_enterprise_schema_promise__";

/**
 * Ensures enterprise governance, SSO/SCIM, multiplayer cursor, security memory,
 * and billing rollover columns/tables exist idempotently without requiring a separate manual push first.
 */
export async function ensureEnterpriseSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;

  const g = globalThis as unknown as Record<string, unknown>;
  if (g[GLOBAL_ENSURED_KEY] === true) return;
  if (g[GLOBAL_PROMISE_KEY]) {
    await (g[GLOBAL_PROMISE_KEY] as Promise<void>);
    return;
  }

  const promise = (async () => {
    const db = getDb();
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS organizations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        slug text NOT NULL UNIQUE,
        owner_user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        plan text NOT NULL DEFAULT 'enterprise',
        block_public_publish_on_pii boolean NOT NULL DEFAULT true,
        block_public_publish_on_critical boolean NOT NULL DEFAULT true,
        require_approval_for_public_publish boolean NOT NULL DEFAULT false,
        require_approval_for_byoc_deploy boolean NOT NULL DEFAULT false,
        enforce_sso_across_org boolean NOT NULL DEFAULT false,
        default_data_residency text NOT NULL DEFAULT 'global',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS organizations_owner_idx ON organizations(owner_user_id);
      CREATE TABLE IF NOT EXISTS organization_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        role text NOT NULL DEFAULT 'member',
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS organization_members_org_user_uidx ON organization_members(organization_id, user_id);
      CREATE INDEX IF NOT EXISTS organization_members_user_idx ON organization_members(user_id);
    `);
    await db.execute(sql`
      ALTER TABLE workspaces
        ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS sso_enabled boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS sso_protocol text NOT NULL DEFAULT 'saml',
        ADD COLUMN IF NOT EXISTS sso_domain text,
        ADD COLUMN IF NOT EXISTS sso_entity_id text,
        ADD COLUMN IF NOT EXISTS sso_sso_url text,
        ADD COLUMN IF NOT EXISTS sso_certificate_pem text,
        ADD COLUMN IF NOT EXISTS oidc_client_id text,
        ADD COLUMN IF NOT EXISTS oidc_client_secret_enc text,
        ADD COLUMN IF NOT EXISTS oidc_issuer_url text,
        ADD COLUMN IF NOT EXISTS oidc_auth_url text,
        ADD COLUMN IF NOT EXISTS oidc_token_url text,
        ADD COLUMN IF NOT EXISTS oidc_user_info_url text,
        ADD COLUMN IF NOT EXISTS oidc_scopes text NOT NULL DEFAULT 'openid profile email groups',
        ADD COLUMN IF NOT EXISTS scim_enabled boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS scim_token_hash text,
        ADD COLUMN IF NOT EXISTS internal_publish_only boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS security_scan_schedule text NOT NULL DEFAULT 'manual',
        ADD COLUMN IF NOT EXISTS last_security_sweep_at timestamptz;
      CREATE INDEX IF NOT EXISTS workspaces_org_idx ON workspaces(organization_id);
    `);
    await db.execute(sql`
      ALTER TABLE user_projects
        ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public',
        ADD COLUMN IF NOT EXISTS security_review_priority text NOT NULL DEFAULT 'standard',
        ADD COLUMN IF NOT EXISTS last_security_score integer,
        ADD COLUMN IF NOT EXISTS last_security_scan_at timestamptz;
    `);
    await db.execute(sql`
      ALTER TABLE project_presence
        ADD COLUMN IF NOT EXISTS active_tab_id text,
        ADD COLUMN IF NOT EXISTS active_file text,
        ADD COLUMN IF NOT EXISTS cursor_line integer,
        ADD COLUMN IF NOT EXISTS cursor_column integer,
        ADD COLUMN IF NOT EXISTS selection_end_line integer,
        ADD COLUMN IF NOT EXISTS selection_end_column integer,
        ADD COLUMN IF NOT EXISTS cursor_color text NOT NULL DEFAULT '#2563eb';
    `);
    await db.execute(sql`
      ALTER TABLE user_quotas
        ADD COLUMN IF NOT EXISTS rollover_credits_balance numeric(12, 2) NOT NULL DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS monthly_credits_grant numeric(12, 2) NOT NULL DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'free',
        ADD COLUMN IF NOT EXISTS billing_cycle_start timestamptz;
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS security_memories (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        vcaas_project_id text,
        rule text NOT NULL,
        file_pattern text NOT NULL DEFAULT '*',
        status text NOT NULL DEFAULT 'accepted-risk',
        note text NOT NULL,
        created_by_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS security_memories_ws_idx ON security_memories(workspace_id);
      CREATE INDEX IF NOT EXISTS security_memories_proj_idx ON security_memories(vcaas_project_id);
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS security_sweeps (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        vcaas_project_id text NOT NULL,
        scan_type text NOT NULL DEFAULT 'scheduled-deep',
        status text NOT NULL DEFAULT 'completed',
        score integer NOT NULL DEFAULT 100,
        critical_count integer NOT NULL DEFAULT 0,
        warning_count integer NOT NULL DEFAULT 0,
        pii_count integer NOT NULL DEFAULT 0,
        credits_charged numeric(12, 2) NOT NULL DEFAULT 0.00,
        findings_json jsonb NOT NULL DEFAULT '[]'::jsonb,
        summary text,
        triggered_by_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS security_sweeps_ws_created_idx ON security_sweeps(workspace_id, created_at);
      CREATE INDEX IF NOT EXISTS security_sweeps_proj_created_idx ON security_sweeps(vcaas_project_id, created_at);
    `);
    await db.execute(sql`
      ALTER TABLE local_project_snapshots
        ADD COLUMN IF NOT EXISTS meta_json jsonb,
        ADD COLUMN IF NOT EXISTS versions_json jsonb,
        ADD COLUMN IF NOT EXISTS uploads_json jsonb;
    `);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS enterprise_cloud_profiles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
        cloud_provider text NOT NULL DEFAULT 'hyper-managed',
        deploy_mode text NOT NULL DEFAULT 'managed',
        region text NOT NULL DEFAULT 'us-east-1',
        vpc_or_vnet_id text,
        subnet_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
        cidr_allowlist_json jsonb NOT NULL DEFAULT '[]'::jsonb,
        private_endpoint_url text,
        byoc_runner_webhook_url text,
        byoc_webhook_secret_enc text,
        kms_provider text NOT NULL DEFAULT 'platform-default',
        kms_key_identifier text,
        iam_role_or_tenant_id text,
        kms_key_status text NOT NULL DEFAULT 'unverified',
        kms_key_digest text,
        envelope_test_ok boolean NOT NULL DEFAULT false,
        last_verified_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS enterprise_cloud_profiles_ws_uidx ON enterprise_cloud_profiles(workspace_id);
      CREATE TABLE IF NOT EXISTS publish_approval_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
        workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        vcaas_project_id text NOT NULL,
        requested_by_user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        request_type text NOT NULL DEFAULT 'public-publish',
        status text NOT NULL DEFAULT 'pending',
        reason text NOT NULL,
        findings_count integer NOT NULL DEFAULT 0,
        pii_count integer NOT NULL DEFAULT 0,
        critical_count integer NOT NULL DEFAULT 0,
        findings_snapshot_json jsonb NOT NULL DEFAULT '[]'::jsonb,
        reviewed_by_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
        review_note text,
        reviewed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS publish_approvals_ws_status_idx ON publish_approval_requests(workspace_id, status);
      CREATE INDEX IF NOT EXISTS publish_approvals_org_status_idx ON publish_approval_requests(organization_id, status);
      CREATE INDEX IF NOT EXISTS publish_approvals_proj_idx ON publish_approval_requests(vcaas_project_id);
      CREATE TABLE IF NOT EXISTS siem_streams (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
        workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
        name text NOT NULL,
        destination text NOT NULL DEFAULT 'aws-s3',
        endpoint_url text NOT NULL,
        auth_header_enc text,
        signing_secret_enc text,
        format text NOT NULL DEFAULT 'ocsf-1.1',
        enabled boolean NOT NULL DEFAULT true,
        events_delivered integer NOT NULL DEFAULT 0,
        last_delivered_at timestamptz,
        last_status_code integer,
        last_error text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS siem_streams_org_idx ON siem_streams(organization_id);
      CREATE INDEX IF NOT EXISTS siem_streams_ws_idx ON siem_streams(workspace_id);
      CREATE TABLE IF NOT EXISTS security_integrations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
        vendor text NOT NULL,
        auth_mode text NOT NULL DEFAULT 'oauth2',
        api_endpoint text,
        oauth_token_url text,
        client_id text,
        secret_enc text,
        external_tenant_or_repo_id text,
        enabled boolean NOT NULL DEFAULT true,
        last_sync_status text NOT NULL DEFAULT 'never',
        last_sync_at timestamptz,
        last_findings_count integer NOT NULL DEFAULT 0,
        last_summary_json jsonb,
        compliance_artifacts_json jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS security_integrations_ws_vendor_uidx ON security_integrations(workspace_id, vendor);
      CREATE TABLE IF NOT EXISTS scim_group_role_mappings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        external_group_id text NOT NULL,
        display_name text NOT NULL,
        mapped_role text NOT NULL DEFAULT 'editor',
        member_user_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS scim_group_role_mappings_ws_ext_uidx ON scim_group_role_mappings(workspace_id, external_group_id);
      CREATE TABLE IF NOT EXISTS project_collab_drafts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        vcaas_project_id text NOT NULL,
        path text NOT NULL,
        content text NOT NULL,
        author_user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        author_tab_id text,
        author_name text NOT NULL,
        saved_revision integer NOT NULL DEFAULT 0,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS project_collab_drafts_proj_path_uidx ON project_collab_drafts(vcaas_project_id, path);
      CREATE INDEX IF NOT EXISTS project_collab_drafts_proj_idx ON project_collab_drafts(vcaas_project_id);
    `);
    g[GLOBAL_ENSURED_KEY] = true;
  })()
    .catch((err) => {
      g[GLOBAL_PROMISE_KEY] = undefined;
      console.warn("[db] ensureEnterpriseSchema warning:", err instanceof Error ? err.message : err);
    });

  g[GLOBAL_PROMISE_KEY] = promise;
  await promise;
}
