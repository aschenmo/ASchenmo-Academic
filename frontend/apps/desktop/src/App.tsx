import { useEffect, useMemo, useState } from 'react';
import { ChatView } from './views/ChatView';
import { TasksView } from './views/TasksView';
import { ApprovalsView } from './views/ApprovalsView';
import { UploadView } from './views/UploadView';
import { SettingsView } from './views/SettingsView';
import { LogsView } from './views/LogsView';
import { WorkspaceView } from './views/WorkspaceView';
import { VizStudioView } from './views/VizStudioView';
import {
  getConfig,
  getSession,
  isConfigured,
  newSessionId,
  setSession,
} from './stores/session';
import {
  getCachedModels,
  refreshModels,
  type ModelsCache,
} from './stores/models';
import type { CatalogModel, ModelKind } from './api/models';
import { kindLabel } from './api/models';
import { load, remove, save } from './lib/storage';
import { logger } from './lib/logger';
import { showToast } from './lib/toast';
import { resetSessionKey } from './api/sessionKey';
import { subscribeViz } from './lib/vizBus';
import './App.css';

export type ViewId =
  | 'chat'
  | 'tasks'
  | 'workspace'
  | 'approvals'
  | 'upload'
  | 'settings'
  | 'logs'
  | 'viz';

type SessionItem = {
  id: string;
  title: string;
  updatedAt: string;
};

const NAV: Array<{ id: ViewId; icon: string; label: string }> = [
  { id: 'chat', icon: 'bi-chat-square-text', label: '智能对话' },
  { id: 'viz', icon: 'bi-bar-chart-line', label: '科研图表' },
  { id: 'tasks', icon: 'bi-list-task', label: '长任务' },
  { id: 'workspace', icon: 'bi-folder2-open', label: '工作区' },
  { id: 'approvals', icon: 'bi-shield-check', label: '审批' },
  { id: 'upload', icon: 'bi-cloud-arrow-up', label: '上传' },
  { id: 'logs', icon: 'bi-terminal', label: '调试日志' },
  { id: 'settings', icon: 'bi-gear', label: '设置' },
];

const TITLES: Record<ViewId, string> = {
  chat: '智能对话',
  viz: '科研图表 Studio',
  tasks: '长任务',
  workspace: '五目录工作区',
  approvals: '审批中心',
  upload: '产物上传',
  logs: '调试日志',
  settings: '设置',
};

function loadSessions(): SessionItem[] {
  return load<SessionItem[]>('session_list', []);
}

function groupModels(list: CatalogModel[]): Array<{
  kind: ModelKind;
  items: CatalogModel[];
}> {
  const order: ModelKind[] = ['agent', 'chat', 'web', 'embedding'];
  return order
    .map((kind) => ({
      kind,
      items: list.filter((m) => m.kind === kind),
    }))
    .filter((g) => g.items.length > 0);
}

export default function App() {
  const [view, setView] = useState<ViewId>(
    isConfigured() ? 'chat' : 'settings',
  );
  const [collapsed, setCollapsed] = useState(false);
  const [tick, setTick] = useState(0);
  const [sessions, setSessions] = useState<SessionItem[]>(loadSessions);
  const [search, setSearch] = useState('');
  const [chatTitle, setChatTitle] = useState('未命名会话');
  const [modelsCache, setModelsCache] = useState<ModelsCache>(() =>
    getCachedModels(),
  );
  const [modelsBusy, setModelsBusy] = useState(false);

  const cfg = useMemo(() => getConfig(), [tick]);
  const session = useMemo(() => getSession(), [tick]);

  useEffect(() => {
    logger.info('app', 'desktop UI mounted', {
      baseUrl: getConfig().baseUrl,
      hasToken: Boolean(getConfig().token),
      sessionId: getSession().sessionId,
    });
  }, []);

  // Auto-pull models when configured (Cherry-style)
  useEffect(() => {
    if (!isConfigured()) return;
    let cancelled = false;
    setModelsBusy(true);
    void refreshModels()
      .then((c) => {
        if (!cancelled) setModelsCache(c);
      })
      .finally(() => {
        if (!cancelled) setModelsBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cfg.baseUrl, cfg.token, tick]);

  const modelGroups = useMemo(
    () => groupModels(modelsCache.data),
    [modelsCache],
  );

  const onRefreshModels = async () => {
    if (!isConfigured()) {
      showToast('请先配置 Gateway Token', 'err');
      return;
    }
    setModelsBusy(true);
    try {
      const c = await refreshModels();
      setModelsCache(c);
      showToast(
        `已拉取 ${c.data.length} 个模型${c.meta?.new_api ? '（含 New API）' : ''}`,
        'ok',
      );
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setModelsBusy(false);
    }
  };

  const onPickModel = (id: string) => {
    const m = modelsCache.data.find((x) => x.id === id);
    const chatMode =
      m?.kind === 'agent' ? 'interactions' : ('chat' as const);
    // embedding: still selectable but chat will warn via meta; use for future
    setSession({ agent: id, chatMode });
    setTick((n) => n + 1);
    logger.info('models', 'pick', { id, kind: m?.kind, chatMode });
  };

  const filtered = sessions.filter((s) =>
    s.title.toLowerCase().includes(search.toLowerCase()),
  );

  const persistSessions = (list: SessionItem[]) => {
    // D6 修复：被 30 条上限挤掉的会话，其聊天线程 key 同步清除，避免 localStorage 无限残留
    const prev = loadSessions();
    const keepIds = new Set(list.map((s) => s.id));
    for (const old of prev) {
      if (!keepIds.has(old.id)) {
        remove(`chat_thread:${old.id}`);
      }
    }
    setSessions(list);
    save('session_list', list);
  };

  const createLocalSession = () => {
    // New chat → allow next request to pick a new sticky Gemini key
    void resetSessionKey().catch(() => undefined);
    const s = newSessionId();
    const item: SessionItem = {
      id: s.sessionId,
      title: `会话 ${new Date().toLocaleTimeString()}`,
      updatedAt: new Date().toISOString(),
    };
    persistSessions([item, ...sessions.filter((x) => x.id !== item.id)].slice(0, 30));
    setChatTitle(item.title);
    setTick((n) => n + 1);
    setView('chat');
    logger.info('session', 'new local session', { id: item.id });
  };

  const selectSession = (id: string) => {
    setSession({ sessionId: id });
    const found = sessions.find((s) => s.id === id);
    setChatTitle(found?.title ?? '会话');
    setTick((n) => n + 1);
    setView('chat');
    logger.info('session', 'switch', { id });
  };

  const ensureSessionListed = (title?: string) => {
    const id = getSession().sessionId;
    const list = loadSessions();
    if (list.some((s) => s.id === id)) return;
    const item: SessionItem = {
      id,
      title: title ?? `会话 ${id.slice(0, 8)}`,
      updatedAt: new Date().toISOString(),
    };
    persistSessions([item, ...list].slice(0, 30));
  };

  useEffect(() => {
    ensureSessionListed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renameSession = (id: string, oldTitle: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const newTitle = window.prompt('重命名会话', oldTitle);
    if (!newTitle || newTitle === oldTitle) return;
    const list = loadSessions();
    const mapped = list.map((s) => (s.id === id ? { ...s, title: newTitle } : s));
    persistSessions(mapped);
  };

  const deleteSession = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('确认删除该会话记录？')) return;
    const list = loadSessions();
    persistSessions(list.filter((s) => s.id !== id));
    if (session.sessionId === id) {
      createLocalSession();
    }
  };

  useEffect(() => {
    const unsub = subscribeViz(() => {
      setView('viz');
    });
    return unsub;
  }, []);

  return (
    <div id="app" className={collapsed ? 'sidebar-collapsed' : ''}>
      <aside id="sidebar">
        <div className="sidebar-logo">
          <i className="bi bi-box-fill" />
          <span>Antigravity</span>
        </div>

        <div className="sidebar-nav">
          {NAV.map((n) => (
            <button
              key={n.id}
              type="button"
              className={`nav-item${view === n.id ? ' active' : ''}`}
              onClick={() => setView(n.id)}
            >
              <i className={`bi ${n.icon}`} />
              {n.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="sidebar-new-chat"
          onClick={createLocalSession}
        >
          <i className="bi bi-plus-lg" /> 新建对话
        </button>

        <div className="session-search-wrap">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索会话…"
          />
          <i className="bi bi-search" />
        </div>

        <div className="session-list">
          {filtered.length === 0 && (
            <div className="muted small" style={{ padding: '8px 10px' }}>
              暂无本地会话记录
            </div>
          )}
          {filtered.map((s) => (
            <div
              key={s.id}
              className={`session-item flex-between ${
                s.id === session.sessionId ? ' active' : ''
              }`}
              onClick={() => selectSession(s.id)}
              style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}
            >
              <div style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <i className="bi bi-chat-left-text" style={{ marginRight: 6 }} />
                <span>{s.title}</span>
              </div>
              <div className="session-actions" style={{ display: 'flex', gap: 4 }}>
                <i className="bi bi-pencil-square" onClick={(e) => renameSession(s.id, s.title, e)} title="重命名" />
                <i className="bi bi-trash" onClick={(e) => deleteSession(s.id, e)} title="删除" />
              </div>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <div className={cfg.token ? 'ok-text' : 'error-text'}>
            {cfg.token ? '● Token 已配置' : '○ 未配置 Token'}
          </div>
          <div>{cfg.baseUrl || '—'}</div>
          <code>{session.sessionId.slice(0, 18)}…</code>
        </div>
      </aside>

      <main id="main">
        {!isConfigured() && view !== 'settings' && (
          <div className="banner">
            请先在「设置」填写 Gateway Token 与 Base URL。
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setView('settings')}
            >
              去设置
            </button>
          </div>
        )}

        <div className="top-header">
          <div className="header-left">
            <button
              type="button"
              className="sidebar-toggle-btn"
              title="折叠边栏"
              onClick={() => setCollapsed((c) => !c)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="9" y1="3" x2="9" y2="21" />
                <path d="M16 15l-3-3 3-3" />
              </svg>
            </button>
            <span>
              {view === 'chat' ? chatTitle : TITLES[view]}
            </span>
          </div>
          <div className="header-right">
            <span className={`status-pill${cfg.token ? ' ok' : ''}`}>
              <span className="dot" />
              {cfg.baseUrl.replace(/^https?:\/\//, '').slice(0, 28) || '未配置'}
            </span>
            {view === 'chat' && (
              <>
                <select
                  className="model-select model-select-wide"
                  value={
                    modelsCache.data.some((m) => m.id === session.agent)
                      ? session.agent
                      : modelsCache.data[0]?.id ?? session.agent
                  }
                  onChange={(e) => onPickModel(e.target.value)}
                  title={
                    modelsCache.meta?.new_api
                      ? `New API: ${modelsCache.meta.new_api_base ?? 'ok'}`
                      : '本地缓存 / 静态列表'
                  }
                >
                  {modelGroups.map((g) => (
                    <optgroup key={g.kind} label={kindLabel(g.kind)}>
                      {g.items.map((m) => (
                        <option key={m.id} value={m.id}>
                          {(m.label && m.label !== m.id
                            ? `${m.label} · ${m.id}`
                            : m.id
                          ).slice(0, 72)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-icon"
                  title="从网关刷新模型列表（New API + Agent）"
                  disabled={modelsBusy}
                  onClick={() => void onRefreshModels()}
                >
                  <i
                    className={`bi bi-arrow-repeat${modelsBusy ? ' spin' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  title="新建会话"
                  onClick={createLocalSession}
                >
                  <i className="bi bi-plus-lg" />
                </button>
              </>
            )}
          </div>
        </div>

        <div className={`view-pane${view === 'chat' ? ' active' : ''}`}>
          <ChatView key={session.sessionId} onActivity={ensureSessionListed} tick={tick} />
        </div>
        <div className={`view-pane${view === 'viz' ? ' active' : ''}`}>
          <VizStudioView />
        </div>
        <div className={`view-pane${view === 'tasks' ? ' active' : ''}`}>
          <TasksView />
        </div>
        <div className={`view-pane${view === 'workspace' ? ' active' : ''}`}>
          <WorkspaceView />
        </div>
        <div className={`view-pane${view === 'approvals' ? ' active' : ''}`}>
          <ApprovalsView />
        </div>
        <div className={`view-pane${view === 'upload' ? ' active' : ''}`}>
          <UploadView />
        </div>
        <div className={`view-pane${view === 'logs' ? ' active' : ''}`}>
          <LogsView />
        </div>
        <div className={`view-pane${view === 'settings' ? ' active' : ''}`}>
          <SettingsView onSaved={() => setTick((n) => n + 1)} />
        </div>
      </main>
    </div>
  );
}
