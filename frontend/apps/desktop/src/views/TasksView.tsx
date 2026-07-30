import { useEffect, useRef, useState } from 'react';
import { cancelTask, createTask, getTask, type Task, type TaskType } from '../api/tasks';
import { downloadUrl } from '../api/artifacts';
import { subscribeTaskEvents } from '../api/sse';
import { getConfig, getSession } from '../stores/session';
import { importTextToWorkspace, type WorkspaceDir } from '../lib/workspace';
import { load, save } from '../lib/storage';
import { logger } from '../lib/logger';
import { showToast } from '../lib/toast';

type LogLine = { id: string; event: string; message: string; at: string };

/** D9: 本地持久化的最近任务记录（最多 20 条），刷新页面不丢 */
type TaskHistoryItem = {
  id: string;
  type: string;
  status: string;
  promptSnippet: string;
  createdAt: string;
};

const PRESETS: Record<
  TaskType,
  { label: string; prompt: string; tip: string }
> = {
  deep_research: {
    label: 'Deep Research',
    prompt:
      '用中文简要调研：Gemini Managed Agents（Antigravity）在学术文献综述中的适用场景与限制。输出结构化要点与参考来源（尽量短，便于联调）。',
    tip: '长时多步检索；完成后会尝试 R2 归档沙箱 + 报告 md',
  },
  agent_run: {
    label: 'Agent 沙箱运行',
    prompt:
      '在沙盒中创建 /workspace/note.txt，写入 GATEWAY_OK，然后 cat 该文件并回复确认。',
    tip: '快速验证 Interactions + 可选归档',
  },
  data_profile: {
    label: '数据画像 / 清洗计划',
    prompt:
      '假设有一张含缺失值的血压测量 CSV，请给出清洗计划与 pandas 伪代码，写入报告要点。',
    tip: '会触发高风险检测若 extra 含删行动作；普通 prompt 直接跑 agent',
  },
  archive_sandbox: {
    label: '仅归档沙箱',
    prompt: '',
    tip: '需要已有 environment_id（从上次任务复制）',
  },
};

export function TasksView() {
  const [type, setType] = useState<TaskType>('deep_research');
  const [prompt, setPrompt] = useState(PRESETS.deep_research.prompt);
  const [envIdInput, setEnvIdInput] = useState('');
  const [taskId, setTaskId] = useState<string | null>(null);
  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [task, setTask] = useState<Task | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // D9: 最近任务历史（localStorage 持久化）
  const [history, setHistory] = useState<TaskHistoryItem[]>(() =>
    load<TaskHistoryItem[]>('task_history', []),
  );

  useEffect(() => () => abortRef.current?.abort(), []);

  const pushHistory = (item: TaskHistoryItem) => {
    setHistory((prev) => {
      const next = [item, ...prev.filter((x) => x.id !== item.id)].slice(0, 20);
      save('task_history', next);
      return next;
    });
  };

  // 当前任务状态变化时同步回写历史条目
  useEffect(() => {
    if (!taskId || status === 'idle') return;
    setHistory((prev) => {
      const idx = prev.findIndex((x) => x.id === taskId);
      if (idx < 0 || prev[idx].status === status) return prev;
      const next = [...prev];
      next[idx] = { ...next[idx], status };
      save('task_history', next);
      return next;
    });
  }, [status, taskId]);

  const resumeTask = (id: string) => {
    setTaskId(id);
    setLogs([]);
    setErr(null);
    void refreshTask(id)
      .then(() => startSse(id))
      .catch((e) => {
        const msg = e instanceof Error ? e.message : String(e);
        setErr(msg);
      });
  };

  const removeHistoryItem = (id: string) => {
    setHistory((prev) => {
      const next = prev.filter((x) => x.id !== id);
      save('task_history', next);
      return next;
    });
  };

  useEffect(() => {
    setPrompt(PRESETS[type].prompt);
  }, [type]);

  const appendLog = (event: string, data: unknown) => {
    const message =
      typeof data === 'string' ? data : JSON.stringify(data).slice(0, 500);
    setLogs((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        event,
        message,
        at: new Date().toLocaleTimeString(),
      },
    ]);
    logger.debug('task-sse', event, data);
    if (data && typeof data === 'object') {
      const o = data as Record<string, unknown>;
      if (typeof o.progress === 'number') setProgress(o.progress);
      if (typeof o.message === 'string') setMessage(o.message);
      if (typeof o.status === 'string') setStatus(o.status);
    }
    if (event === 'task.completed') {
      setStatus((data as { status?: string }).status ?? 'succeeded');
      setProgress(100);
    }
    if (event === 'task.failed') setStatus('failed');
    if (event === 'task.approval_required') setStatus('waiting_approval');
  };

  const refreshTask = async (id: string) => {
    const t = await getTask(id);
    setTask(t);
    setStatus(t.status);
    setProgress(t.progress ?? 0);
    setMessage(t.message ?? '');
    return t;
  };

  const startSse = (id: string) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    logger.info('task', 'subscribe SSE', { taskId: id });
    void subscribeTaskEvents(
      id,
      {
        onEvent: (event, data) => appendLog(event, data),
        onError: (e) => {
          const msg = e instanceof Error ? e.message : String(e);
          setErr(msg);
          logger.error('task', 'SSE error', { error: msg });
        },
        onDone: () => {
          void refreshTask(id)
            .then((t) => logger.info('task', 'final state', t))
            .catch(() => undefined);
        },
      },
      { signal: ac.signal },
    );
  };

  const create = async () => {
    setBusy(true);
    setErr(null);
    setLogs([]);
    setProgress(0);
    setTask(null);
    try {
      logger.info('task', 'create', { type, prompt: prompt.slice(0, 80) });
      const extra: Record<string, unknown> = {};
      if (type === 'archive_sandbox') {
        if (!envIdInput.trim()) {
          throw new Error('archive_sandbox 需要 environment_id');
        }
        extra.environment_id = envIdInput.trim();
      }
      if (type === 'deep_research') {
        extra.agent = 'deep-research-preview-04-2026';
      }
      const res = await createTask({
        type,
        prompt: type === 'archive_sandbox' ? 'archive' : prompt,
        agent:
          type === 'deep_research'
            ? 'deep-research-preview-04-2026'
            : getSession().agent,
        extra,
      });
      setTaskId(res.task_id);
      setStatus(res.status);
      pushHistory({
        id: res.task_id,
        type,
        status: res.status,
        promptSnippet: (type === 'archive_sandbox' ? envIdInput : prompt).slice(0, 40),
        createdAt: new Date().toLocaleString(),
      });
      startSse(res.task_id);
      showToast(`任务已创建 ${res.task_id.slice(0, 12)}…`, 'ok');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(msg);
      logger.error('task', 'create failed', { error: msg });
      showToast(msg, 'err');
    } finally {
      setBusy(false);
    }
  };

  const createRisky = async () => {
    setBusy(true);
    setErr(null);
    setLogs([]);
    try {
      const res = await createTask({
        type: 'data_profile',
        prompt: 'clean data',
        extra: {
          action: 'drop_duplicates',
          summary: '将删除约 10 行重复数据（调试审批）',
        },
      });
      setTaskId(res.task_id);
      setStatus(res.status);
      pushHistory({
        id: res.task_id,
        type: 'data_profile',
        status: res.status,
        promptSnippet: '模拟高风险审批（删行调试）',
        createdAt: new Date().toLocaleString(),
      });
      logger.info('task', 'risky task created', res);
      if (res.status !== 'waiting_approval') startSse(res.task_id);
      else showToast('已进入 waiting_approval', 'ok');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(msg);
      logger.error('task', 'risky create failed', { error: msg });
    } finally {
      setBusy(false);
    }
  };

  const downloadArtifact = async (artifactId: string) => {
    try {
      let url = await downloadUrl(artifactId);
      const cfg = getConfig();
      // direct-download needs auth — open via fetch blob
      if (url.includes('/direct-download') || url.startsWith(cfg.baseUrl)) {
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${cfg.token}` },
        });
        if (!res.ok) throw new Error(`download ${res.status}`);
        const blob = await res.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `artifact-${artifactId.slice(0, 8)}`;
        a.click();
        URL.revokeObjectURL(a.href);
      } else {
        window.open(url, '_blank');
      }
      showToast('开始下载产物', 'ok');
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'err');
    }
  };

  const importResult = (dir: WorkspaceDir) => {
    const text =
      (task?.result as { output_text?: string } | null)?.output_text ??
      task?.message ??
      '';
    if (!text) {
      showToast('暂无 output_text 可导入', 'err');
      return;
    }
    const name =
      type === 'deep_research'
        ? `deep-research-${Date.now()}.md`
        : `task-${taskId?.slice(0, 8) ?? 'out'}.md`;
    importTextToWorkspace(getSession().projectId, dir, name, text, {
      artifactId: task?.artifact_ids?.[0],
      source: `task:${taskId}`,
    });
    showToast(`已导入工作区 /${dir}`, 'ok');
  };

  return (
    <div className="content-scroll">
      <div className="content-inner">
        <div className="card">
          <h3>创建任务（Deep Research / 沙箱 / 归档）</h3>
          <div className="form-group">
            <label className="form-label">类型</label>
            <select
              className="form-select"
              value={type}
              onChange={(e) => setType(e.target.value as TaskType)}
            >
              {(Object.keys(PRESETS) as TaskType[]).map((k) => (
                <option key={k} value={k}>
                  {PRESETS[k].label} ({k})
                </option>
              ))}
            </select>
            <p className="muted small">{PRESETS[type].tip}</p>
          </div>
          {type === 'archive_sandbox' ? (
            <div className="form-group">
              <label className="form-label">environment_id</label>
              <input
                className="form-input"
                value={envIdInput}
                onChange={(e) => setEnvIdInput(e.target.value)}
                placeholder="env_… 或 environment-…"
              />
            </div>
          ) : (
            <div className="form-group">
              <label className="form-label">Prompt</label>
              <textarea
                className="form-textarea"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={5}
              />
            </div>
          )}
          {err && <p className="error-text">{err}</p>}
          <div className="btn-row">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void create()}
            >
              创建并订阅 SSE
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void createRisky()}
            >
              模拟高风险审批
            </button>
            {taskId && (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void refreshTask(taskId)}
              >
                刷新状态
              </button>
            )}
            {taskId &&
              !['succeeded', 'failed', 'cancelled', 'idle'].includes(status) && (
                <button
                  type="button"
                  className="btn-danger"
                  disabled={busy}
                  onClick={() => {
                    if (!taskId) return;
                    void cancelTask(taskId).then((t) => {
                      setStatus(t.status);
                      abortRef.current?.abort();
                    });
                  }}
                >
                  取消
                </button>
              )}
          </div>
        </div>

        {/* D9: 最近任务历史 —— 刷新/换页后可点击恢复订阅，不再"一次性发射台" */}
        {history.length > 0 && (
          <div className="card">
            <h3>最近任务（点击恢复）</h3>
            <ul className="task-history-list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {history.map((h) => (
                <li
                  key={h.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 0',
                    borderBottom: '1px solid var(--border-color, #eee)',
                  }}
                >
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ flexShrink: 0, padding: '2px 10px', fontSize: 12 }}
                    onClick={() => resumeTask(h.id)}
                    title={`恢复任务 ${h.id}`}
                  >
                    {h.type}
                  </button>
                  <span
                    className="small muted"
                    style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    title={h.promptSnippet}
                  >
                    {h.promptSnippet || h.id.slice(0, 16)}
                  </span>
                  <span className={`small ${['succeeded'].includes(h.status) ? 'success-text' : ['failed', 'cancelled'].includes(h.status) ? 'error-text' : 'muted'}`}>
                    {h.status}
                  </span>
                  <span className="small muted" style={{ flexShrink: 0 }}>{h.createdAt}</span>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ padding: '0 6px', fontSize: 12 }}
                    title="从历史中移除"
                    onClick={() => removeHistoryItem(h.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="card">
          <h3>进度与产物</h3>
          {!taskId ? (
            <p className="muted">尚未创建任务</p>
          ) : (
            <>
              <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                <span>
                  状态: <b>{status}</b>
                </span>
                <code className="small muted">{taskId}</code>
              </div>
              <div className="progress-bar">
                <div
                  className="progress-fill"
                  style={{ width: `${Math.min(100, progress)}%` }}
                />
              </div>
              <p className="muted small">
                {progress}% {message ? `· ${message}` : ''}
              </p>
              {task?.environment_id && (
                <p className="small">
                  environment_id:{' '}
                  <code
                    style={{ cursor: 'pointer' }}
                    title="点击复制"
                    onClick={() => {
                      void navigator.clipboard.writeText(
                        task.environment_id ?? '',
                      );
                      setEnvIdInput(task.environment_id ?? '');
                      showToast('已复制 environment_id', 'ok');
                    }}
                  >
                    {task.environment_id}
                  </code>
                </p>
              )}
              {task?.interaction_id && (
                <p className="small muted">
                  interaction: {task.interaction_id}
                </p>
              )}

              {(task?.artifacts?.length || task?.artifact_ids?.length) && (
                <div style={{ marginTop: 12 }}>
                  <h4 style={{ margin: '0 0 8px', fontSize: 14 }}>R2 产物</h4>
                  <ul className="artifact-list">
                    {(task.artifacts ?? task.artifact_ids?.map((id) => ({
                      id,
                      kind: '?',
                      filename: id,
                      size_bytes: null,
                    })) ?? []).map((a) => (
                      <li key={a.id}>
                        <span>
                          <b>{a.kind}</b> {a.filename}
                          {a.size_bytes != null ? ` (${a.size_bytes} B)` : ''}
                        </span>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '2px 8px', fontSize: 12 }}
                          onClick={() => void downloadArtifact(a.id)}
                        >
                          下载
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {status === 'succeeded' && (
                <div className="btn-row" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => importResult('papers')}
                  >
                    导入 → papers
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => importResult('manuscript')}
                  >
                    导入 → manuscript
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => importResult('data')}
                  >
                    导入 → data
                  </button>
                </div>
              )}

              {task?.result &&
                typeof task.result === 'object' &&
                (task.result as { output_text?: string }).output_text && (
                  <details style={{ marginTop: 12 }}>
                    <summary>结果预览 (output_text)</summary>
                    <pre className="log-box" style={{ whiteSpace: 'pre-wrap' }}>
                      {(
                        task.result as { output_text: string }
                      ).output_text.slice(0, 4000)}
                    </pre>
                  </details>
                )}

              <div className="log-box" style={{ marginTop: 12 }}>
                {logs.length === 0 && <div>等待 SSE 事件…</div>}
                {logs.map((l) => (
                  <div key={l.id} className="log-line">
                    <span>{l.at}</span>
                    <span className="lvl-info">{l.event}</span>
                    <span />
                    <span>{l.message}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
