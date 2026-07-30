import { getConfig, getSession } from '../stores/session';
import { logApi, logger } from '../lib/logger';

export type ApiErrorBody = {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type RequestOptions = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  /** Include X-Session-Id (default true for most APIs) */
  session?: boolean;
  /** Pin X-Session-Id to a specific session (default: current getSession().sessionId) */
  sessionId?: string;
  signal?: AbortSignal;
  /** raw Response (for SSE / stream) */
  raw?: boolean;
};

function requestId(): string {
  return crypto.randomUUID();
}

export async function apiFetch(
  path: string,
  opts: RequestOptions = {},
): Promise<Response> {
  const cfg = getConfig();
  if (!cfg.token) {
    throw new ApiError(401, 'UNAUTHORIZED', '请先在设置中填写 Gateway Token');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.token}`,
    'X-Request-Id': requestId(),
    ...opts.headers,
  };

  if (opts.session !== false) {
    const s = getSession();
    headers['X-Session-Id'] = opts.sessionId ?? s.sessionId;
    headers['X-Project-Id'] = s.projectId;
  }

  let body: BodyInit | undefined;
  if (opts.body !== undefined) {
    if (opts.body instanceof FormData || opts.body instanceof Blob) {
      body = opts.body as BodyInit;
    } else {
      headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
      body = JSON.stringify(opts.body);
    }
  }

  const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
  const url = `${cfg.baseUrl.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
  const t0 = performance.now();
  logger.debug('api', `→ ${method} ${path}`, {
    session: opts.session !== false,
  });

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body,
      signal: opts.signal,
    });
  } catch (e) {
    logApi(method, path, 0, { error: e instanceof Error ? e.message : String(e) });
    logger.error('api', `network fail ${method} ${path}`, {
      error: e instanceof Error ? e.message : String(e),
    });
    throw e;
  }

  logApi(method, path, res.status, {
    ms: Math.round(performance.now() - t0),
    requestId: res.headers.get('X-Request-Id') ?? headers['X-Request-Id'],
    keyId: res.headers.get('X-Key-Id') ?? undefined,
    keyUsage: res.headers.get('X-Key-Usage') ?? undefined,
    handoff: res.headers.get('X-Handoff') ?? undefined,
  });
  if (res.headers.get('X-Handoff') === '1') {
    try {
      const { showToast } = await import('../lib/toast');
      showToast(
        `Key 额度交接：${res.headers.get('X-Handoff-From') ?? '?'} → ${res.headers.get('X-Key-Id') ?? '?'}（${res.headers.get('X-Key-Usage') ?? ''}）`,
        'ok',
      );
    } catch { /* ignore */ }
  }

  return res;
}

export async function apiJson<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await apiFetch(path, opts);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 500) };
  }

  if (!res.ok) {
    const err = data as ApiErrorBody;
    logger.error('api', `fail ${path}`, {
      status: res.status,
      code: err?.error?.code,
      message: err?.error?.message,
      details: err?.error?.details,
    });
    throw new ApiError(
      res.status,
      err?.error?.code ?? 'HTTP_ERROR',
      err?.error?.message ?? res.statusText ?? `HTTP ${res.status}`,
      err?.error?.details,
    );
  }

  return data as T;
}

export async function healthCheck(baseUrl?: string): Promise<{
  status: string;
  version?: string;
  time?: string;
}> {
  const cfg = getConfig();
  const base = (baseUrl ?? cfg.baseUrl).replace(/\/$/, '');
  logger.info('health', `probe ${base}/health`);
  const res = await fetch(`${base}/health`);
  if (!res.ok) {
    logger.error('health', `probe failed ${res.status}`);
    throw new Error(`health ${res.status}`);
  }
  const json = (await res.json()) as {
    status: string;
    version?: string;
    time?: string;
  };
  logger.info('health', 'ok', json);
  return json;
}
