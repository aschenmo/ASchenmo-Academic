/**
 * Cloudflare Workflow for long-running tasks (Deep Research / archive).
 * Steps: running → background create → poll (12s) → archive R2 → complete.
 *
 * When Workflows binding is not configured, routes fall back to runTaskInline.
 */
import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import type { Env } from '../env';
import {
  AGENT_DEEP_RESEARCH,
  AGENT_ANTIGRAVITY,
  GeminiInteractionsAdapter,
  extractMappedIds,
} from '../adapters/gemini-interactions';
import { KeyPool, withKeyRetry } from '../services/key-pool';
import { ArtifactService } from '../services/artifact-service';
import { id as makeId, nowIso } from '../lib/ids';
import {
  extractUpstreamOutput,
  isSuccessUpstreamStatus,
  isTerminalUpstreamStatus,
} from '../lib/task-result';

export type LongTaskParams = {
  taskId: string;
  projectId: string;
  type: string;
  input: Record<string, unknown>;
};

export class LongTaskWorkflow extends WorkflowEntrypoint<Env, LongTaskParams> {
  async run(event: WorkflowEvent<LongTaskParams>, step: WorkflowStep) {
    const { taskId, projectId, type, input } = event.payload;
    const env = this.env;

    await step.do('mark-running', async () => {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE tasks SET status = 'running', progress = 5, message = 'workflow started', updated_at = ? WHERE id = ?`,
        ).bind(nowIso(), taskId),
        env.DB.prepare(
          `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
           VALUES (?, ?, 'task.progress', ?, ?)`,
        ).bind(
          makeId('evt'),
          taskId,
          JSON.stringify({ progress: 5, message: 'workflow started' }),
          nowIso(),
        ),
      ]);
    });

    // Wait if approval pending
    const approvalWait = await step.do('check-approval', async () => {
      const t = await env.DB.prepare(
        `SELECT status FROM tasks WHERE id = ?`,
      )
        .bind(taskId)
        .first<{ status: string }>();
      return t?.status ?? 'running';
    });

    if (approvalWait === 'waiting_approval') {
      // Poll KV for approval decision (Workflows waitForEvent varies by platform version)
      for (let i = 0; i < 60; i++) {
        await step.sleep(`wait-approval-${i}`, '30 seconds');
        const status = await step.do(`poll-approval-${i}`, async () => {
          const t = await env.DB.prepare(
            `SELECT status FROM tasks WHERE id = ?`,
          )
            .bind(taskId)
            .first<{ status: string }>();
          return t?.status ?? 'waiting_approval';
        });
        if (status === 'running') break;
        if (status === 'cancelled' || status === 'failed') return { status };
      }
    }

    if (type === 'archive_sandbox') {
      return await step.do('archive-only', async () => {
        const envId = String(input.environment_id ?? '');
        const pool = new KeyPool(env);
        const dl = await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
          const adapter = new GeminiInteractionsAdapter(key.apiKey);
          return adapter.downloadEnvironment(envId);
        });
        const buf = await dl.arrayBuffer();
        const arts = new ArtifactService(env);
        const archived = await arts.putArchive({
          projectId,
          taskId,
          body: buf,
        });
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE tasks SET status = 'succeeded', progress = 100, updated_at = ? WHERE id = ?`,
          ).bind(nowIso(), taskId),
          env.DB.prepare(
            `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
             VALUES (?, ?, 'task.artifact', ?, ?)`,
          ).bind(
            makeId('evt'),
            taskId,
            JSON.stringify({ artifact_id: archived.artifact_id, kind: 'archive' }),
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
        return { status: 'succeeded', artifact_id: archived.artifact_id };
      });
    }

    const interactionId = await step.do('create-interaction', async () => {
      const pool = new KeyPool(env);
      const agent =
        (typeof input.agent === 'string' && input.agent) ||
        (type === 'deep_research' ? AGENT_DEEP_RESEARCH : AGENT_ANTIGRAVITY);
      const prompt = String(input.prompt ?? input.query ?? '');
      if (!prompt) throw new Error('prompt required');

      const created = await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
        const adapter = new GeminiInteractionsAdapter(key.apiKey);
        const res = await adapter.create(
          {
            agent,
            input: [{ type: 'text', text: prompt }],
            environment: 'remote',
            background: true,
            store: true,
          },
          { stream: false },
        );
        return res.json();
      });

      const mapped = extractMappedIds(created);
      if (!mapped.interaction_id) throw new Error('no interaction_id');

      await env.DB.prepare(
        `UPDATE tasks SET interaction_id = ?, environment_id = ?, progress = 15, updated_at = ? WHERE id = ?`,
      )
        .bind(
          mapped.interaction_id,
          mapped.environment_id ?? null,
          nowIso(),
          taskId,
        )
        .run();

      return mapped.interaction_id;
    });

    // Poll loop with merged sleeps (12s)
    let finalStatus = 'unknown';
    let environmentId: string | undefined;
    let outputText = '';
    const artifactIds: string[] = [];
    const maxPolls = 100; // ~20 min

    for (let i = 0; i < maxPolls; i++) {
      await step.sleep(`poll-sleep-${i}`, '12 seconds');
      const poll = await step.do(`poll-${i}`, async () => {
        const pool = new KeyPool(env);
        const current = await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
          const adapter = new GeminiInteractionsAdapter(key.apiKey);
          return adapter.get(interactionId);
        });
        const m = extractMappedIds(current);
        const st =
          (current as { status?: string }).status ??
          (current as { state?: string }).state ??
          'unknown';
        const progress = Math.min(90, 15 + Math.floor((i / maxPolls) * 75));
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE tasks SET progress = ?, message = ?, environment_id = COALESCE(?, environment_id), updated_at = ? WHERE id = ?`,
          ).bind(
            progress,
            `status=${st}`,
            m.environment_id ?? null,
            nowIso(),
            taskId,
          ),
          env.DB.prepare(
            `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
             VALUES (?, ?, 'task.progress', ?, ?)`,
          ).bind(
            makeId('evt'),
            taskId,
            JSON.stringify({ progress, message: `status=${st}` }),
            nowIso(),
          ),
        ]);
        return {
          status: st,
          environment_id: m.environment_id,
          output_text: extractUpstreamOutput(current),
        };
      });

      finalStatus = poll.status;
      if (poll.environment_id) environmentId = poll.environment_id;
      if (poll.output_text) outputText = poll.output_text;
      if (isTerminalUpstreamStatus(String(finalStatus))) {
        break;
      }
    }

    const ok = isSuccessUpstreamStatus(String(finalStatus));

    if (ok && environmentId) {
      await step.do('archive-sandbox', async () => {
        try {
          const pool = new KeyPool(env);
          const dl = await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
            const adapter = new GeminiInteractionsAdapter(key.apiKey);
            return adapter.downloadEnvironment(environmentId!);
          });
          const buf = await dl.arrayBuffer();
          const arts = new ArtifactService(env);
          const archived = await arts.putArchive({
            projectId,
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
        } catch {
          // non-fatal
        }
      });
    }

    if (ok && outputText) {
      await step.do('store-report', async () => {
        try {
          const arts = new ArtifactService(env);
          const reportName =
            type === 'deep_research'
              ? `deep-research-${Date.now()}.md`
              : `task-report-${Date.now()}.md`;
          const derived = await arts.putDerivedText({
            projectId,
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
      });
    }

    await step.do('finalize', async () => {
      const resultPayload = {
        output_text: outputText.slice(0, 100_000),
        artifact_ids: artifactIds,
        environment_id: environmentId ?? null,
        upstream_status: finalStatus,
      };
      if (ok) {
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE tasks SET status = 'succeeded', progress = 100, message = ?, result_json = ?, updated_at = ? WHERE id = ?`,
          ).bind(
            outputText ? outputText.slice(0, 500) : String(finalStatus),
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
            `UPDATE tasks SET status = 'failed', error_json = ?, message = ?, result_json = ?, updated_at = ? WHERE id = ?`,
          ).bind(
            JSON.stringify({ status: finalStatus }),
            `upstream status=${finalStatus}`,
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
            JSON.stringify({
              code: 'UPSTREAM_ERROR',
              message: String(finalStatus),
            }),
            nowIso(),
          ),
        ]);
      }
    });

    return { status: ok ? 'succeeded' : 'failed', finalStatus, artifactIds };
  }
}
