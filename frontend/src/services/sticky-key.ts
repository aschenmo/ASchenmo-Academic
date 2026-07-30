/**
 * Session-sticky Gemini keys + daily usage counters (RPD-style budget).
 */
import type { Env } from '../env';
import type { AcquiredKey } from '../types';
import { KeyPool } from './key-pool';
import { NoHealthyProviderError } from '../lib/errors';

export type StickyAcquireResult = AcquiredKey & {
  usage: number;
  limit: number;
  needsHandoff: boolean;
  newlyBound: boolean;
};

function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

export class StickyKeyService {
  private readonly pool: KeyPool;
  readonly dailyLimit: number;
  readonly handoffAt: number;

  constructor(private readonly env: Env) {
    this.pool = new KeyPool(env);
    this.dailyLimit = Math.max(
      1,
      Number(env.KEY_DAILY_LIMIT ?? '100') || 100,
    );
    this.handoffAt = Math.max(
      1,
      Math.min(
        this.dailyLimit,
        Number(env.KEY_HANDOFF_THRESHOLD ?? '97') || 97,
      ),
    );
  }

  private stickyKvKey(sessionId: string): string {
    return `sticky:session:${sessionId}`;
  }

  private usageKvKey(keyId: string): string {
    return `rpd:${keyId}:${utcDay()}`;
  }

  async getUsage(keyId: string): Promise<number> {
    const n = Number(
      (await this.env.KEY_POOL.get(this.usageKvKey(keyId))) ?? '0',
    );
    return Number.isFinite(n) ? n : 0;
  }

  async incrUsage(keyId: string, by = 1): Promise<number> {
    const k = this.usageKvKey(keyId);
    const next = (await this.getUsage(keyId)) + by;
    await this.env.KEY_POOL.put(k, String(next), { expirationTtl: 172800 });
    return next;
  }

  async getBoundKeyId(sessionId: string): Promise<string | null> {
    if (!sessionId) return null;
    return this.env.KEY_POOL.get(this.stickyKvKey(sessionId));
  }

  async bindSession(sessionId: string, keyId: string): Promise<void> {
    if (!sessionId) return;
    await this.env.KEY_POOL.put(this.stickyKvKey(sessionId), keyId, {
      expirationTtl: 7 * 86400,
    });
  }

  async clearSession(sessionId: string): Promise<void> {
    if (!sessionId) return;
    await this.env.KEY_POOL.delete(this.stickyKvKey(sessionId));
  }

  /**
   * Sticky acquire: same session → same key until handoff/daily cap.
   * Does not increment usage (caller does after work / handoff).
   */
  async acquireSticky(
    sessionId: string,
    opts: { prefer: 'paid' | 'free'; excludeKeyIds?: string[] },
  ): Promise<StickyAcquireResult> {
    const exclude = new Set(opts.excludeKeyIds ?? []);
    const rpm = opts.prefer === 'paid' ? 20 : 15;
    const boundId = sessionId ? await this.getBoundKeyId(sessionId) : null;

    if (boundId && !exclude.has(boundId)) {
      const usage = await this.getUsage(boundId);
      if (usage < this.dailyLimit) {
        const key = await this.pool.tryGet(boundId, rpm);
        if (key) {
          return {
            ...key,
            usage,
            limit: this.dailyLimit,
            needsHandoff: usage >= this.handoffAt,
            newlyBound: false,
          };
        }
      }
    }

    // New key for session (or rebound)
    const candidates = this.pool
      .listCandidates(opts.prefer)
      .filter((c) => !exclude.has(c.keyId));

    for (const meta of candidates) {
      const usage = await this.getUsage(meta.keyId);
      if (usage >= this.dailyLimit) continue;
      const key = await this.pool.tryGet(meta.keyId, rpm);
      if (!key) continue;
      if (sessionId) await this.bindSession(sessionId, key.keyId);
      return {
        ...key,
        usage,
        limit: this.dailyLimit,
        needsHandoff: usage >= this.handoffAt,
        newlyBound: true,
      };
    }

    // Last resort
    try {
      const key = await this.pool.acquireExcluding({
        prefer: opts.prefer,
        rpmLimit: rpm,
        excludeKeyIds: [...exclude],
      });
      const usage = await this.getUsage(key.keyId);
      if (sessionId) await this.bindSession(sessionId, key.keyId);
      return {
        ...key,
        usage,
        limit: this.dailyLimit,
        needsHandoff: usage >= this.handoffAt,
        newlyBound: true,
      };
    } catch {
      throw new NoHealthyProviderError(
        'No sticky Gemini key available under daily budget',
      );
    }
  }

  async rotateSessionKey(
    sessionId: string,
    fromKeyId: string,
    prefer: 'paid' | 'free' = 'free',
  ): Promise<StickyAcquireResult> {
    return this.acquireSticky(sessionId, {
      prefer,
      excludeKeyIds: [fromKeyId],
    });
  }
}
