import { load, save } from '../lib/storage';

export type GatewayConfig = {
  baseUrl: string;
  token: string;
};

export type SessionState = {
  sessionId: string;
  projectId: string;
  /** Selected catalog id (chat model or managed agent). */
  agent: string;
  /**
   * chat | interactions — derived from model kind when user picks from list.
   * Kept explicit so ChatView can switch API path.
   */
  chatMode?: 'chat' | 'interactions';
};

const DEFAULT_CONFIG: GatewayConfig = {
  baseUrl: 'https://aschenmo.dpdns.org',
  token: '',
};

const DEFAULT_SESSION: SessionState = {
  sessionId: crypto.randomUUID(),
  projectId: 'proj_default',
  agent: 'gemini-3.1-flash-lite',
  chatMode: 'chat',
};

export function getConfig(): GatewayConfig {
  return load<GatewayConfig>('config', DEFAULT_CONFIG);
}

export function setConfig(cfg: GatewayConfig): void {
  save('config', {
    baseUrl: cfg.baseUrl.replace(/\/$/, ''),
    token: cfg.token.trim(),
  });
}

export function getSession(): SessionState {
  const s = load<SessionState>('session', DEFAULT_SESSION);
  if (!s.sessionId) s.sessionId = crypto.randomUUID();
  if (!s.projectId) s.projectId = 'proj_default';
  if (!s.agent) s.agent = DEFAULT_SESSION.agent;
  if (!s.chatMode) {
    // Heuristic for old sessions
    s.chatMode =
      s.agent.includes('antigravity') || s.agent.includes('deep-research')
        ? 'interactions'
        : 'chat';
  }
  return s;
}

export function setSession(s: Partial<SessionState>): SessionState {
  const next = { ...getSession(), ...s };
  save('session', next);
  return next;
}

export function newSessionId(): SessionState {
  return setSession({ sessionId: crypto.randomUUID() });
}

export function isConfigured(): boolean {
  const c = getConfig();
  return Boolean(c.baseUrl && c.token);
}
