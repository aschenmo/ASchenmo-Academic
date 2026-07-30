/**
 * Unique exit for Gemini Interactions API.
 * Business/routes must not fetch generativelanguage.googleapis.com elsewhere.
 */
import {
  assertBackgroundStore,
  assertMcpNames,
  assertSourceTargets,
  stripForbiddenParams,
} from '../lib/strip-params';
import { AppError, UpstreamError } from '../lib/errors';

export const API_REVISION = '2026-05-20';
export const AGENT_ANTIGRAVITY = 'antigravity-preview-05-2026';
export const AGENT_DEEP_RESEARCH = 'deep-research-preview-04-2026';
export const AGENT_DEEP_RESEARCH_MAX = 'deep-research-max-preview-04-2026';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

export type InteractionBody = Record<string, unknown>;

export class GeminiInteractionsAdapter {
  constructor(private readonly apiKey: string) {}

  private headers(extra?: Record<string, string>): HeadersInit {
    return {
      'Content-Type': 'application/json',
      'x-goog-api-key': this.apiKey,
      'Api-Revision': API_REVISION,
      ...extra,
    };
  }

  /** Validate + strip forbidden params before any upstream call. */
  prepareBody(body: InteractionBody): {
    cleaned: InteractionBody;
    stripped: string[];
  } {
    const { cleaned, stripped } = stripForbiddenParams(body);
    try {
      assertMcpNames(cleaned);
      assertSourceTargets(cleaned);
      assertBackgroundStore(cleaned);
    } catch (e) {
      throw new AppError(
        'VALIDATION_ERROR',
        e instanceof Error ? e.message : 'Invalid interaction body',
        { details: { cause: String(e) } },
      );
    }
    return { cleaned, stripped };
  }

  async create(
    body: InteractionBody,
    opts?: { stream?: boolean },
  ): Promise<Response> {
    const { cleaned } = this.prepareBody(body);
    const stream = opts?.stream === true || cleaned.stream === true;
    if (stream) cleaned.stream = true;

    const url = `${BASE}/interactions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers(
        stream ? { Accept: 'text/event-stream' } : undefined,
      ),
      body: JSON.stringify(cleaned),
    });

    if (!res.ok && !stream) {
      throw await this.mapError(res);
    }
    // For stream, caller may still want non-2xx as body; map non-stream errors
    if (!res.ok && stream) {
      throw await this.mapError(res);
    }
    return res;
  }

  async get(interactionId: string): Promise<unknown> {
    const url = `${BASE}/interactions/${encodeURIComponent(interactionId)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: this.headers(),
    });
    if (!res.ok) throw await this.mapError(res);
    return res.json();
  }

  async cancel(interactionId: string): Promise<unknown> {
    const url = `${BASE}/interactions/${encodeURIComponent(interactionId)}:cancel`;
    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({}),
    });
    // Some previews use DELETE or POST /cancel — try alternate if 404
    if (res.status === 404) {
      const alt = await fetch(
        `${BASE}/interactions/${encodeURIComponent(interactionId)}`,
        { method: 'DELETE', headers: this.headers() },
      );
      if (!alt.ok) throw await this.mapError(alt);
      return alt.json().catch(() => ({ status: 'cancelled' }));
    }
    if (!res.ok) throw await this.mapError(res);
    return res.json().catch(() => ({ status: 'cancelled' }));
  }

  /**
   * Download sandbox environment archive.
   * Official: GET /v1beta/files/environment-{env_id}:download?alt=media
   * (often 302 → media URL; fetch follows redirects by default)
   */
  async downloadEnvironment(
    envId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Response> {
    let id = envId.trim();
    if (id.startsWith('environments/')) id = id.slice('environments/'.length);
    if (id.startsWith('environment-')) id = id.slice('environment-'.length);
    // Do not encode the colon-method segment; match official curl example.
    const url = `${BASE}/files/environment-${id}:download?alt=media`;
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        // Official examples only send API key — Api-Revision not required for media.
        'x-goog-api-key': this.apiKey,
      },
      signal: opts?.signal,
    });
    if (!res.ok) throw await this.mapError(res);
    return res;
  }

  private async mapError(res: Response): Promise<UpstreamError | AppError> {
    let details: Record<string, unknown> = { status: res.status };
    try {
      const body = (await res.json()) as Record<string, unknown>;
      details = { ...details, upstream: body };
      let msg =
        (body.error as { message?: string } | undefined)?.message ??
        res.statusText;
      if (res.status === 429) {
        return new AppError('RATE_LIMITED', msg || 'Upstream rate limited', {
          status: 429,
          details,
          retryAfter: 60,
        });
      }
      if (res.status === 503 || /unavailable|timeout|deadline/i.test(msg)) {
        msg =
          `${msg || 'Service Unavailable'}。` +
          '长时沙箱任务请用 background+轮询或 /api/v1/tasks agent_run；' +
          '同步 Interactions 在约 100s 级墙钟后容易被上游/边缘中断。';
      }
      return new UpstreamError(msg || `Upstream HTTP ${res.status}`, {
        status: res.status >= 500 ? 502 : res.status,
        details,
      });
    } catch {
      const hint =
        res.status === 503 || res.status === 502
          ? '（长任务请 background 或走长任务 API）'
          : '';
      return new UpstreamError(
        `Upstream HTTP ${res.status}${hint}`,
        {
          status: 502,
          details,
        },
      );
    }
  }
}

/** Normalize Google resource names → bare id. */
export function normalizeInteractionId(raw: string | undefined | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  let id = raw.trim();
  // interactions/xxx or models/.../interactions/xxx
  const m = id.match(/interactions\/([^/]+)$/i);
  if (m) id = m[1];
  if (id.startsWith('interactions/')) id = id.slice('interactions/'.length);
  return id || undefined;
}

/** Extract interaction_id / environment_id from upstream JSON. */
export function extractMappedIds(payload: unknown): {
  interaction_id?: string;
  environment_id?: string;
} {
  if (!payload || typeof payload !== 'object') return {};
  const p = payload as Record<string, unknown>;

  const candidates: Array<string | undefined> = [
    typeof p.id === 'string' ? p.id : undefined,
    typeof p.interaction_id === 'string' ? p.interaction_id : undefined,
    typeof p.name === 'string' ? p.name : undefined,
  ];
  if (p.interaction && typeof p.interaction === 'object') {
    const ix = p.interaction as Record<string, unknown>;
    if (typeof ix.id === 'string') candidates.push(ix.id);
    if (typeof ix.name === 'string') candidates.push(ix.name);
  }

  let interaction_id: string | undefined;
  for (const c of candidates) {
    const n = normalizeInteractionId(c);
    if (n) {
      interaction_id = n;
      break;
    }
  }

  let environment_id: string | undefined;
  if (typeof p.environment_id === 'string') {
    environment_id = p.environment_id;
  } else if (p.environment && typeof p.environment === 'object') {
    const env = p.environment as Record<string, unknown>;
    if (typeof env.id === 'string') environment_id = env.id;
    else if (typeof env.environment_id === 'string')
      environment_id = env.environment_id;
  } else if (typeof p.environment === 'string' && p.environment !== 'remote') {
    environment_id = p.environment;
  }

  return { interaction_id, environment_id };
}
