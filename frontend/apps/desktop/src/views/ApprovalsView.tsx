import { useCallback, useEffect, useState } from 'react';
import {
  decideApproval,
  listApprovals,
  type Approval,
} from '../api/approvals';
import { logger } from '../lib/logger';

export function ApprovalsView() {
  const [items, setItems] = useState<Approval[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await listApprovals('pending');
      setItems(res.items ?? []);
      logger.info('approval', 'list', { count: res.items?.length ?? 0 });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(msg);
      logger.error('approval', 'list failed', { error: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const decide = async (id: string, decision: 'approve' | 'reject') => {
    setBusyId(id);
    try {
      await decideApproval(id, decision);
      logger.info('approval', decision, { id });
      await refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(msg);
      logger.error('approval', 'decide failed', { error: msg });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="content-scroll">
      <div className="content-inner">
        <div className="btn-row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>待审批</h3>
          <button
            type="button"
            className="btn-secondary"
            disabled={loading}
            onClick={() => void refresh()}
          >
            {loading ? '刷新中…' : '刷新'}
          </button>
        </div>
        {err && <p className="error-text">{err}</p>}
        {items.length === 0 && !loading && (
          <div className="card muted">
            暂无 pending。可在「长任务」创建高风险任务触发审批。
          </div>
        )}
        <div className="stack">
          {items.map((a) => (
            <div key={a.approval_id} className="card">
              <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                <span className={`badge${a.risk_level === 'high' ? ' high' : ''}`}>
                  {a.risk_level}
                </span>
                <code className="small muted">{a.approval_id}</code>
              </div>
              <h3 style={{ marginTop: 8 }}>{a.action}</h3>
              <p>{a.summary}</p>
              {a.diff != null && (
                <pre className="diff-box">{JSON.stringify(a.diff, null, 2)}</pre>
              )}
              <p className="muted small">task: {a.task_id}</p>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn-danger"
                  disabled={busyId === a.approval_id}
                  onClick={() => void decide(a.approval_id, 'reject')}
                >
                  拒绝
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={busyId === a.approval_id}
                  onClick={() => void decide(a.approval_id, 'approve')}
                >
                  批准
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
