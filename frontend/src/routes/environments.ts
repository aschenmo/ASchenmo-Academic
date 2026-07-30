/**
 * Proxy official Files API environment snapshot → return work products only.
 *
 * Official: GET .../files/environment-{id}:download?alt=media  (full rootfs tar)
 * Default mode=artifacts: scan tar, drop /usr & packages, keep png/pdf/workspace.
 * mode=full: raw official blob (debug only).
 */
import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { GeminiInteractionsAdapter } from '../adapters/gemini-interactions';
import { KeyPool } from '../services/key-pool';
import { StickyKeyService } from '../services/sticky-key';
import { AppError } from '../lib/errors';
import {
  extractArtifactsFromTarStream,
  filterTarToArtifacts,
} from '../lib/tar-filter';

const environments = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const HEADER_MS_OWNER = 90_000;
const HEADER_MS_PROBE = 12_000;
/**
 * Only buffer+filter when tiny. Large envs (~100MB+) OOM the Worker (CF 1102)
 * if we arrayBuffer() the whole snapshot — always stream-extract instead.
 */
const BUFFER_FILTER_MAX = 12 * 1024 * 1024;

function normalizeEnvId(raw: string): string {
  let id = decodeURIComponent(raw).trim();
  if (id.startsWith('environment-')) id = id.slice('environment-'.length);
  if (id.startsWith('environments/')) id = id.slice('environments/'.length);
  return id;
}

function secretOf(
  env: Env,
  allMeta: ReturnType<KeyPool['listCandidates']>,
  keyId: string,
): string | null {
  const meta = allMeta.find((m) => m.keyId === keyId);
  if (!meta) return null;
  const raw = (env as unknown as Record<string, string | undefined>)[
    meta.secretRef
  ];
  return raw && raw.length > 0 ? raw : null;
}

async function orderedKeyIds(
  env: Env,
  envId: string,
  sessionId?: string | null,
  preferredKeyId?: string | null,
): Promise<{ ownerIds: string[]; probeIds: string[] }> {
  const pool = new KeyPool(env);
  const sticky = new StickyKeyService(env);
  const allMeta = [
    ...pool.listCandidates('paid'),
    ...pool.listCandidates('free'),
  ];
  const ownerIds: string[] = [];
  if (preferredKeyId) ownerIds.push(preferredKeyId);
  const stored =
    (await env.KEY_POOL.get(`envkey:${envId}`)) ||
    (await env.KEY_POOL.get(`envkey:environment-${envId}`));
  if (stored && !ownerIds.includes(stored)) ownerIds.push(stored);
  if (sessionId) {
    const bound = await sticky.getBoundKeyId(sessionId);
    if (bound && !ownerIds.includes(bound)) ownerIds.push(bound);
  }
  const probeIds: string[] = [];
  for (const m of allMeta) {
    if (!ownerIds.includes(m.keyId) && secretOf(env, allMeta, m.keyId)) {
      probeIds.push(m.keyId);
    }
  }
  return {
    ownerIds: ownerIds.filter((id) => !!secretOf(env, allMeta, id)),
    probeIds,
  };
}

async function openSnapshot(
  apiKey: string,
  envId: string,
  keyId: string,
  headerMs: number,
): Promise<{ keyId: string; upstream: Response }> {
  const adapter = new GeminiInteractionsAdapter(apiKey);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), headerMs);
  try {
    const upstream = await adapter.downloadEnvironment(envId, {
      signal: ac.signal,
    });
    clearTimeout(timer);
    return { keyId, upstream };
  } catch (e) {
    clearTimeout(timer);
    const name = e instanceof Error ? e.name : '';
    const msg = e instanceof Error ? e.message : String(e);
    if (name === 'AbortError' || /aborted|abort/i.test(msg)) {
      throw new Error(
        `上游响应头超时（>${Math.round(headerMs / 1000)}s）。请重试。`,
      );
    }
    throw e;
  }
}

async function bindEnvKey(env: Env, envId: string, keyId: string) {
  const ttl = 86400 * 2;
  await env.KEY_POOL.put(`envkey:${envId}`, keyId, { expirationTtl: ttl });
  await env.KEY_POOL.put(`envkey:environment-${envId}`, keyId, {
    expirationTtl: ttl,
  });
}

function artifactResponse(
  buffer: ArrayBuffer,
  envId: string,
  keyId: string,
  kept: number,
  skipped: number,
  names: string[],
): Response {
  const headers = new Headers();
  headers.set('Content-Type', 'application/x-tar');
  headers.set(
    'Content-Disposition',
    `attachment; filename="artifacts-${envId.slice(0, 12)}.tar"`,
  );
  headers.set('Content-Length', String(buffer.byteLength));
  headers.set('X-Key-Id', keyId);
  headers.set('X-Environment-Id', envId);
  headers.set('X-Snapshot-Mode', 'artifacts');
  headers.set('X-Snapshot-Bytes', String(buffer.byteLength));
  headers.set('X-Artifacts-Kept', String(kept));
  headers.set('X-Artifacts-Skipped', String(skipped));
  if (names.length) {
    headers.set('X-Artifacts-Names', names.slice(0, 20).join('|').slice(0, 500));
  }
  headers.set('Cache-Control', 'no-store');
  headers.set(
    'Access-Control-Expose-Headers',
    'X-Key-Id,X-Environment-Id,Content-Disposition,X-Snapshot-Bytes,Content-Length,X-Snapshot-Mode,X-Artifacts-Kept,X-Artifacts-Skipped,X-Artifacts-Names',
  );
  return new Response(buffer, { status: 200, headers });
}

environments.get('/:envId/snapshot', async (c) => {
  const envId = normalizeEnvId(c.req.param('envId'));
  if (!envId) {
    throw new AppError('VALIDATION_ERROR', 'environment_id required');
  }

  const modeRaw = (c.req.query('mode') || 'artifacts').toLowerCase();
  const mode = modeRaw === 'full' ? 'full' : 'artifacts';

  const sessionId = c.req.header('X-Session-Id');
  const preferred =
    c.req.header('X-Interaction-Key-Id') || c.req.header('X-Key-Id');

  const pool = new KeyPool(c.env);
  const allMeta = [
    ...pool.listCandidates('paid'),
    ...pool.listCandidates('free'),
  ];
  const { ownerIds, probeIds } = await orderedKeyIds(
    c.env,
    envId,
    sessionId,
    preferred,
  );

  if (ownerIds.length + probeIds.length === 0) {
    throw new AppError(
      'TASK_NO_HEALTHY_PROVIDER',
      'No Gemini key available for environment download',
      { status: 503 },
    );
  }

  const errors: Array<{ keyId: string; error: string; role: string }> = [];
  const tryList: Array<{ keyId: string; headerMs: number; role: string }> = [
    ...ownerIds.map((keyId) => ({
      keyId,
      headerMs: HEADER_MS_OWNER,
      role: 'owner',
    })),
    ...ownerIds.map((keyId) => ({
      keyId,
      headerMs: HEADER_MS_OWNER,
      role: 'owner-retry',
    })),
    ...probeIds.map((keyId) => ({
      keyId,
      headerMs: HEADER_MS_PROBE,
      role: 'probe',
    })),
  ];

  for (const item of tryList) {
    if (item.role === 'owner-retry') {
      const firstErr = errors.find(
        (e) => e.keyId === item.keyId && e.role === 'owner',
      );
      if (!firstErr || !/超时|aborted|abort|timeout/i.test(firstErr.error)) {
        continue;
      }
    }

    const apiKey = secretOf(c.env, allMeta, item.keyId);
    if (!apiKey) continue;

    try {
      const { upstream } = await openSnapshot(
        apiKey,
        envId,
        item.keyId,
        item.headerMs,
      );
      await bindEnvKey(c.env, envId, item.keyId);

      if (!upstream.body) throw new Error('empty upstream body');

      if (mode === 'full') {
        const headers = new Headers();
        headers.set(
          'Content-Type',
          upstream.headers.get('Content-Type') ?? 'application/x-tar',
        );
        headers.set(
          'Content-Disposition',
          `attachment; filename="sandbox-full-${envId.slice(0, 12)}.tar"`,
        );
        const cl = upstream.headers.get('Content-Length');
        if (cl) {
          headers.set('Content-Length', cl);
          headers.set('X-Snapshot-Bytes', cl);
        }
        headers.set('X-Key-Id', item.keyId);
        headers.set('X-Environment-Id', envId);
        headers.set('X-Snapshot-Mode', 'full');
        headers.set('Cache-Control', 'no-store');
        headers.set(
          'Access-Control-Expose-Headers',
          'X-Key-Id,X-Environment-Id,Content-Disposition,X-Snapshot-Bytes,Content-Length,X-Snapshot-Mode',
        );
        return new Response(upstream.body, { status: 200, headers });
      }

      // --- artifacts: stream-scan; never hold the full rootfs in RAM ---
      const cl = upstream.headers.get('Content-Length');
      const clNum = cl ? Number(cl) : NaN;

      let filtered: {
        buffer: ArrayBuffer;
        kept: number;
        skipped: number;
        names: string[];
      };

      if (Number.isFinite(clNum) && clNum > 0 && clNum <= BUFFER_FILTER_MAX) {
        const raw = await upstream.arrayBuffer();
        filtered = filterTarToArtifacts(raw);
      } else {
        // 100MB+ official dumps: bounded-memory extract (CF Worker ~128MB limit)
        filtered = await extractArtifactsFromTarStream(upstream.body);
      }

      if (filtered.kept === 0) {
        throw new AppError(
          'UPSTREAM_ERROR',
          '官方快照已下载，但未识别到工作产物（png/pdf/html/workspace）。请让 Agent 把文件写到 /workspace 或当前目录。',
          {
            status: 404,
            details: {
              environment_id: envId,
              skipped: filtered.skipped,
              hint: 'Files may only live under system paths, or snapshot is empty.',
            },
          },
        );
      }

      return artifactResponse(
        filtered.buffer,
        envId,
        item.keyId,
        filtered.kept,
        filtered.skipped,
        filtered.names,
      );
    } catch (e) {
      if (e instanceof AppError) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      errors.push({
        keyId: item.keyId,
        error: msg.slice(0, 280),
        role: item.role,
      });
    }
  }

  const ownerAborted = errors.some(
    (e) =>
      e.role.startsWith('owner') && /超时|aborted|abort|timeout/i.test(e.error),
  );

  throw new AppError(
    'UPSTREAM_ERROR',
    ownerAborted
      ? '拉取官方快照超时。请重试「拉取产物」。'
      : '无法访问该 environment（Key 不匹配或已过期）。请同一会话重跑 Agent。',
    {
      status: ownerAborted ? 504 : 404,
      details: {
        environment_id: envId,
        preferred: preferred ?? null,
        owner_keys: ownerIds,
        tried: errors,
      },
    },
  );
});

export default environments;
