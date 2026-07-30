/**
 * Per-key atomic rate limiter (sliding window + cooldown).
 * DO id: key:{keyId}
 */
export class KeyRateLimiter implements DurableObject {
  private state: DurableObjectState;
  private hits: number[] = [];
  private cooldownUntil = 0;

  constructor(state: DurableObjectState) {
    this.state = state;
    this.state.blockConcurrencyWhile(async () => {
      const stored = await this.state.storage.get<{
        hits: number[];
        cooldownUntil: number;
      }>('rl');
      if (stored) {
        this.hits = stored.hits ?? [];
        this.cooldownUntil = stored.cooldownUntil ?? 0;
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'POST' && path.endsWith('/acquire')) {
      const body = (await request.json().catch(() => ({}))) as {
        rpmLimit?: number;
      };
      const rpmLimit = body.rpmLimit ?? 30;
      return this.acquire(rpmLimit);
    }

    if (request.method === 'POST' && path.endsWith('/mark429')) {
      const body = (await request.json().catch(() => ({}))) as {
        cooldownSeconds?: number;
      };
      return this.mark429(body.cooldownSeconds ?? 60);
    }

    if (request.method === 'GET' && path.endsWith('/stats')) {
      return Response.json({
        hits: this.hits.length,
        cooldownUntil: this.cooldownUntil,
        now: Date.now(),
      });
    }

    return new Response('not found', { status: 404 });
  }

  private async acquire(rpmLimit: number): Promise<Response> {
    const now = Date.now();
    if (this.cooldownUntil > now) {
      return Response.json({
        allowed: false,
        retryAfter: Math.ceil((this.cooldownUntil - now) / 1000),
        reason: 'cooldown',
      });
    }

    const windowStart = now - 60_000;
    this.hits = this.hits.filter((t) => t > windowStart);

    if (this.hits.length >= rpmLimit) {
      const oldest = this.hits[0] ?? now;
      const retryAfter = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
      await this.persist();
      return Response.json({
        allowed: false,
        retryAfter,
        reason: 'rpm',
      });
    }

    this.hits.push(now);
    await this.persist();
    return Response.json({ allowed: true, remaining: rpmLimit - this.hits.length });
  }

  private async mark429(cooldownSeconds: number): Promise<Response> {
    this.cooldownUntil = Date.now() + cooldownSeconds * 1000;
    await this.persist();
    return Response.json({
      ok: true,
      cooldownUntil: this.cooldownUntil,
    });
  }

  private async persist(): Promise<void> {
    await this.state.storage.put('rl', {
      hits: this.hits,
      cooldownUntil: this.cooldownUntil,
    });
  }
}
