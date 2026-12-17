import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import type { RouteEvent } from "../../lib/agent-types";
import { EVENT_SOURCE_KINDS, IMPORTANCE, MAIL_CATEGORIES, STAGES } from "../../lib/outreach-types";
import { PLATFORMS, VARIANT_STATUSES, type SocialMetrics } from "../../lib/social-types";
import { KNOWLEDGE_KINDS } from "../../lib/knowledge";

const inList = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(","));

// Column names are snake_case via `casing: "snake_case"` (see client.ts, drizzle.config.ts).
const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
};

// ── Better Auth (field names must match its model) ─────────────────────────
export const users = pgTable("users", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  ...timestamps,
});

export const sessions = pgTable(
  "sessions",
  {
    id: text().primaryKey(),
    token: text().notNull().unique(),
    userId: text().notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text().notNull().references(() => users.id, { onDelete: "cascade" }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

export const verifications = pgTable("verifications", {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  ...timestamps,
});

export const rateLimits = pgTable("rate_limits", {
  id: text().primaryKey(),
  key: text().notNull().unique(),
  count: integer().notNull(),
  lastRequest: bigint({ mode: "number" }).notNull(),
});

// ── LifeOS core ─────────────────────────────────────────────────────────────
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid().primaryKey().defaultRandom(),
    occurredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    actor: text().notNull(), // "owner" | "agent:<id>" | "system"
    action: text().notNull(), // e.g. "auth.sign_in"
    target: text(),
    ip: text(),
    metadata: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [index().on(t.occurredAt.desc()), index().on(t.action)],
);

export const settings = pgTable("settings", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const activityEvents = pgTable(
  "activity_events",
  {
    id: uuid().primaryKey().defaultRandom(),
    occurredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    type: text().notNull(), // dotted: "github.pr.opened", "agent.run.completed"
    source: text().notNull(), // integration or agent id
    entityType: text(),
    entityId: text(),
    title: text().notNull(),
    payload: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [index().on(t.occurredAt.desc()), index().on(t.type), index().on(t.type, t.occurredAt), index().on(t.entityType, t.entityId)], // (type, occurred_at): automation trigger scans
);

export const notificationCategory = pgEnum("notification_category", [
  "URGENT",
  "IMPORTANT",
  "FYI",
  "AGENT",
  "APPROVAL",
  "REMINDER",
]);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid().primaryKey().defaultRandom(),
    category: notificationCategory().notNull(),
    priority: integer().notNull().default(0),
    source: text().notNull(),
    title: text().notNull(),
    body: text(),
    entityType: text(),
    entityId: text(),
    actionUrl: text(),
    activityEventId: uuid().references(() => activityEvents.id, { onDelete: "set null" }),
    readAt: timestamp({ withTimezone: true }),
    snoozedUntil: timestamp({ withTimezone: true }),
    dismissedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("notifications_inbox_idx").on(t.createdAt.desc()).where(sql`${t.dismissedAt} is null`)],
);

// ── Phase 3: agents ─────────────────────────────────────────────────────────
const tstz = () => timestamp({ withTimezone: true });

export const toolTier = pgEnum("tool_tier", ["READ", "PREPARE", "APPROVE", "EXECUTE", "HIGH_RISK"]);
export const runStatus = pgEnum("run_status", [
  "queued", "running", "waiting_approval", "completed", "failed", "cancelled", "expired",
]);
export const toolCallStatus = pgEnum("tool_call_status", ["running", "done", "failed", "waiting_approval", "cancelled"]);
export const approvalStatus = pgEnum("approval_status", [
  "pending", "approved", "executing", "executed", "failed", "rejected", "expired", "cancelled",
]);

// Missing row = registry defaults.
export const agents = pgTable("agents", {
  id: text().primaryKey(),
  paused: boolean().notNull().default(false),
  model: text(), // null = registry default
  updatedAt: tstz().notNull().defaultNow().$onUpdate(() => new Date()),
});

export const permissions = pgTable(
  "permissions",
  {
    agentId: text().notNull(),
    tool: text().notNull(),
    tier: toolTier().notNull(),
    updatedAt: tstz().notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.tool] })],
);

export const threads = pgTable(
  "threads",
  {
    id: uuid().primaryKey().defaultRandom(),
    title: text().notNull(),
    ...timestamps,
  },
  (t) => [index().on(t.updatedAt.desc())],
);

export const threadMessages = pgTable(
  "thread_messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    threadId: uuid().notNull().references(() => threads.id, { onDelete: "cascade" }),
    role: text().notNull(), // "user" | "assistant"
    content: text().notNull(),
    runId: uuid(),
    createdAt: tstz().notNull().defaultNow(),
  },
  (t) => [index().on(t.threadId, t.createdAt)],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid().primaryKey().defaultRandom(),
    agentId: text().notNull(),
    threadId: uuid().references(() => threads.id, { onDelete: "set null" }),
    parentRunId: uuid().references((): AnyPgColumn => agentRuns.id, { onDelete: "set null" }),
    retryOf: uuid(),
    prompt: text().notNull(),
    model: text().notNull(), // current/final model; updated when a run switches (D-05)
    tier: text(), // null | "simple" | "reasoning" (D-01)
    routeMode: text(), // null = not routed, "auto" = tiered with Sonnet fallback, "free" = pinned Free only (D-04)
    routeEvents: jsonb().$type<RouteEvent[]>().notNull().default([]),
    sawPrivate: boolean().notNull().default(false), // D-09 thread-level private-data taint
    status: runStatus().notNull().default("queued"),
    messages: jsonb().$type<unknown[]>().notNull().default([]),
    answer: text(),
    error: text(),
    errorKind: text(), // "limit:tool_calls" | "limit:tokens" | "limit:time" | "interrupted" | "llm" | ...
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    cacheWriteTokens: integer().notNull().default(0),
    cacheReadTokens: integer().notNull().default(0),
    costUsd: numeric({ precision: 12, scale: 6 }).notNull().default("0"),
    toolCallCount: integer().notNull().default(0),
    activeMs: integer().notNull().default(0),
    startedAt: tstz(),
    firstToolAt: tstz(),
    endedAt: tstz(),
    heartbeatAt: tstz(),
    cancelRequestedAt: tstz(),
    origin: text(), // null = owner-started; "automation" = unattended (Phase 9): side effects floored at APPROVE, never free models
    ...timestamps,
  },
  (t) => [
    index().on(t.agentId, t.createdAt.desc()),
    index().on(t.status),
    index().on(t.createdAt.desc()),
    index().on(t.threadId),
    index().on(t.startedAt),
  ],
);

export const toolCalls = pgTable(
  "tool_calls",
  {
    id: uuid().primaryKey().defaultRandom(),
    runId: uuid().notNull().references(() => agentRuns.id, { onDelete: "cascade" }),
    toolUseId: text().notNull(),
    seq: integer().notNull(),
    kind: text().notNull().default("tool"), // "tool" | "delegate"
    tool: text().notNull(), // dotted display name
    tier: toolTier().notNull(),
    status: toolCallStatus().notNull(),
    input: jsonb(),
    output: jsonb(),
    inputSummary: text(),
    outputSummary: text(),
    error: text(),
    idempotencyKey: text(),
    childRunId: uuid(),
    startedAt: tstz(),
    durationMs: integer(),
    createdAt: tstz().notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex().on(t.idempotencyKey),
    uniqueIndex().on(t.runId, t.toolUseId),
    index().on(t.runId, t.seq),
  ],
);

export const runTurns = pgTable(
  "run_turns",
  {
    id: uuid().primaryKey().defaultRandom(),
    runId: uuid().notNull().references(() => agentRuns.id, { onDelete: "cascade" }),
    seq: integer().notNull(),
    model: text().notNull(),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    cacheWriteTokens: integer().notNull().default(0),
    cacheReadTokens: integer().notNull().default(0),
    costUsd: numeric({ precision: 12, scale: 6 }).notNull().default("0"),
    createdAt: tstz().notNull().defaultNow(),
  },
  (t) => [index().on(t.runId)],
);

export const approvals = pgTable(
  "approvals",
  {
    id: uuid().primaryKey().defaultRandom(),
    runId: uuid().notNull().references(() => agentRuns.id, { onDelete: "cascade" }),
    toolCallId: uuid().notNull().references(() => toolCalls.id, { onDelete: "cascade" }),
    agentId: text().notNull(),
    tool: text().notNull(), // e.g. "github.create_issue"
    status: approvalStatus().notNull().default("pending"),
    originalPayload: jsonb().notNull(),
    editedPayload: jsonb(),
    payloadHash: text().notNull(),
    reason: text(),
    expiresAt: tstz().notNull(),
    decidedAt: tstz(),
    // tool-specific result (issue: {number,url}; calendar: {eventId, remoteId, ...})
    result: jsonb().$type<unknown>(),
    error: text(),
    ambiguous: boolean().notNull().default(false),
    ...timestamps,
  },
  (t) => [index().on(t.status, t.expiresAt), index().on(t.createdAt.desc())],
);

// Ciphertext + last4 only; never store the raw token.
export const connections = pgTable("connections", {
  id: text().primaryKey(), // "github_read" | "github_write"
  ciphertext: text().notNull(),
  last4: text().notNull(),
  login: text(),
  expiresAt: tstz(),
  status: text().notNull().default("connected"), // "connected" | "error"
  lastError: text(),
  repos: jsonb().$type<string[]>().notNull().default([]),
  scopes: jsonb().$type<string[]>().notNull().default([]), // granted Google scopes (D-21)
  credentialGeneration: uuid(), // changes on owner replacement, not token refresh
  lastSyncAt: tstz(),
  lastSyncError: text(),
  ...timestamps,
});

// ── Phase 7: Socials ───────────────────────────────────────────────────────
// Private, owner-only imported finances. Money is stored as integer AUD cents.
export const financeCategories = pgTable("finance_categories", {
  name: text().primaryKey(), group: text().notNull(), kind: text().notNull(), ...timestamps,
}, (t) => [check("finance_category_kind_chk", sql`${t.kind} in ('income','expense','savings','investment','transfer')`)]);

export const financeRules = pgTable("finance_rules", {
  keyword: text().primaryKey(), category: text().notNull().references(() => financeCategories.name), ...timestamps,
});

export const financeImports = pgTable("finance_imports", {
  id: uuid().primaryKey().defaultRandom(), account: text().notNull(), fileName: text().notNull(), fileHash: text().notNull(),
  imported: integer().notNull(), skipped: integer().notNull(), createdAt: tstz().notNull().defaultNow(),
}, (t) => [uniqueIndex("finance_import_file_uniq").on(t.account, t.fileHash)]);

export const financeTransactions = pgTable("finance_transactions", {
  id: uuid().primaryKey().defaultRandom(), importId: uuid().notNull().references(() => financeImports.id, { onDelete: "cascade" }),
  account: text().notNull(), date: text().notNull(), precision: text().notNull(), amount: integer().notNull(),
  description: text().notNull(), balance: integer(), externalId: text(), fingerprint: text().notNull(),
  category: text().references(() => financeCategories.name), categorySource: text().notNull(), ...timestamps,
}, (t) => [uniqueIndex("finance_transaction_fingerprint_uniq").on(t.account, t.fingerprint), index().on(t.date), index().on(t.category),
  check("finance_precision_chk", sql`${t.precision} in ('day','month')`),
  check("finance_source_chk", sql`${t.categorySource} in ('csv','rule','manual','unclassified')`)]);

export const financeBudgets = pgTable("finance_budgets", {
  category: text().notNull().references(() => financeCategories.name), month: text().notNull(), cents: integer().notNull(), ...timestamps,
}, (t) => [primaryKey({ columns: [t.category, t.month] }), check("finance_budget_cents_chk", sql`${t.cents} >= 0`)]);

export const socialPosts = pgTable(
  "social_posts",
  {
    id: uuid().primaryKey().defaultRandom(),
    title: text().notNull(),
    body: text().notNull().default(""),
    sourceKind: text(),
    sourceId: text(),
    stage: text().notNull().default("idea"),
    createdBy: text().notNull().default("owner"),
    draftedFromContent: boolean().notNull().default(false),
    ...timestamps,
  },
  (t) => [
    check("social_posts_source_kind_chk", sql`${t.sourceKind} is null or ${t.sourceKind} in ('project','outreach_event','repo')`),
    check("social_posts_stage_chk", sql`${t.stage} in ('idea','draft')`),
    check("social_posts_created_by_chk", sql`${t.createdBy} in ('owner','agent')`),
    check("social_posts_source_pair_chk", sql`(${t.sourceKind} is null) = (${t.sourceId} is null)`),
    index().on(t.stage, t.updatedAt.desc()),
  ],
);

export const socialVariants = pgTable(
  "social_variants",
  {
    id: uuid().primaryKey().defaultRandom(),
    postId: uuid().notNull().references(() => socialPosts.id, { onDelete: "cascade" }),
    platform: text().notNull(),
    text: text().notNull().default(""),
    imageUrl: text(),
    linkUrl: text(),
    status: text().notNull().default("draft"),
    scheduledAt: timestamp({ withTimezone: true }),
    publishedAt: timestamp({ withTimezone: true }),
    approvalId: uuid().references(() => approvals.id, { onDelete: "set null" }),
    approvedTextHash: text(),
    approvedProviderMode: text(),
    approvedConnectionGeneration: uuid(),
    importedAccount: text(), // provider history, keyed to the account that supplied it
    remoteId: text(),
    remoteUrl: text(),
    containerId: text(),
    isMock: boolean().notNull().default(false),
    metrics: jsonb().$type<SocialMetrics>(),
    metricsAt: timestamp({ withTimezone: true }),
    lastError: text(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("social_variants_post_platform_uniq").on(t.postId, t.platform),
    uniqueIndex("social_variants_import_uniq").on(t.platform, t.importedAccount, t.remoteId),
    index().on(t.status, t.scheduledAt),
    check("social_variants_platform_chk", sql`${t.platform} in (${inList(PLATFORMS)})`),
    check("social_variants_status_chk", sql`${t.status} in (${inList(VARIANT_STATUSES)})`),
    check("social_variants_mode_chk", sql`${t.approvedProviderMode} is null or ${t.approvedProviderMode} in ('mock','real')`),
  ],
);

export const socialAccountSnapshots = pgTable(
  "social_account_snapshots",
  {
    platform: text().notNull(),
    date: text().notNull(), // Sydney YYYY-MM-DD
    followers: integer(),
    posts: integer(),
    extra: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.platform, t.date] }),
    check("social_snapshots_platform_chk", sql`${t.platform} in (${inList(PLATFORMS)})`),
    check("social_snapshots_date_chk", sql`${t.date} ~ '^\\d{4}-\\d{2}-\\d{2}$'`),
  ],
);

// ── Phase 3: GitHub sync ────────────────────────────────────────────────────
export const githubRepos = pgTable("github_repos", {
  id: bigint({ mode: "number" }).primaryKey(),
  fullName: text().notNull().unique(),
  owner: text(),
  name: text(),
  private: boolean(),
  defaultBranch: text(),
  htmlUrl: text(),
  description: text(),
  language: text(),
  languages: jsonb().$type<Record<string, number> | null>(), // null = never fetched (D-04)
  archived: boolean().default(false),
  pushedAt: tstz(),
  syncedAt: tstz(),
  ...timestamps,
});

const repoRef = () => bigint({ mode: "number" }).references(() => githubRepos.id, { onDelete: "cascade" });

export const githubPullRequests = pgTable(
  "github_pull_requests",
  {
    id: bigint({ mode: "number" }).primaryKey(),
    repoId: repoRef(),
    number: integer(),
    title: text(),
    state: text(),
    draft: boolean(),
    merged: boolean().default(false),
    mergedAt: tstz(),
    authorLogin: text(),
    htmlUrl: text(),
    requestedReviewers: jsonb().$type<string[]>().default([]),
    reviews: jsonb().$type<{ login: string; state: string; submittedAt: string | null }[]>().default([]),
    ghUpdatedAt: tstz(),
    ...timestamps,
  },
  (t) => [uniqueIndex().on(t.repoId, t.number)],
);

export const githubIssues = pgTable(
  "github_issues",
  {
    id: bigint({ mode: "number" }).primaryKey(),
    repoId: repoRef(),
    number: integer(),
    title: text(),
    state: text(),
    authorLogin: text(),
    assignees: jsonb().$type<string[]>().default([]),
    labels: jsonb().$type<string[]>().default([]),
    htmlUrl: text(),
    ghUpdatedAt: tstz(),
    ...timestamps,
  },
  (t) => [uniqueIndex().on(t.repoId, t.number)],
);

export const githubCommits = pgTable(
  "github_commits",
  {
    sha: text().primaryKey(),
    repoId: repoRef(),
    message: text(), // first line
    authorLogin: text(),
    committedAt: tstz(),
    htmlUrl: text(),
  },
  (t) => [index().on(t.repoId, t.committedAt.desc())],
);

export const githubWorkflowRuns = pgTable(
  "github_workflow_runs",
  {
    id: bigint({ mode: "number" }).primaryKey(),
    repoId: repoRef(),
    name: text(),
    branch: text(),
    status: text(),
    conclusion: text(),
    htmlUrl: text(),
    headSha: text(),
    ghCreatedAt: tstz(),
  },
  (t) => [index().on(t.repoId, t.ghCreatedAt.desc())],
);

export const githubEtags = pgTable("github_etags", {
  url: text().primaryKey(),
  etag: text().notNull(),
  updatedAt: tstz().notNull().defaultNow().$onUpdate(() => new Date()),
});

// ── Phase 4: organization ───────────────────────────────────────────────────
export const calendars = pgTable(
  "calendars",
  {
    id: uuid().primaryKey().defaultRandom(),
    connectionId: text().notNull().references(() => connections.id, { onDelete: "cascade" }),
    remoteId: text().notNull(), // Google calendar id / CalDAV collection URL
    name: text().notNull(),
    account: text(), // login/email shown in UI
    access: text().notNull().default("reader"), // "owner" | "writer" | "reader"
    kind: text().notNull().default("other"), // "primary" | "owned" | "subscribed" | "holiday" | "birthday" | "other"
    enabled: boolean().notNull().default(false), // D-01 opt-in
    category: text(), // "work" | "personal" | "social" | "career" | "events" | "deadlines"; null until chosen (D-02)
    isDefault: boolean().notNull().default(false), // D-09
    syncCursor: text(), // Google nextSyncToken / CalDAV: day (YYYY-MM-DD) of the last full fetch
    ctag: text(),
    lastSyncedAt: tstz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex().on(t.connectionId, t.remoteId),
    // At most one default calendar across all connections (D-09).
    uniqueIndex("calendars_one_default_idx").on(t.isDefault).where(sql`${t.isDefault}`),
  ],
);

export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid().primaryKey().defaultRandom(),
    calendarId: uuid().notNull().references(() => calendars.id, { onDelete: "cascade" }),
    remoteId: text().notNull(), // Google event id, or iCalendar UID for CalDAV
    url: text(), // CalDAV resource href
    etag: text(),
    title: text().notNull().default(""),
    description: text(),
    location: text(),
    startAt: tstz(), // timed events: UTC instants
    endAt: tstz(),
    allDay: boolean().notNull().default(false),
    startDate: text(), // all-day "YYYY-MM-DD"
    endDate: text(), // end exclusive
    tz: text(), // IANA zone of the event
    recurrence: jsonb().$type<string[] | null>(), // RRULE/EXDATE/RDATE lines for masters
    recurringRemoteId: text(), // Google override rows: master id
    originalStart: text(), // override identity: ISO instant or date
    status: text().notNull().default("confirmed"), // "confirmed" | "tentative" | "cancelled"
    transparency: text().notNull().default("opaque"), // "opaque" | "transparent"
    declined: boolean().notNull().default(false),
    raw: jsonb().notNull(), // Google event JSON or { ics: string } for CalDAV
    ...timestamps,
  },
  (t) => [
    uniqueIndex().on(t.calendarId, t.remoteId),
    index().on(t.calendarId, t.startAt),
    index().on(t.calendarId, t.recurringRemoteId),
  ],
);

// ── Phase 5: career + projects ──────────────────────────────────────────────
export const projects = pgTable(
  "projects",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    description: text().notNull().default(""),
    context: text().notNull().default(""),
    category: text().notNull().default("personal"),
    status: text().notNull().default("active"),
    priority: integer().notNull().default(2),
    targetDate: text(), // Sydney "YYYY-MM-DD"
    workspacePath: text(),
    workspaceMachine: text(),
    blockerNote: text().notNull().default(""),
    archivedFrom: text(), // status before archiving; unarchive restores it
    ...timestamps,
  },
  (t) => [
    index().on(t.status, t.priority),
    check("projects_category_chk", sql`${t.category} in ('personal','career','startup','technical','social','learning')`),
    check("projects_status_chk", sql`${t.status} in ('active','paused','done','archived')`),
    check("projects_priority_chk", sql`${t.priority} between 1 and 3`),
  ],
);

export const milestones = pgTable(
  "milestones",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid().notNull().references(() => projects.id, { onDelete: "cascade" }),
    title: text().notNull(),
    dueDate: text(),
    completedAt: tstz(),
    sortOrder: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index().on(t.projectId, t.sortOrder)],
);

export const taskDependencies = pgTable(
  "task_dependencies",
  {
    taskId: uuid().notNull().references((): AnyPgColumn => tasks.id, { onDelete: "cascade" }),
    blockedByTaskId: uuid().notNull().references((): AnyPgColumn => tasks.id, { onDelete: "cascade" }),
    createdAt: tstz().notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.taskId, t.blockedByTaskId] }),
    index().on(t.blockedByTaskId),
    check("task_dependencies_not_self", sql`${t.taskId} <> ${t.blockedByTaskId}`),
  ],
);

export const projectDependencies = pgTable(
  "project_dependencies",
  {
    projectId: uuid().notNull().references(() => projects.id, { onDelete: "cascade" }),
    blockedByProjectId: uuid().notNull().references(() => projects.id, { onDelete: "cascade" }),
    createdAt: tstz().notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.blockedByProjectId] }),
    index().on(t.blockedByProjectId),
    check("project_dependencies_not_self", sql`${t.projectId} <> ${t.blockedByProjectId}`),
  ],
);

export const projectLinks = pgTable(
  "project_links",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid().notNull().references(() => projects.id, { onDelete: "cascade" }),
    kind: text().notNull(), // "repo" | "url"
    repoId: repoRef(),
    url: text(),
    label: text(),
    ...timestamps,
  },
  (t) => [
    check(
      "project_links_kind_chk",
      sql`(${t.kind} = 'repo' and ${t.repoId} is not null and ${t.url} is null) or (${t.kind} = 'url' and ${t.url} is not null and ${t.repoId} is null)`,
    ),
    uniqueIndex("project_links_repo_idx").on(t.projectId, t.repoId).where(sql`${t.repoId} is not null`),
    index().on(t.projectId),
  ],
);

// Editing remindAt resets remindedAt to null (enforced in src/server/tasks.ts).
export const tasks = pgTable(
  "tasks",
  {
    id: uuid().primaryKey().defaultRandom(),
    title: text().notNull(),
    notes: text().notNull().default(""),
    dueDate: text(), // Sydney "YYYY-MM-DD"
    dueTime: text(), // "HH:mm"
    dueAt: tstz(), // derived instant (dueDate+dueTime Sydney, or dueDate 23:59)
    priority: integer(), // 1 high, 2 medium, 3 low, null none
    remindAt: tstz(),
    remindedAt: tstz(),
    completedAt: tstz(),
    projectId: uuid().references((): AnyPgColumn => projects.id, { onDelete: "set null" }), // D-06
    milestoneId: uuid().references((): AnyPgColumn => milestones.id, { onDelete: "set null" }), // D-07
    outreachEventId: uuid().references((): AnyPgColumn => outreachEvents.id, { onDelete: "set null" }), // D-18
    mailMessageId: uuid().references((): AnyPgColumn => mailMessages.id, { onDelete: "set null" }), // D-27
    ...timestamps,
  },
  (t) => [
    index().on(t.completedAt, t.dueAt),
    index().on(t.remindAt),
    index().on(t.projectId),
    index().on(t.milestoneId),
    index().on(t.outreachEventId),
    index().on(t.mailMessageId),
  ],
);

// ── Phase 6: outreach + mail ────────────────────────────────────────────────
export const eventSources = pgTable(
  "event_sources",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: text().notNull(),
    label: text().notNull(),
    urlCiphertext: text(), // AES-GCM feed URL, ics only (D-04)
    host: text(), // display only
    config: jsonb().$type<{ organizerIds?: string[]; discover?: boolean }>().notNull().default({}),
    enabled: boolean().notNull().default(true),
    lastSyncAt: tstz(),
    lastSyncError: text(),
    ...timestamps,
  },
  (t) => [
    check("event_sources_kind_chk", sql`${t.kind} in (${inList(EVENT_SOURCE_KINDS)})`),
    uniqueIndex("event_sources_builtin_uniq").on(t.kind).where(sql`${t.kind} <> 'ics'`),
  ],
);

export const outreachEvents = pgTable(
  "outreach_events",
  {
    id: uuid().primaryKey().defaultRandom(),
    title: text().notNull(),
    titleKey: text().notNull(),
    startAt: tstz().notNull(),
    endAt: tstz(),
    allDay: boolean().notNull().default(false),
    timeZone: text(),
    location: text(),
    lat: doublePrecision(),
    lng: doublePrecision(),
    online: boolean().notNull().default(false),
    organizer: text(),
    priceText: text(),
    url: text(),
    canonicalUrl: text(),
    description: text().notNull().default(""),
    categories: text().array().notNull().default(sql`'{}'::text[]`),
    isMock: boolean().notNull(),
    sources: jsonb().$type<{ sourceId: string; kind: string; remoteId: string }[]>().notNull().default([]),
    raw: jsonb(),
    score: integer().notNull().default(0),
    signals: jsonb().notNull().default([]),
    why: text().notNull().default(""),
    stage: text(),
    stageChangedAt: tstz(),
    calendarEventId: uuid().references(() => calendarEvents.id, { onDelete: "set null" }),
    dismissedAt: tstz(),
    lastSeenAt: tstz(),
    ...timestamps,
  },
  (t) => [
    index().on(t.titleKey, t.startAt),
    index().on(t.canonicalUrl),
    index().on(t.startAt),
    index().on(t.stage),
    index("outreach_events_sources_gin").using("gin", sql`${t.sources} jsonb_path_ops`),
    check("outreach_events_stage_chk", sql`${t.stage} is null or ${t.stage} in (${inList(STAGES)})`),
  ],
);

// No body column: message bodies are never persisted (D-23).
export const mailMessages = pgTable(
  "mail_messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    connectionId: text().notNull().default("google_calendar"),
    gmailId: text().notNull(),
    threadId: text().notNull(),
    fromName: text().notNull().default(""),
    fromAddress: text().notNull().default(""),
    to: jsonb().$type<{ name: string; address: string }[]>().notNull().default([]),
    cc: jsonb().$type<{ name: string; address: string }[]>().notNull().default([]),
    subject: text().notNull().default(""),
    receivedAt: tstz().notNull(),
    labelIds: text().array().notNull().default(sql`'{}'::text[]`),
    snippet: text().notNull().default(""),
    bulk: boolean().notNull().default(false),
    category: text(),
    importance: text(),
    summary: text(),
    action: text(),
    actionItems: jsonb().$type<{ text: string; due?: string | null }[]>().notNull().default([]),
    flagged: boolean().notNull().default(false),
    triagedAt: tstz(),
    triageModel: text(),
    archivedAt: tstz(),
    flaggedAt: tstz(),
    notifiedAt: tstz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("mail_messages_account_gmail_idx").on(t.connectionId, t.gmailId),
    index().on(t.receivedAt),
    index().on(t.threadId),
    index().on(t.category),
    check("mail_messages_category_chk", sql`${t.category} is null or ${t.category} in (${inList(MAIL_CATEGORIES)})`),
    check("mail_messages_importance_chk", sql`${t.importance} is null or ${t.importance} in (${inList(IMPORTANCE)})`),
  ],
);

// ── Phase 8: knowledge + goals ──────────────────────────────────────────────

// Keyword search runs against this expression; the GIN index below must match it exactly.
export const knowledgeSearchText = sql`to_tsvector('simple', "title" || ' ' || "body")`;

export const knowledgeItems = pgTable(
  "knowledge_items",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: text().notNull(),
    title: text().notNull(),
    body: text().notNull().default(""),
    url: text(),
    tags: text().array().notNull().default(sql`'{}'::text[]`),
    source: text().notNull().default("manual"),
    projectId: uuid().references(() => projects.id, { onDelete: "set null" }),
    viewedAt: tstz(),
    embedding: vector({ dimensions: 1536 }),
    embeddedHash: text(),
    ...timestamps,
  },
  (t) => [
    index("knowledge_items_search_idx").using("gin", knowledgeSearchText),
    index().on(t.kind, t.updatedAt),
    index().on(t.viewedAt),
    index("knowledge_items_tags_idx").using("gin", t.tags),
    check("knowledge_items_kind_chk", sql`${t.kind} in (${inList(KNOWLEDGE_KINDS)})`),
    check("knowledge_items_source_chk", sql`${t.source} in ('manual','upload','agent')`),
  ],
);

export const goals = pgTable(
  "goals",
  {
    id: uuid().primaryKey().defaultRandom(),
    title: text().notNull(),
    color: text().notNull().default("#0a84ff"),
    targetDate: text(), // Sydney "YYYY-MM-DD"
    status: text().notNull().default("active"),
    sortOrder: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [check("goals_status_chk", sql`${t.status} in ('active','done','archived')`)],
);

export const objectives = pgTable(
  "objectives",
  {
    id: uuid().primaryKey().defaultRandom(),
    goalId: uuid().notNull().references(() => goals.id, { onDelete: "cascade" }),
    title: text().notNull(),
    targetDate: text(),
    status: text().notNull().default("active"),
    progress: integer(), // manual override 0–100; null = derived from linked project tasks
    sortOrder: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index().on(t.goalId, t.sortOrder),
    check("objectives_status_chk", sql`${t.status} in ('active','done')`),
    check("objectives_progress_chk", sql`${t.progress} is null or ${t.progress} between 0 and 100`),
  ],
);

// One objective per project, so a project's tasks are never counted twice.
export const objectiveProjects = pgTable(
  "objective_projects",
  {
    projectId: uuid().primaryKey().references(() => projects.id, { onDelete: "cascade" }),
    objectiveId: uuid().notNull().references(() => objectives.id, { onDelete: "cascade" }),
    createdAt: tstz().notNull().defaultNow(),
  },
  (t) => [index().on(t.objectiveId)],
);

// ── Phase 9: briefings + automations ────────────────────────────────────────
export const briefings = pgTable(
  "briefings",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: text().notNull(),
    period: text().notNull(), // Sydney YYYY-MM-DD (weekly: that week's Sunday)
    headline: text().notNull(),
    body: jsonb().$type<import("../../lib/digest").BriefingBody>().notNull(),
    scheduled: boolean().notNull().default(false), // false = built early by "Build now"; the scheduled tick refreshes it
    readAt: tstz(),
    createdAt: tstz().notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("briefings_kind_period_idx").on(t.kind, t.period),
    index().on(t.createdAt),
    check("briefings_kind_chk", sql`${t.kind} in ('morning','midday','evening','weekly')`),
  ],
);

export const automations = pgTable("automations", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  enabled: boolean().notNull().default(true),
  enabledAt: tstz().notNull().defaultNow(), // events before this never trigger (no backlog replay on create/re-enable)
  trigger: jsonb().$type<import("../../lib/automations").Trigger>().notNull(),
  conditions: jsonb().$type<import("../../lib/automations").Condition[]>().notNull().default([]),
  actions: jsonb().$type<import("../../lib/automations").Action[]>().notNull(),
  ...timestamps,
});

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: uuid().primaryKey().defaultRandom(),
    automationId: uuid().notNull().references(() => automations.id, { onDelete: "cascade" }),
    triggerRef: text().notNull(), // "event:<activity id>" | "schedule:<Sydney date>T<HH:MM>"
    status: text().notNull().default("running"),
    attempts: integer().notNull().default(1),
    agentRunId: uuid().references(() => agentRuns.id, { onDelete: "set null" }),
    result: jsonb().$type<unknown[]>(),
    error: text(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("automation_runs_trigger_idx").on(t.automationId, t.triggerRef),
    index().on(t.status, t.updatedAt),
    index().on(t.automationId, t.createdAt),
    check("automation_runs_status_chk", sql`${t.status} in ('running','done','failed','skipped')`),
  ],
);

// ---- Gym (Cut Like Cutler program; dates are Sydney "YYYY-MM-DD") ----
export const gymSessions = pgTable("gym_sessions", {
  date: text().primaryKey(),
  items: jsonb().$type<{ label: string; detail: string; done: boolean }[]>().notNull(),
  notes: text().notNull().default(""),
  completedAt: timestamp({ withTimezone: true }),
  ...timestamps,
});

export const foodEntries = pgTable(
  "food_entries",
  {
    id: uuid().primaryKey().defaultRandom(),
    date: text().notNull(),
    description: text().notNull(),
    calories: integer().notNull(),
    protein: integer(),
    carbs: integer(),
    fat: integer(),
    photo: text(), // small JPEG data URL
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("food_entries_date_idx").on(t.date)],
);
