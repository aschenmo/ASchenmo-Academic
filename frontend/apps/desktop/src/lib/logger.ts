/**
 * Client debug logger.
 * - console
 * - in-memory ring buffer (UI)
 * - localStorage (reload survive)
 * - POST /__debug_log → apps/desktop/debug.log (dev server file, agent-readable)
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogEntry = {
  id: string;
  ts: string;
  level: LogLevel;
  scope: string;
  message: string;
  data?: unknown;
};

const MAX = 500;
const LS_KEY = 'agw:debug_logs';
const listeners = new Set<(entries: LogEntry[]) => void>();
let buffer: LogEntry[] = loadPersisted();

function loadPersisted(): LogEntry[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as LogEntry[];
    return Array.isArray(arr) ? arr.slice(-MAX) : [];
  } catch {
    return [];
  }
}

function persist() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(buffer.slice(-200)));
  } catch {
    // quota
  }
}

function notify() {
  const snapshot = [...buffer];
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore
    }
  });
}

function safeData(data: unknown): unknown {
  if (data == null) return undefined;
  try {
    // redact secrets
    const s = JSON.stringify(data, (_k, v) => {
      if (typeof v === 'string') {
        if (/^sk-|^AIza|^Bearer\s/i.test(v) || v.length > 80 && /api[_-]?key/i.test(_k)) {
          return `[redacted:${v.slice(0, 4)}…]`;
        }
        if (_k.toLowerCase().includes('authorization') || _k.toLowerCase().includes('token')) {
          if (v.length > 12) return `${v.slice(0, 6)}…[redacted]`;
        }
      }
      return v;
    });
    return JSON.parse(s);
  } catch {
    return String(data);
  }
}

async function shipToDevServer(entry: LogEntry) {
  try {
    // only in vite dev
    if (typeof window === 'undefined') return;
    await fetch('/__debug_log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
      keepalive: true,
    });
  } catch {
    // offline / production build
  }
}

export function log(
  level: LogLevel,
  scope: string,
  message: string,
  data?: unknown,
): void {
  const entry: LogEntry = {
    id: crypto.randomUUID(),
    ts: new Date().toISOString(),
    level,
    scope,
    message,
    data: data !== undefined ? safeData(data) : undefined,
  };
  buffer = [...buffer.slice(-(MAX - 1)), entry];
  persist();
  notify();

  const line = `[${entry.ts}] ${level.toUpperCase()} [${scope}] ${message}`;
  if (level === 'error') console.error(line, entry.data ?? '');
  else if (level === 'warn') console.warn(line, entry.data ?? '');
  else if (level === 'debug') console.debug(line, entry.data ?? '');
  else console.info(line, entry.data ?? '');

  void shipToDevServer(entry);
}

export const logger = {
  debug: (scope: string, msg: string, data?: unknown) => log('debug', scope, msg, data),
  info: (scope: string, msg: string, data?: unknown) => log('info', scope, msg, data),
  warn: (scope: string, msg: string, data?: unknown) => log('warn', scope, msg, data),
  error: (scope: string, msg: string, data?: unknown) => log('error', scope, msg, data),
};

export function getLogs(): LogEntry[] {
  return [...buffer];
}

export function clearLogs(): void {
  buffer = [];
  persist();
  notify();
  void fetch('/__debug_log', { method: 'DELETE' }).catch(() => undefined);
}

export function subscribeLogs(fn: (entries: LogEntry[]) => void): () => void {
  listeners.add(fn);
  fn([...buffer]);
  return () => listeners.delete(fn);
}

/** Wrap fetch-like API calls */
export function logApi(
  method: string,
  path: string,
  status?: number,
  detail?: unknown,
): void {
  const level: LogLevel =
    status == null ? 'info' : status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
  log(level, 'api', `${method} ${path}${status != null ? ` → ${status}` : ''}`, detail);
}
