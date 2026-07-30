import { useState } from 'react';
import { apiJson, healthCheck } from '../api/client';
import {
  getConfig,
  getSession,
  setConfig,
  setSession,
  type GatewayConfig,
} from '../stores/session';
import { logger } from '../lib/logger';

type Props = { onSaved?: () => void };

const PRESETS = [
  { label: '生产', url: 'https://aschenmo.dpdns.org' },
  {
    label: 'workers.dev',
    url: 'https://antigravity-gateway.luchenmo2020.workers.dev',
  },
  { label: '本地 Worker', url: 'http://127.0.0.1:8787' },
];

type ProviderInfo = {
  chat: {
    new_api: boolean;
    new_api_base: string | null;
    default_model: string;
  };
  embeddings: { available: boolean; default_model: string };
  interactions: { provider: string; note: string };
};

export function SettingsView({ onSaved }: Props) {
  const [cfg, setCfg] = useState<GatewayConfig>(getConfig());
  const [session, setSess] = useState(getSession());
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<ProviderInfo | null>(null);
  const [embedMsg, setEmbedMsg] = useState<string | null>(null);

  const save = () => {
    setConfig(cfg);
    setSession({
      projectId: session.projectId,
      agent: session.agent,
      sessionId: session.sessionId,
    });
    setMsg('已保存到本机 localStorage（不含 Gemini Key）');
    setErr(null);
    logger.info('settings', 'saved', {
      baseUrl: cfg.baseUrl,
      hasToken: Boolean(cfg.token),
      projectId: session.projectId,
      agent: session.agent,
    });
    onSaved?.();
  };

  const probe = async () => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      setConfig(cfg);
      const h = await healthCheck(cfg.baseUrl);
      setMsg(`health ok · v=${h.version ?? '?'} · ${h.time ?? ''}`);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(m);
      logger.error('settings', 'health failed', { error: m });
    } finally {
      setBusy(false);
    }
  };

  const probeProviders = async () => {
    setBusy(true);
    setErr(null);
    try {
      setConfig(cfg);
      const p = await apiJson<ProviderInfo>('/v1/providers', { method: 'GET' });
      setProviders(p);
      setMsg(
        p.chat.new_api
          ? `Chat → New API (${p.chat.default_model}) · Embeddings 可用`
          : `Chat → 直连 Gemini 池 · Embeddings ${p.embeddings.available ? '可用' : '未配置'}`,
      );
      logger.info('settings', 'providers', p);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(m);
    } finally {
      setBusy(false);
    }
  };

  const probeEmbeddings = async () => {
    setBusy(true);
    setEmbedMsg(null);
    setErr(null);
    try {
      setConfig(cfg);
      const data = await apiJson<{
        data?: Array<{ embedding?: number[] }>;
        model?: string;
      }>('/v1/embeddings', {
        method: 'POST',
        body: {
          input: 'antigravity workspace embedding smoke',
          model: providers?.embeddings.default_model,
        },
      });
      const dim = data.data?.[0]?.embedding?.length ?? 0;
      setEmbedMsg(
        `embeddings ok · model=${data.model ?? '?'} · dim=${dim}`,
      );
      logger.info('settings', 'embeddings ok', { dim });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setEmbedMsg(null);
      setErr(m);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="content-scroll">
      <div className="content-inner">
        <div className="card">
          <h3>网关连接</h3>
          <p className="muted small">
            只配置 Gateway Token。禁止填写 Gemini / R2 长期密钥。
            New API（llm.aschenmo…）在 Workers Secrets 配置，不在此填写。
          </p>

          <div className="form-group">
            <label className="form-label">Base URL</label>
            <input
              className="form-input"
              value={cfg.baseUrl}
              onChange={(e) => setCfg({ ...cfg, baseUrl: e.target.value })}
            />
          </div>
          <div className="preset-row">
            {PRESETS.map((p) => (
              <button
                key={p.url}
                type="button"
                className="btn-secondary"
                onClick={() => setCfg({ ...cfg, baseUrl: p.url })}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="form-group">
            <label className="form-label">Gateway Token</label>
            <input
              className="form-input"
              type="password"
              autoComplete="off"
              value={cfg.token}
              onChange={(e) => setCfg({ ...cfg, token: e.target.value })}
              placeholder="仅填网关 Bearer"
            />
          </div>

          <div className="form-group">
            <label className="form-label">Project ID</label>
            <input
              className="form-input"
              value={session.projectId}
              onChange={(e) =>
                setSess({ ...session, projectId: e.target.value })
              }
            />
          </div>

          <div className="form-group">
            <label className="form-label">Agent</label>
            <select
              className="form-select"
              value={session.agent}
              onChange={(e) => setSess({ ...session, agent: e.target.value })}
            >
              <option value="antigravity-preview-05-2026">
                antigravity-preview-05-2026
              </option>
              <option value="deep-research-preview-04-2026">
                deep-research-preview-04-2026
              </option>
              <option value="deep-research-max-preview-04-2026">
                deep-research-max-preview-04-2026
              </option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">Session ID</label>
            <input
              className="form-input"
              value={session.sessionId}
              onChange={(e) =>
                setSess({ ...session, sessionId: e.target.value })
              }
            />
          </div>

          {msg && <p className="ok-text">{msg}</p>}
          {err && <p className="error-text">{err}</p>}
          {embedMsg && <p className="ok-text">{embedMsg}</p>}

          <div className="btn-row">
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void probe()}
            >
              探测 /health
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void probeProviders()}
            >
              探测 /v1/providers
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void probeEmbeddings()}
            >
              探测 embeddings
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => {
                void (async () => {
                  setBusy(true);
                  setErr(null);
                  try {
                    setConfig(cfg);
                    const { refreshModels } = await import('../stores/models');
                    const c = await refreshModels();
                    setMsg(
                      `模型列表 ${c.data.length} 个 · New API=${c.meta?.new_api ? '是' : '否'}`,
                    );
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : String(e));
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
            >
              拉取 /v1/models
            </button>
            <button type="button" className="btn-primary" onClick={save}>
              保存
            </button>
          </div>

          {providers && (
            <pre className="log-box" style={{ marginTop: 12 }}>
              {JSON.stringify(providers, null, 2)}
            </pre>
          )}
        </div>

        <div className="card">
          <h3>双线路说明</h3>
          <ul className="muted small" style={{ lineHeight: 1.6 }}>
            <li>
              <b>Chat</b>（智能对话 · 闪电模式）→ 网关 `/v1/chat/completions` →
              优先 New API（多 Key）
            </li>
            <li>
              <b>Embeddings</b> → `/v1/embeddings` → 仅 New API
            </li>
            <li>
              <b>Interactions / Deep Research</b> → Gemini Managed Agents
              沙箱（不经 New API chat）
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
