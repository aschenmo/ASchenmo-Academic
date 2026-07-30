import { useEffect, useState } from 'react';
import {
  clearLogs,
  getLogs,
  subscribeLogs,
  type LogEntry,
} from '../lib/logger';

export function LogsView() {
  const [logs, setLogs] = useState<LogEntry[]>(getLogs);
  const [filter, setFilter] = useState('');
  const [level, setLevel] = useState<'all' | LogEntry['level']>('all');
  const [fileTail, setFileTail] = useState<string>('');

  useEffect(() => subscribeLogs(setLogs), []);

  const refreshFile = async () => {
    try {
      const res = await fetch('/__debug_log');
      const data = (await res.json()) as { lines?: string[]; count?: number };
      setFileTail(
        (data.lines ?? [])
          .map((l) => {
            try {
              const o = JSON.parse(l) as LogEntry;
              return `${o.ts} ${o.level} [${o.scope}] ${o.message}`;
            } catch {
              return l;
            }
          })
          .join('\n'),
      );
    } catch {
      setFileTail('(dev 文件日志不可用：请用 npm run dev 启动)');
    }
  };

  useEffect(() => {
    void refreshFile();
    const t = setInterval(() => void refreshFile(), 3000);
    return () => clearInterval(t);
  }, []);

  const shown = logs.filter((l) => {
    if (level !== 'all' && l.level !== level) return false;
    if (!filter) return true;
    const q = filter.toLowerCase();
    return (
      l.message.toLowerCase().includes(q) ||
      l.scope.toLowerCase().includes(q) ||
      JSON.stringify(l.data ?? '')
        .toLowerCase()
        .includes(q)
    );
  });

  return (
    <div className="content-scroll">
      <div className="content-inner">
        <div className="card">
          <div className="btn-row" style={{ justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0 }}>调试日志</h3>
            <div className="btn-row">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void refreshFile()}
              >
                刷新文件
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  clearLogs();
                  setFileTail('');
                }}
              >
                清空
              </button>
            </div>
          </div>
          <p className="muted small">
            内存 + localStorage + 开发服务器落盘{' '}
            <code>apps/desktop/debug.log</code>
            （供后台排查）。敏感 Token 会脱敏。
          </p>
          <div className="btn-row" style={{ marginBottom: 12 }}>
            <input
              className="form-input"
              style={{ maxWidth: 280 }}
              placeholder="过滤…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <select
              className="form-select"
              style={{ maxWidth: 140 }}
              value={level}
              onChange={(e) =>
                setLevel(e.target.value as 'all' | LogEntry['level'])
              }
            >
              <option value="all">全部级别</option>
              <option value="debug">debug</option>
              <option value="info">info</option>
              <option value="warn">warn</option>
              <option value="error">error</option>
            </select>
            <span className="muted small">{shown.length} / {logs.length}</span>
          </div>
          <div className="log-box" style={{ maxHeight: 360 }}>
            {shown.length === 0 && <div>暂无日志</div>}
            {[...shown].reverse().map((l) => (
              <div key={l.id} className="log-line">
                <span>{l.ts.slice(11, 19)}</span>
                <span className={`lvl-${l.level}`}>{l.level}</span>
                <span>{l.scope}</span>
                <span>
                  {l.message}
                  {l.data != null
                    ? ` ${JSON.stringify(l.data).slice(0, 180)}`
                    : ''}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3>磁盘日志尾部 (debug.log)</h3>
          <pre
            className="log-box"
            style={{ maxHeight: 240, whiteSpace: 'pre-wrap' }}
          >
            {fileTail || '—'}
          </pre>
        </div>
      </div>
    </div>
  );
}
