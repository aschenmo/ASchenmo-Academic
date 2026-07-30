import type { Env } from '../env';
import type { AcquiredKey, KeyMeta, KeyTier } from '../types';
import { NoHealthyProviderError, AppError } from '../lib/errors';
import { id as makeId } from '../lib/ids';

const PAID_REFS: Array<{ keyId: string; secretRef: keyof Env; priority: number }> = [
  { keyId: 'paid_1', secretRef: 'GEMINI_API_KEY_PAID_1', priority: 10 },
  { keyId: 'paid_2', secretRef: 'GEMINI_API_KEY_PAID_2', priority: 20 },
];

const FREE_REFS: Array<{ keyId: string; secretRef: keyof Env; priority: number }> = [
  { keyId: 'free_1', secretRef: 'GEMINI_API_KEY_FREE_1', priority: 100 },
  { keyId: 'free_2', secretRef: 'GEMINI_API_KEY_FREE_2', priority: 110 },
  { keyId: 'free_3', secretRef: 'GEMINI_API_KEY_FREE_3', priority: 120 },
  { keyId: 'free_4', secretRef: 'GEMINI_API_KEY_FREE_4', priority: 130 },
  { keyId: 'free_5', secretRef: 'GEMINI_API_KEY_FREE_5', priority: 140 },
  { keyId: 'free_6', secretRef: 'GEMINI_API_KEY_FREE_6', priority: 150 },
  { keyId: 'free_7', secretRef: 'GEMINI_API_KEY_FREE_7', priority: 160 },
  { keyId: 'free_8', secretRef: 'GEMINI_API_KEY_FREE_8', priority: 170 },
  { keyId: 'free_9', secretRef: 'GEMINI_API_KEY_FREE_9', priority: 180 },
  { keyId: 'free_10', secretRef: 'GEMINI_API_KEY_FREE_10', priority: 190 },
];

export type AcquireOptions = {
  /** paid-first for interactions; free-first for generateContent */
  prefer: 'paid' | 'free';
  rpmLimit?: number;
};

export class KeyPool {
  constructor(private readonly env: Env) {}

  listCandidates(prefer: 'paid' | 'free'): KeyMeta[] {
    const paid: KeyMeta[] = PAID_REFS.filter((r) => !!this.env[r.secretRef]).map(
      (r) => ({
        keyId: r.keyId,
        secretRef: r.secretRef,
        tier: 'paid' as KeyTier,
        priority: r.priority,
      }),
    );
    const free: KeyMeta[] = FREE_REFS.filter((r) => !!this.env[r.secretRef]).map(
      (r) => ({
        keyId: r.keyId,
        secretRef: r.secretRef,
        tier: 'free' as KeyTier,
        priority: r.priority,
      }),
    );

    if (prefer === 'paid') {
      return [...paid, ...free].sort((a, b) => a.priority - b.priority);
    }
    return [...free, ...paid].sort((a, b) => a.priority - b.priority);
  }

  private materialize(meta: KeyMeta): string | null {
    const val = this.env[meta.secretRef as keyof Env];
    return typeof val === 'string' && val.length > 0 ? val : null;
  }

  /**
   * Acquire a healthy key via DO rate limiter when available; fallback to KV cooldown.
   */
  async acquire(opts: AcquireOptions): Promise<AcquiredKey> {
    const candidates = this.listCandidates(opts.prefer);
    if (candidates.length === 0) {
      throw new NoHealthyProviderError('No Gemini API keys configured');
    }

    const retryAfterCandidates: number[] = [];

    for (const meta of candidates) {
      const apiKey = this.materialize(meta);
      if (!apiKey) continue;

      const allowed = await this.tryAcquireSlot(meta.keyId, opts.rpmLimit ?? 30);
      if (!allowed.ok) {
        if (allowed.retryAfter) retryAfterCandidates.push(allowed.retryAfter);
        continue;
      }

      return {
        keyId: meta.keyId,
        apiKey,
        tier: meta.tier,
      };
    }

    const retryAfter =
      retryAfterCandidates.length > 0
        ? Math.min(...retryAfterCandidates)
        : 60;

    await this.auditCooldown();
    throw new NoHealthyProviderError(
      'All Gemini keys are in cooldown or rate-limited',
      retryAfter,
    );
  }

  /** Resolve a specific keyId if configured and not cooling down. */
  async tryGet(
    keyId: string,
    rpmLimit = 30,
  ): Promise<AcquiredKey | null> {
    const all = [
      ...this.listCandidates('paid'),
      ...this.listCandidates('free'),
    ];
    const meta = all.find((m) => m.keyId === keyId);
    if (!meta) return null;
    const apiKey = this.materialize(meta);
    if (!apiKey) return null;
    const allowed = await this.tryAcquireSlot(keyId, rpmLimit);
    if (!allowed.ok) return null;
    return { keyId: meta.keyId, apiKey, tier: meta.tier };
  }

  /** Acquire first healthy key not in exclude set. */
  async acquireExcluding(
    opts: AcquireOptions & { excludeKeyIds?: string[] },
  ): Promise<AcquiredKey> {
    const exclude = new Set(opts.excludeKeyIds ?? []);
    const candidates = this.listCandidates(opts.prefer).filter(
      (c) => !exclude.has(c.keyId),
    );
    if (candidates.length === 0) {
      throw new NoHealthyProviderError('No Gemini keys left after exclude');
    }
    const retryAfterCandidates: number[] = [];
    for (const meta of candidates) {
      const apiKey = this.materialize(meta);
      if (!apiKey) continue;
      const allowed = await this.tryAcquireSlot(
        meta.keyId,
        opts.rpmLimit ?? 30,
      );
      if (!allowed.ok) {
        if (allowed.retryAfter) retryAfterCandidates.push(allowed.retryAfter);
        continue;
      }
      return { keyId: meta.keyId, apiKey, tier: meta.tier };
    }
    throw new NoHealthyProviderError(
      'All remaining Gemini keys are rate-limited',
      retryAfterCandidates.length
        ? Math.min(...retryAfterCandidates)
        : 60,
    );
  }

  async mark429(keyId: string, cooldownSeconds = 60): Promise<void> {
    // Durable Object
    try {
      const stub = this.env.KEY_RATE_LIMITER.get(
        this.env.KEY_RATE_LIMITER.idFromName(`key:${keyId}`),
      );
      await stub.fetch('https://do/mark429', {
        method: 'POST',
        body: JSON.stringify({ cooldownSeconds }),
      });
    } catch {
      // ignore DO errors
    }
    // KV mirror
    const until = Date.now() + cooldownSeconds * 1000;
    await this.env.KEY_POOL.put(
      `cooldown:${keyId}`,
      String(until),
      { expirationTtl: cooldownSeconds + 10 },
    );
  }

  private async tryAcquireSlot(
    keyId: string,
    rpmLimit: number,
  ): Promise<{ ok: boolean; retryAfter?: number }> {
    // Check KV cooldown first (cheap)
    const cd = await this.env.KEY_POOL.get(`cooldown:${keyId}`);
    if (cd) {
      const until = Number(cd);
      if (until > Date.now()) {
        return {
          ok: false,
          retryAfter: Math.ceil((until - Date.now()) / 1000),
        };
      }
    }

    // DO atomic acquire
    try {
      const stub = this.env.KEY_RATE_LIMITER.get(
        this.env.KEY_RATE_LIMITER.idFromName(`key:${keyId}`),
      );
      const res = await stub.fetch('https://do/acquire', {
        method: 'POST',
        body: JSON.stringify({ rpmLimit }),
      });
      if (res.ok) {
        const data = (await res.json()) as { allowed: boolean; retryAfter?: number };
        if (data.allowed) return { ok: true };
        return { ok: false, retryAfter: data.retryAfter ?? 60 };
      }
    } catch {
      // DO unavailable (local?) — allow with simple KV counter
      return this.kvFallbackAcquire(keyId, rpmLimit);
    }

    return this.kvFallbackAcquire(keyId, rpmLimit);
  }

  private async kvFallbackAcquire(
    keyId: string,
    rpmLimit: number,
  ): Promise<{ ok: boolean; retryAfter?: number }> {
    const windowKey = `rpm:${keyId}:${Math.floor(Date.now() / 60000)}`;
    const current = Number((await this.env.KEY_POOL.get(windowKey)) ?? '0');
    if (current >= rpmLimit) {
      return { ok: false, retryAfter: 60 };
    }
    await this.env.KEY_POOL.put(windowKey, String(current + 1), {
      expirationTtl: 120,
    });
    return { ok: true };
  }

  private async auditCooldown(): Promise<void> {
    try {
      await this.env.DB.prepare(
        `INSERT INTO audit_logs (id, actor, action, resource_type, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))`,
      )
        .bind(
          makeId('aud'),
          'system',
          'provider.all_cooldown',
          'key_pool',
          JSON.stringify({ provider: 'gemini' }),
        )
        .run();
    } catch {
      // ignore
    }
  }
}

/** Helper: acquire with one automatic 429 retry using next key. */
export async function withKeyRetry<T>(
  pool: KeyPool,
  opts: AcquireOptions,
  fn: (key: AcquiredKey) => Promise<T>,
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const key = await pool.acquire(opts);
    try {
      return await fn(key);
    } catch (e) {
      lastErr = e;
      if (e instanceof AppError && e.code === 'RATE_LIMITED') {
        await pool.mark429(key.keyId, 60);
        continue;
      }
      // Upstream 429 may also surface as UPSTREAM_ERROR with status 429
      if (
        e instanceof AppError &&
        (e.status === 429 ||
          (e.details && (e.details as { status?: number }).status === 429))
      ) {
        await pool.mark429(key.keyId, 60);
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}
