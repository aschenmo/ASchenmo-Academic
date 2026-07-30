import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { AppError } from '../lib/errors';
import { id as makeId, nowIso } from '../lib/ids';
import { formatSseEvent, SSE_HEADERS } from '../lib/sse';
import {
  AGENT_DEEP_RESEARCH,
  AGENT_ANTIGRAVITY,
  GeminiInteractionsAdapter,
  extractMappedIds,
} from '../adapters/gemini-interactions';
import { KeyPool, withKeyRetry } from '../services/key-pool';
import { ArtifactService } from '../services/artifact-service';
import { ApprovalService } from '../services/approval-service';
import { SessionManager } from '../services/session-manager';
import {
  extractUpstreamOutput,
  isSuccessUpstreamStatus,
  isTerminalUpstreamStatus,
} from '../lib/task-result';

const tasks = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);

tasks.post('/', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    project_id?: string;
    type?: string;
    input?: Record<string, unknown>;
  } | null;

  if (!body?.type || !body.project_id) {
    throw new AppError('VALIDATION_ERROR', 'project_id and type required');
  }

  const allowed = new Set([
    'deep_research',
    'agent_run',
    'archive_sandbox',
    'data_profile',
  ]);
  if (!allowed.has(body.type)) {
    throw new AppError('VALIDATION_ERROR', `Invalid task type: ${body.type}`);
  }

  // Ensure project exists
  const sessions = new SessionManager(c.env);
  await sessions.create(body.project_id, AGENT_ANTIGRAVITY).catch(() => {
    /* project may already exist via ensure */
  });
  // create always inserts project; but may create orphan session — ok for MVP
  // Better: just insert project
  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO projects (id, tenant_id, name, created_at)
     VALUES (?, 'default', ?, ?)`,
  )
    .bind(body.project_id, body.project_id, nowIso())
    .run();

  const taskId = makeId('task');
  const input = body.input ?? {};

  // High-risk detection before start
  const approvals = new ApprovalService(c.env);
  const risks = approvals.detectHighRisk(input);

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO tasks
        (id, project_id, type, status, progress, message, input_json, created_at, updated_at)
       VALUES (?, ?, ?, 'queued', 0, ?, ?, ?, ?)`,
    ).bind(
      taskId,
      body.project_id,
      body.type,
      'queued',
      JSON.stringify(input),
      nowIso(),
      nowIso(),
    ),
    c.env.DB.prepare(
      `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
       VALUES (?, ?, 'task.progress', ?, ?)`,
    ).bind(
      makeId('evt'),
      taskId,
      JSON.stringify({ progress: 0, message: 'queued' }),
      nowIso(),
    ),
    c.env.DB.prepare(
      `INSERT INTO audit_logs (id, actor, action, resource_type, resource_id, meta_json, created_at)
       VALUES (?, ?, 'task.create', 'task', ?, ?, ?)`,
    ).bind(
      makeId('aud'),
      'user',
      taskId,
      JSON.stringify({ type: body.type, project_id: body.project_id }),
      nowIso(),
    ),
  ]);

  if (risks.length > 0) {
    for (const r of risks) {
      await approvals.create({
        taskId,
        action: r.action,
        summary: r.summary,
        riskLevel: r.risk_level,
        diff: r.diff,
      });
    }
    return c.json({ task_id: taskId, status: 'waiting_approval' }, 202);
  }

  // Prefer Workflow when available; otherwise run async via waitUntil
  if (c.env.TASK_WORKFLOW) {
    try {
      const instance = await c.env.TASK_WORKFLOW.create({
        id: taskId,
        params: {
          taskId,
          projectId: body.project_id,
          type: body.type,
          input,
        },
      });
      await c.env.DB.prepare(
        `UPDATE tasks SET workflow_instance_id = ?, status = 'running', updated_at = ? WHERE id = ?`,
      )
        .bind(instance.id, nowIso(), taskId)
        .run();
    } catch {
      // fall through to inline runner
      c.executionCtx.waitUntil(runTaskInline(c.env, taskId));
    }
  } else {
    c.executionCtx.waitUntil(runTaskInline(c.env, taskId));
  }

  return c.json({ task_id: taskId, status: 'queued' }, 202);
});

tasks.get('/:taskId', async (c) => {
  const row = await c.env.DB.prepare(`SELECT * FROM tasks WHERE id = ?`)
    .bind(c.req.param('taskId'))
    .first<{
      id: string;
      type: string;
      status: string;
      progress: number;
      message: string | null;
      interaction_id: string | null;
      environment_id: string | null;
      error_json: string | null;
      result_json: string | null;
      created_at: string;
      updated_at: string;
    }>();

  if (!row) throw new AppError('NOT_FOUND', 'Task not found');

  const artsSvc = new ArtifactService(c.env);
  const artifacts = await artsSvc.listForTask(row.id);

  let result: unknown = null;
  if (row.result_json) {
    try {
      result = JSON.parse(row.result_json);
    } catch {
      result = { raw: row.result_json };
    }
  }

  return c.json({
    task_id: row.id,
    type: row.type,
    status: row.status,
    progress: row.progress,
    message: row.message,
    interaction_id: row.interaction_id,
    environment_id: row.environment_id,
    error: row.error_json ? JSON.parse(row.error_json) : null,
    result,
    artifact_ids: artifacts.map((a) => a.id),
    artifacts,
    created_at: row.created_at,
    updated_at: row.updated_at,
  });
});

tasks.get('/:taskId/events', async (c) => {
  const taskId = c.req.param('taskId');
  const task = await c.env.DB.prepare(`SELECT id, status FROM tasks WHERE id = ?`)
    .bind(taskId)
    .first<{ id: string; status: string }>();
  if (!task) throw new AppError('NOT_FOUND', 'Task not found');

  let cursor = c.req.header('Last-Event-ID') ?? '0';

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let ticks = 0;
      const maxTicks = 300; // ~5 min at 1s

      try {
        while (ticks < maxTicks) {
          const events = await c.env.DB.prepare(
            `SELECT id, type, payload_json FROM task_events
             WHERE task_id = ? AND id > ?
             ORDER BY created_at ASC, id ASC LIMIT 50`,
          )
            .bind(taskId, cursor)
            .all<{ id: string; type: string; payload_json: string }>();

          for (const e of events.results ?? []) {
            controller.enqueue(
              encoder.encode(
                formatSseEvent({
                  id: e.id,
                  event: e.type,
                  data: e.payload_json,
                }),
              ),
            );
            cursor = e.id;
          }

          const statusRow = await c.env.DB.prepare(
            `SELECT status FROM tasks WHERE id = ?`,
          )
            .bind(taskId)
            .first<{ status: string }>();

          if (statusRow && TERMINAL.has(statusRow.status)) {
            break;
          }

          await sleep(1000);
          ticks++;
        }
      } catch (e) {
        controller.enqueue(
          encoder.encode(
            formatSseEvent({
              event: 'task.failed',
              data: JSON.stringify({
                code: 'INTERNAL_ERROR',
                message: e instanceof Error ? e.message : 'stream error',
              }),
            }),
          ),
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
});

tasks.post('/:taskId/cancel', async (c) => {
  const taskId = c.req.param('taskId');
  const row = await c.env.DB.prepare(
    `SELECT id, status, interaction_id FROM tasks WHERE id = ?`,
  )
    .bind(taskId)
    .first<{ id: string; status: string; interaction_id: string | null }>();

  if (!row) throw new AppError('NOT_FOUND', 'Task not found');
  if (TERMINAL.has(row.status)) {
    return c.json({ task_id: taskId, status: row.status });
  }

  if (row.interaction_id) {
    try {
      const pool = new KeyPool(c.env);
      await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
        const adapter = new GeminiInteractionsAdapter(key.apiKey);
        return adapter.cancel(row.interaction_id!);
      });
    } catch {
      // best effort
    }
  }

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE tasks SET status = 'cancelled', updated_at = ? WHERE id = ?`,
    ).bind(nowIso(), taskId),
    c.env.DB.prepare(
      `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
       VALUES (?, ?, 'task.completed', ?, ?)`,
    ).bind(
      makeId('evt'),
      taskId,
      JSON.stringify({ status: 'cancelled' }),
      nowIso(),
    ),
  ]);

  return c.json({ task_id: taskId, status: 'cancelled' });
});

export default tasks;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Inline long-task runner when Workflows binding is unavailable. */
export async function runTaskInline(env: Env, taskId: string): Promise<void> {
  const row = await env.DB.prepare(`SELECT * FROM tasks WHERE id = ?`)
    .bind(taskId)
    .first<{
      id: string;
      project_id: string;
      type: string;
      status: string;
      input_json: string;
    }>();

  if (!row || TERMINAL.has(row.status)) return;
  if (row.status === 'waiting_approval') return;

  const input = JSON.parse(row.input_json || '{}') as Record<string, unknown>;
  const pool = new KeyPool(env);

  const setProgress = async (progress: number, message: string) => {
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE tasks SET status = 'running', progress = ?, message = ?, updated_at = ? WHERE id = ?`,
      ).bind(progress, message, nowIso(), taskId),
      env.DB.prepare(
        `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
         VALUES (?, ?, 'task.progress', ?, ?)`,
      ).bind(
        makeId('evt'),
        taskId,
        JSON.stringify({ progress, message }),
        nowIso(),
      ),
    ]);
  };

  try {
    await setProgress(5, 'starting');

    if (row.type === 'archive_sandbox') {
      const envId = String(input.environment_id ?? '');
      if (!envId) throw new Error('environment_id required for archive_sandbox');
      await setProgress(30, 'downloading sandbox');
      const dl = await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
        const adapter = new GeminiInteractionsAdapter(key.apiKey);
        return adapter.downloadEnvironment(envId);
      });
      const buf = await dl.arrayBuffer();
      const arts = new ArtifactService(env);
      const archived = await arts.putArchive({
        projectId: row.project_id,
        taskId,
        body: buf,
      });
      await setProgress(90, 'archived');
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE tasks SET status = 'succeeded', progress = 100, message = 'archived', updated_at = ? WHERE id = ?`,
        ).bind(nowIso(), taskId),
        env.DB.prepare(
          `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
           VALUES (?, ?, 'task.artifact', ?, ?)`,
        ).bind(
          makeId('evt'),
          taskId,
          JSON.stringify({
            artifact_id: archived.artifact_id,
            kind: 'archive',
          }),
          nowIso(),
        ),
        env.DB.prepare(
          `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
           VALUES (?, ?, 'task.completed', ?, ?)`,
        ).bind(
          makeId('evt'),
          taskId,
          JSON.stringify({ status: 'succeeded' }),
          nowIso(),
        ),
      ]);
      return;
    }

    // deep_research / agent_run / data_profile
    const agent =
      (typeof input.agent === 'string' && input.agent) ||
      (row.type === 'deep_research' ? AGENT_DEEP_RESEARCH : AGENT_ANTIGRAVITY);
    let prompt = String(input.prompt ?? input.query ?? '');
    if (row.type === 'data_profile' && prompt) {
      prompt = `You are a research data-cleaning agent. Profile and clean the following request, write a short markdown report to /workspace/report.md, and summarize findings:\n\n${prompt}`;
    }

    if (!prompt) throw new Error('input.prompt required');

    await setProgress(10, 'creating interaction');

    const createBody: Record<string, unknown> = {
      agent,
      input: [{ type: 'text', text: prompt }],
      environment: 'remote',
      background: true,
      store: true,
    };
    if (input.system_instruction) {
      createBody.system_instruction = input.system_instruction;
    }

    const created = await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
      const adapter = new GeminiInteractionsAdapter(key.apiKey);
      const res = await adapter.create(createBody, { stream: false });
      return res.json();
    });

    const mapped = extractMappedIds(created);
    const interactionId = mapped.interaction_id;
    if (!interactionId) throw new Error('No interaction_id from upstream');

    await env.DB.prepare(
      `UPDATE tasks SET interaction_id = ?, environment_id = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(
        interactionId,
        mapped.environment_id ?? null,
        nowIso(),
        taskId,
      )
      .run();

    await setProgress(20, 'polling');

    // Poll with 12s interval; deep research needs longer window
    const maxPolls = row.type === 'deep_research' ? 80 : 40;
    let status = 'in_progress';
    let environmentId = mapped.environment_id;
    let lastPayload: unknown = created;
    const artifactIds: string[] = [];

    for (let i = 0; i < maxPolls; i++) {
      await sleep(12_000);
      const current = await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
        const adapter = new GeminiInteractionsAdapter(key.apiKey);
        return adapter.get(interactionId);
      });
      lastPayload = current;
      const m = extractMappedIds(current);
      if (m.environment_id) environmentId = m.environment_id;
      const st =
        (current as { status?: string }).status ??
        (current as { state?: string }).state ??
        'unknown';
      status = st;
      const progress = Math.min(90, 20 + Math.floor((i / maxPolls) * 70));
      await setProgress(progress, `status=${st}`);

      if (isTerminalUpstreamStatus(String(st))) {
        break;
      }
    }

    const ok = isSuccessUpstreamStatus(String(status));
    const outputText = extractUpstreamOutput(lastPayload);
    const arts = new ArtifactService(env);

    // Archive sandbox if we have environment
    if (environmentId && ok) {
      try {
        await setProgress(92, 'archiving sandbox');
        const dl = await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
          const adapter = new GeminiInteractionsAdapter(key.apiKey);
          return adapter.downloadEnvironment(environmentId!);
        });
        const buf = await dl.arrayBuffer();
        const archived = await arts.putArchive({
          projectId: row.project_id,
          taskId,
          body: buf,
        });
        artifactIds.push(archived.artifact_id);
        await env.DB.prepare(
          `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
           VALUES (?, ?, 'task.artifact', ?, ?)`,
        )
          .bind(
            makeId('evt'),
            taskId,
            JSON.stringify({
              artifact_id: archived.artifact_id,
              kind: 'archive',
              workspace_hint: 'data',
            }),
            nowIso(),
          )
          .run();
      } catch (archiveErr) {
        await env.DB.prepare(
          `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
           VALUES (?, ?, 'task.log', ?, ?)`,
        )
          .bind(
            makeId('evt'),
            taskId,
            JSON.stringify({
              level: 'warn',
              message:
                archiveErr instanceof Error
                  ? archiveErr.message
                  : 'archive failed',
            }),
            nowIso(),
          )
          .run();
      }
    }

    // Persist markdown report as derived artifact (even if archive fails)
    if (ok && outputText) {
      try {
        const reportName =
          row.type === 'deep_research'
            ? `deep-research-${Date.now()}.md`
            : `task-report-${Date.now()}.md`;
        const derived = await arts.putDerivedText({
          projectId: row.project_id,
          taskId,
          filename: reportName,
          text: outputText,
        });
        artifactIds.push(derived.artifact_id);
        await env.DB.prepare(
          `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
           VALUES (?, ?, 'task.artifact', ?, ?)`,
        )
          .bind(
            makeId('evt'),
            taskId,
            JSON.stringify({
              artifact_id: derived.artifact_id,
              kind: 'derived',
              workspace_hint: 'papers',
              filename: reportName,
            }),
            nowIso(),
          )
          .run();
      } catch {
        // non-fatal
      }
    }

    const resultPayload = {
      output_text: outputText.slice(0, 100_000),
      artifact_ids: artifactIds,
      environment_id: environmentId ?? null,
      upstream_status: status,
    };

    if (ok) {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE tasks SET status = 'succeeded', progress = 100, message = ?, environment_id = ?, result_json = ?, updated_at = ? WHERE id = ?`,
        ).bind(
          outputText ? outputText.slice(0, 500) : String(status),
          environmentId ?? null,
          JSON.stringify(resultPayload),
          nowIso(),
          taskId,
        ),
        env.DB.prepare(
          `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
           VALUES (?, ?, 'task.completed', ?, ?)`,
        ).bind(
          makeId('evt'),
          taskId,
          JSON.stringify({
            status: 'succeeded',
            artifact_ids: artifactIds,
            has_output: Boolean(outputText),
          }),
          nowIso(),
        ),
      ]);
    } else {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE tasks SET status = 'failed', message = ?, error_json = ?, result_json = ?, updated_at = ? WHERE id = ?`,
        ).bind(
          `upstream status=${status}`,
          JSON.stringify({ status }),
          JSON.stringify(resultPayload),
          nowIso(),
          taskId,
        ),
        env.DB.prepare(
          `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
           VALUES (?, ?, 'task.failed', ?, ?)`,
        ).bind(
          makeId('evt'),
          taskId,
          JSON.stringify({ code: 'UPSTREAM_ERROR', message: String(status) }),
          nowIso(),
        ),
      ]);
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE tasks SET status = 'failed', error_json = ?, message = ?, updated_at = ? WHERE id = ?`,
      ).bind(JSON.stringify({ message }), message, nowIso(), taskId),
      env.DB.prepare(
        `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
         VALUES (?, ?, 'task.failed', ?, ?)`,
      ).bind(
        makeId('evt'),
        taskId,
        JSON.stringify({ code: 'INTERNAL_ERROR', message }),
        nowIso(),
      ),
    ]);
  }
}
