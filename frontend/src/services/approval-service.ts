import type { Env } from '../env';
import { AppError } from '../lib/errors';
import { id as makeId, nowIso } from '../lib/ids';

/** High-risk actions that require approval (contract 03 §8). */
export const HIGH_RISK_ACTIONS = new Set([
  'drop_duplicates',
  'drop_columns',
  'irreversible_impute',
  'overwrite_raw',
  'export_full_data',
  'delete_rows',
  'truncate_table',
]);

export class ApprovalService {
  constructor(private readonly env: Env) {}

  detectHighRisk(plan: unknown): Array<{
    action: string;
    risk_level: string;
    summary: string;
    diff?: unknown;
  }> {
    const findings: Array<{
      action: string;
      risk_level: string;
      summary: string;
      diff?: unknown;
    }> = [];

    const walk = (node: unknown) => {
      if (!node) return;
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node !== 'object') return;
      const o = node as Record<string, unknown>;
      const action =
        (typeof o.action === 'string' && o.action) ||
        (typeof o.op === 'string' && o.op) ||
        (typeof o.type === 'string' && o.type) ||
        '';
      if (action && HIGH_RISK_ACTIONS.has(action)) {
        findings.push({
          action,
          risk_level: 'high',
          summary:
            typeof o.summary === 'string'
              ? o.summary
              : `High-risk action requires approval: ${action}`,
          diff: o.diff ?? o.preview,
        });
      }
      for (const v of Object.values(o)) walk(v);
    };

    walk(plan);
    return findings;
  }

  async create(opts: {
    taskId: string;
    action: string;
    summary: string;
    riskLevel?: string;
    diff?: unknown;
  }) {
    const approvalId = makeId('appr');
    await this.env.DB.prepare(
      `INSERT INTO approvals
        (id, task_id, status, risk_level, action, summary, diff_json, created_at)
       VALUES (?, ?, 'pending', ?, ?, ?, ?, ?)`,
    )
      .bind(
        approvalId,
        opts.taskId,
        opts.riskLevel ?? 'high',
        opts.action,
        opts.summary,
        opts.diff ? JSON.stringify(opts.diff) : null,
        nowIso(),
      )
      .run();

    await this.env.DB.prepare(
      `UPDATE tasks SET status = 'waiting_approval', updated_at = ? WHERE id = ?`,
    )
      .bind(nowIso(), opts.taskId)
      .run();

    const eventId = makeId('evt');
    await this.env.DB.prepare(
      `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
       VALUES (?, ?, 'task.approval_required', ?, ?)`,
    )
      .bind(
        eventId,
        opts.taskId,
        JSON.stringify({
          approval_id: approvalId,
          summary: opts.summary,
          action: opts.action,
        }),
        nowIso(),
      )
      .run();

    return { approval_id: approvalId };
  }

  async list(status?: string) {
    if (status) {
      return this.env.DB.prepare(
        `SELECT * FROM approvals WHERE status = ? ORDER BY created_at DESC LIMIT 100`,
      )
        .bind(status)
        .all();
    }
    return this.env.DB.prepare(
      `SELECT * FROM approvals ORDER BY created_at DESC LIMIT 100`,
    ).all();
  }

  async get(approvalId: string) {
    const row = await this.env.DB.prepare(
      `SELECT * FROM approvals WHERE id = ?`,
    )
      .bind(approvalId)
      .first();
    if (!row) throw new AppError('NOT_FOUND', 'Approval not found');
    return row;
  }

  async decide(
    approvalId: string,
    decision: 'approve' | 'reject',
    note?: string,
  ) {
    const row = await this.get(approvalId) as {
      id: string;
      task_id: string;
      status: string;
    };

    if (row.status !== 'pending') {
      throw new AppError('CONFLICT', `Approval already ${row.status}`);
    }

    const status = decision === 'approve' ? 'approved' : 'rejected';
    await this.env.DB.batch([
      this.env.DB.prepare(
        `UPDATE approvals SET status = ?, decision_note = ?, decided_at = ? WHERE id = ?`,
      ).bind(status, note ?? null, nowIso(), approvalId),
      this.env.DB.prepare(
        `INSERT INTO audit_logs (id, actor, action, resource_type, resource_id, meta_json, created_at)
         VALUES (?, ?, ?, 'approval', ?, ?, ?)`,
      ).bind(
        makeId('aud'),
        'user',
        `approval.${decision}`,
        approvalId,
        JSON.stringify({ task_id: row.task_id, note }),
        nowIso(),
      ),
    ]);

    if (decision === 'approve') {
      await this.env.DB.prepare(
        `UPDATE tasks SET status = 'running', updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso(), row.task_id)
        .run();

      // Signal workflow if bound
      if (this.env.TASK_WORKFLOW) {
        try {
          // Best-effort: store decision for workflow poll
          await this.env.KEY_POOL.put(
            `approval:${approvalId}`,
            JSON.stringify({ decision, note, at: nowIso() }),
            { expirationTtl: 86400 * 7 },
          );
        } catch {
          // ignore
        }
      }
    } else {
      await this.env.DB.batch([
        this.env.DB.prepare(
          `UPDATE tasks SET status = 'cancelled', message = ?, updated_at = ? WHERE id = ?`,
        ).bind('Rejected by approval', nowIso(), row.task_id),
        this.env.DB.prepare(
          `INSERT INTO task_events (id, task_id, type, payload_json, created_at)
           VALUES (?, ?, 'task.completed', ?, ?)`,
        ).bind(
          makeId('evt'),
          row.task_id,
          JSON.stringify({ status: 'cancelled', reason: 'approval_rejected' }),
          nowIso(),
        ),
      ]);
    }

    return { approval_id: approvalId, status, task_id: row.task_id };
  }
}
