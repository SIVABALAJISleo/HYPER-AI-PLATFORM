import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ── Better Auth core + admin plugin tables ──────────────────────────────────

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  role: text("role").default("user"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { withTimezone: true }),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  (table) => [index("session_user_id_idx").on(table.userId)]
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)]
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)]
);

// ── Workspaces, memberships, invites, and multi-tenant project ownership ────

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    plan: text("plan").notNull().default("free"),
    ssoEnabled: boolean("sso_enabled").notNull().default(false),
    ssoDomain: text("sso_domain"),
    ssoEntityId: text("sso_entity_id"),
    ssoSsoUrl: text("sso_sso_url"),
    ssoCertificatePem: text("sso_certificate_pem"),
    scimEnabled: boolean("scim_enabled").notNull().default(false),
    scimTokenHash: text("scim_token_hash"),
    internalPublishOnly: boolean("internal_publish_only").notNull().default(false),
    securityScanSchedule: text("security_scan_schedule").notNull().default("manual"),
    lastSecuritySweepAt: timestamp("last_security_sweep_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("workspaces_owner_idx").on(table.ownerUserId)]
);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("editor"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("workspace_members_ws_user_uidx").on(table.workspaceId, table.userId),
    index("workspace_members_user_idx").on(table.userId),
  ]
);

export const workspaceInvites = pgTable(
  "workspace_invites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull().default("editor"),
    token: text("token").notNull().unique(),
    invitedByUserId: text("invited_by_user_id").references(() => user.id, { onDelete: "set null" }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("workspace_invites_ws_idx").on(table.workspaceId),
    index("workspace_invites_email_idx").on(table.email),
  ]
);

export const userProjects = pgTable(
  "user_projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    vcaasProjectId: text("vcaas_project_id").notNull(),
    title: text("title"),
    description: text("description"),
    category: text("category"),
    previewImageUrl: text("preview_image_url"),
    isPublic: boolean("is_public").notNull().default(false),
    visibility: text("visibility").notNull().default("public"),
    remixCount: integer("remix_count").notNull().default(0),
    securityReviewPriority: text("security_review_priority").notNull().default("standard"),
    lastSecurityScore: integer("last_security_score"),
    lastSecurityScanAt: timestamp("last_security_scan_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("user_projects_user_vcaas_uidx").on(table.userId, table.vcaasProjectId),
    uniqueIndex("user_projects_vcaas_project_uidx").on(table.vcaasProjectId),
    index("user_projects_user_idx").on(table.userId),
    index("user_projects_ws_idx").on(table.workspaceId),
    index("user_projects_public_idx").on(table.isPublic),
  ]
);

export const projects = userProjects;

export const projectPresence = pgTable(
  "project_presence",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    vcaasProjectId: text("vcaas_project_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    userName: text("user_name").notNull(),
    userRole: text("user_role").notNull().default("editor"),
    activeTab: text("active_tab").notNull().default("preview"),
    activeFile: text("active_file"),
    cursorLine: integer("cursor_line"),
    cursorColumn: integer("cursor_column"),
    selectionEndLine: integer("selection_end_line"),
    selectionEndColumn: integer("selection_end_column"),
    cursorColor: text("cursor_color").notNull().default("#2563eb"),
    isPrompting: boolean("is_prompting").notNull().default(false),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("project_presence_proj_user_uidx").on(table.vcaasProjectId, table.userId),
    index("project_presence_proj_seen_idx").on(table.vcaasProjectId, table.lastSeenAt),
  ]
);

export const userQuotas = pgTable("user_quotas", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  creditsBalance: numeric("credits_balance", { precision: 12, scale: 2 }).notNull().default("0.00"),
  rolloverCreditsBalance: numeric("rollover_credits_balance", { precision: 12, scale: 2 }).notNull().default("0.00"),
  monthlyCreditsGrant: numeric("monthly_credits_grant", { precision: 12, scale: 2 }).notNull().default("0.00"),
  plan: text("plan").notNull().default("free"),
  billingCycleStart: timestamp("billing_cycle_start", { withTimezone: true }),
  freeCreditsGranted: boolean("free_credits_granted").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const securityMemories = pgTable(
  "security_memories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    vcaasProjectId: text("vcaas_project_id"),
    rule: text("rule").notNull(),
    filePattern: text("file_pattern").notNull().default("*"),
    status: text("status").notNull().default("accepted-risk"),
    note: text("note").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("security_memories_ws_idx").on(table.workspaceId),
    index("security_memories_proj_idx").on(table.vcaasProjectId),
  ]
);

export const securitySweeps = pgTable(
  "security_sweeps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    vcaasProjectId: text("vcaas_project_id").notNull(),
    scanType: text("scan_type").notNull().default("scheduled-deep"),
    status: text("status").notNull().default("completed"),
    score: integer("score").notNull().default(100),
    criticalCount: integer("critical_count").notNull().default(0),
    warningCount: integer("warning_count").notNull().default(0),
    piiCount: integer("pii_count").notNull().default(0),
    creditsCharged: numeric("credits_charged", { precision: 12, scale: 2 }).notNull().default("0.00"),
    findingsJson: jsonb("findings_json").$type<Record<string, unknown>[]>().notNull().default([]),
    summary: text("summary"),
    triggeredByUserId: text("triggered_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("security_sweeps_ws_created_idx").on(table.workspaceId, table.createdAt),
    index("security_sweeps_proj_created_idx").on(table.vcaasProjectId, table.createdAt),
  ]
);

export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    delta: numeric("delta", { precision: 12, scale: 2 }).notNull(),
    balanceAfter: numeric("balance_after", { precision: 12, scale: 2 }).notNull(),
    kind: text("kind").notNull(),
    reason: text("reason").notNull(),
    vcaasProjectId: text("vcaas_project_id"),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("credit_ledger_user_created_idx").on(table.userId, table.createdAt),
    index("credit_ledger_reference_idx").on(table.referenceId),
  ]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    targetUserId: text("target_user_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    resourceType: text("resource_type"),
    resourceId: text("resource_id"),
    ipAddress: text("ip_address"),
    details: jsonb("details").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_logs_created_idx").on(table.createdAt),
    index("audit_logs_actor_created_idx").on(table.actorUserId, table.createdAt),
  ]
);

export const localProjectSnapshots = pgTable("local_project_snapshots", {
  projectId: text("project_id").primaryKey(),
  filesJson: jsonb("files_json").$type<Record<string, string>>().notNull().default({}),
  liveFilesJson: jsonb("live_files_json").$type<Record<string, string> | null>(),
  metaJson: jsonb("meta_json").$type<Record<string, unknown> | null>(),
  versionsJson: jsonb("versions_json").$type<Record<string, Record<string, string>> | null>(),
  uploadsJson: jsonb("uploads_json").$type<Record<string, { mimeType: string; dataBase64: string }> | null>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const schema = {
  user,
  session,
  account,
  verification,
  workspaces,
  workspaceMembers,
  workspaceInvites,
  userProjects,
  projects,
  projectPresence,
  localProjectSnapshots,
  userQuotas,
  creditLedger,
  auditLogs,
  securityMemories,
  securitySweeps,
};
