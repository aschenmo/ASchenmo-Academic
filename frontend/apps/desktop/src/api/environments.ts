import { getConfig, getSession } from '../stores/session';
import { ApiError } from './client';
import { logger } from '../lib/logger';

/** Large rootfs (R / apt installs) can take several minutes to stream. */
const DEFAULT_TIMEOUT_MS = 300_000;

/**
 * Download sandbox snapshot via gateway (official Files API under the hood).
 * Never exposes GEMINI_API_KEY to the browser.
 */
/**
 * Pull sandbox **work products** (default) via gateway.
 * Official Google API only has full-env tar; gateway filters to artifacts.
 * mode: 'artifacts' (default) | 'full' (raw rootfs — almost never needed)
 */
export async function downloadEnvironmentSnapshot(
  envId: string,
  opts?: {
    keyId?: string | null;
    timeoutMs?: number;
    signal?: AbortSignal;
    mode?: 'artifacts' | 'full';
  },
): Promise<{
  buffer: ArrayBuffer;
  keyId: string | null;
  filename: string;
  mode: string;
  kept: string | null;
  skipped: string | null;
}> {
  const cfg = getConfig();
  const session = getSession();
  if (!cfg.token) {
    throw new ApiError(401, 'UNAUTHORIZED', '请先配置 Gateway Token');
  }
  const id = envId
    .replace(/^environment-/, '')
    .replace(/^environments\//, '')
    .trim();
  if (!id || id === 'remote') {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      '无效的 environment_id（不能为空或 remote）',
    );
  }
  const mode = opts?.mode ?? 'artifacts';
  const url = `${cfg.baseUrl.replace(/\/$/, '')}/api/v1/environments/${encodeURIComponent(id)}/snapshot?mode=${mode}`;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.token}`,
    'X-Session-Id': session.sessionId,
    'X-Project-Id': session.projectId,
  };
  if (opts?.keyId) {
    headers['X-Interaction-Key-Id'] = opts.keyId;
    headers['X-Key-Id'] = opts.keyId;
  }

  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const onOuterAbort = () => ac.abort();
  opts?.signal?.addEventListener('abort', onOuterAbort);

  logger.info('sandbox', 'download artifacts', {
    envId: id,
    keyId: opts?.keyId,
    mode,
  });
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: ac.signal });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let msg = text;
      try {
        const j = JSON.parse(text) as {
          error?: { message?: string; details?: unknown };
        };
        msg = j.error?.message ?? text;
        if (j.error?.details) {
          msg += `\n${JSON.stringify(j.error.details).slice(0, 400)}`;
        }
      } catch {
        /* raw */
      }
      throw new ApiError(res.status, 'HTTP_ERROR', msg || res.statusText);
    }

    const buffer = await res.arrayBuffer();
    const keyId = res.headers.get('X-Key-Id');
    const modeHdr = res.headers.get('X-Snapshot-Mode') || mode;
    const kept = res.headers.get('X-Artifacts-Kept');
    const skipped = res.headers.get('X-Artifacts-Skipped');
    const cd = res.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename="?([^";]+)"?/i);
    const filename =
      m?.[1] ??
      (mode === 'full'
        ? `sandbox-full-${id.slice(0, 12)}.tar`
        : `artifacts-${id.slice(0, 12)}.tar`);
    logger.info('sandbox', 'download ok', {
      envId: id,
      bytes: buffer.byteLength,
      keyId,
      mode: modeHdr,
      kept,
      skipped,
      ms: Date.now() - t0,
    });
    if (buffer.byteLength < 100) {
      const head = new TextDecoder().decode(buffer.slice(0, 80));
      if (head.trimStart().startsWith('{')) {
        throw new ApiError(502, 'HTTP_ERROR', `快照异常：${head}`);
      }
    }
    return { buffer, keyId, filename, mode: modeHdr, kept, skipped };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new ApiError(
        504,
        'TIMEOUT',
        `拉取产物超时（>${Math.round(timeoutMs / 1000)}s）。` +
          `官方只能先下整包再过滤；环境若装了 R 等会很慢。请重试，或让 Agent 只把 png 写到 /workspace。`,
      );
    }
    throw e instanceof Error
      ? new ApiError(0, 'NETWORK_ERROR', e.message)
      : new ApiError(0, 'NETWORK_ERROR', String(e));
  } finally {
    clearTimeout(timer);
    opts?.signal?.removeEventListener('abort', onOuterAbort);
  }
}
