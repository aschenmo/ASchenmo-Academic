import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { ApprovalService } from '../services/approval-service';
import { AppError } from '../lib/errors';
import { runTaskInline } from './tasks';

const approvals = new Hono<{ Bindings: Env; Variables: AppVariables }>();

approvals.get('/', async (c) => {
  const status = c.req.query('status');
  const svc = new ApprovalService(c.env);
  const result = await svc.list(status);
  const rows = (result.results ?? []).map((r) => mapApproval(r as Record<string, unknown>));
  return c.json({ items: rows });
});

approvals.get('/:approvalId', async (c) => {
  const svc = new ApprovalService(c.env);
  const row = (await svc.get(c.req.param('approvalId'))) as Record<string, unknown>;
  return c.json(mapApproval(row));
});

approvals.post('/:approvalId/decide', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    decision?: string;
    note?: string;
  } | null;

  if (body?.decision !== 'approve' && body?.decision !== 'reject') {
    throw new AppError('VALIDATION_ERROR', 'decision must be approve|reject');
  }

  const svc = new ApprovalService(c.env);
  const result = await svc.decide(
    c.req.param('approvalId'),
    body.decision,
    body.note,
  );

  if (body.decision === 'approve') {
    // Resume task inline (Workflow waitForEvent not always available)
    c.executionCtx.waitUntil(runTaskInline(c.env, result.task_id));
  }

  return c.json(result);
});

function mapApproval(row: Record<string, unknown>) {
  return {
    approval_id: row.id,
    task_id: row.task_id,
    risk_level: row.risk_level,
    action: row.action,
    summary: row.summary,
    diff: row.diff_json
      ? JSON.parse(String(row.diff_json))
      : null,
    status: row.status,
    decision_note: row.decision_note,
    decided_at: row.decided_at,
    created_at: row.created_at,
  };
}

export default approvals;
