import { apiJson } from './client';

export type Approval = {
  approval_id: string;
  task_id: string;
  risk_level: string;
  action: string;
  summary: string;
  diff?: unknown;
  status: string;
  decision_note?: string | null;
  decided_at?: string | null;
  created_at?: string;
};

export async function listApprovals(
  status = 'pending',
): Promise<{ items: Approval[] }> {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiJson(`/api/v1/approvals${q}`, { method: 'GET' });
}

export async function decideApproval(
  approvalId: string,
  decision: 'approve' | 'reject',
  note?: string,
): Promise<{ approval_id: string; status: string; task_id: string }> {
  return apiJson(`/api/v1/approvals/${approvalId}/decide`, {
    method: 'POST',
    body: { decision, note },
  });
}
