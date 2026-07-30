import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  displayName: text('display_name'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull().default('default'),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const sessions = sqliteTable(
  'sessions',
  {
    sessionId: text('session_id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    latestInteractionId: text('latest_interaction_id'),
    environmentId: text('environment_id'),
    agent: text('agent').notNull().default('antigravity-preview-05-2026'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    expiresAt: text('expires_at').notNull(),
  },
  (t) => [index('idx_sessions_project').on(t.projectId)],
);

export const artifacts = sqliteTable(
  'artifacts',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    projectId: text('project_id').notNull(),
    kind: text('kind').notNull(), // raw | derived | archive
    filename: text('filename').notNull(),
    contentType: text('content_type'),
    sizeBytes: integer('size_bytes'),
    sha256: text('sha256'),
    r2Key: text('r2_key').notNull(),
    storageStatus: text('storage_status').notNull(), // pending | available | failed
    version: integer('version').notNull().default(1),
    parentArtifactId: text('parent_artifact_id'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_artifacts_project').on(t.projectId)],
);

export const tasks = sqliteTable(
  'tasks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull(),
    type: text('type').notNull(),
    status: text('status').notNull(),
    progress: integer('progress').notNull().default(0),
    message: text('message'),
    inputJson: text('input_json').notNull(),
    interactionId: text('interaction_id'),
    environmentId: text('environment_id'),
    workflowInstanceId: text('workflow_instance_id'),
    errorJson: text('error_json'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_tasks_project').on(t.projectId)],
);

export const taskEvents = sqliteTable(
  'task_events',
  {
    id: text('id').primaryKey(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id),
    type: text('type').notNull(),
    payloadJson: text('payload_json').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (t) => [index('idx_task_events_task').on(t.taskId)],
);

export const approvals = sqliteTable('approvals', {
  id: text('id').primaryKey(),
  taskId: text('task_id').notNull(),
  status: text('status').notNull(), // pending | approved | rejected
  riskLevel: text('risk_level').notNull(),
  action: text('action').notNull(),
  summary: text('summary').notNull(),
  diffJson: text('diff_json'),
  decisionNote: text('decision_note'),
  decidedAt: text('decided_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const auditLogs = sqliteTable('audit_logs', {
  id: text('id').primaryKey(),
  actor: text('actor'),
  action: text('action').notNull(),
  resourceType: text('resource_type'),
  resourceId: text('resource_id'),
  metaJson: text('meta_json'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const providerCredentials = sqliteTable('provider_credentials', {
  id: text('id').primaryKey(),
  provider: text('provider').notNull(),
  baseUrl: text('base_url').notNull(),
  credentialSecretRef: text('credential_secret_ref').notNull(),
  allowedTaskTypes: text('allowed_task_types').notNull(),
  enabled: integer('enabled').notNull().default(1),
  priority: integer('priority').notNull().default(100),
  cooldownUntil: text('cooldown_until'),
  dailyBudgetCents: integer('daily_budget_cents'),
  usedBudgetCents: integer('used_budget_cents').notNull().default(0),
});
