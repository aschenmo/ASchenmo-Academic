import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import {
  GeminiInteractionsAdapter,
  extractMappedIds,
  normalizeInteractionId,
  AGENT_ANTIGRAVITY,
  AGENT_DEEP_RESEARCH,
  AGENT_DEEP_RESEARCH_MAX,
} from '../adapters/gemini-interactions';
import { SessionManager } from '../services/session-manager';
import { KeyPool, withKeyRetry } from '../services/key-pool';
import { StickyKeyService } from '../services/sticky-key';
import { HandoffService } from '../services/handoff';
import { pipeUpstreamSse } from '../lib/sse';
import { AppError } from '../lib/errors';

function extractInputText(input: unknown): string {
  if (typeof input === 'string') return input;
  if (Array.isArray(input)) {
    return input
      .map((p) => {
        if (typeof p === 'string') return p;
        if (p && typeof p === 'object' && 'text' in p) {
          return String((p as { text?: string }).text ?? '');
        }
        return '';
      })
      .join('\n');
  }
  return '';
}

const interactions = new Hono<{ Bindings: Env; Variables: AppVariables }>();

interactions.post('/', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body || typeof body !== 'object') {
    throw new AppError('VALIDATION_ERROR', 'JSON body required');
  }

  const sessionHeader = c.req.header('X-Session-Id');
  const projectHeader = c.req.header('X-Project-Id') ?? 'proj_default';
  const sessions = new SessionManager(c.env);
  const pool = new KeyPool(c.env);

  // Managed agents: prefer background so CF Worker / upstream don't hold a
  // single HTTP request for multi-minute sandbox jobs (sleep, big disk, etc.).
  const agent =
    (typeof body.agent === 'string' && body.agent) ||
    (typeof body.model === 'string' && body.model) ||
    AGENT_ANTIGRAVITY;

  const isManagedAgent =
    agent === AGENT_ANTIGRAVITY ||
    agent === AGENT_DEEP_RESEARCH ||
    agent === AGENT_DEEP_RESEARCH_MAX ||
    String(agent).includes('antigravity') ||
    String(agent).includes('deep-research');

  // Client may pass background:false for short sync probes only
  if (isManagedAgent && body.background !== false && body.stream !== true) {
    body.background = true;
    if (body.store === false) delete body.store;
    if (body.store == null) body.store = true;
  }

  if (
    agent === AGENT_DEEP_RESEARCH ||
    agent === AGENT_DEEP_RESEARCH_MAX
  ) {
    body.background = true;
    if (body.store === false) delete body.store;
    if (body.store == null) body.store = true;
  }

  // Default agent if missing
  if (!body.agent && !body.model) {
    body.agent = AGENT_ANTIGRAVITY;
  }

  // Normalize string input → official REST shape accepts string or text parts
  if (typeof body.input === 'string') {
    body.input = [{ type: 'text', text: body.input }];
  }

  const forceNew =
    body.force_new_sandbox === true ||
    c.req.header('X-Force-New-Sandbox') === '1' ||
    c.req.header('X-Force-New-Sandbox') === 'true';
  delete body.force_new_sandbox;

  let sessionId: string | undefined = sessionHeader ?? undefined;
  if (sessionHeader || !body.previous_interaction_id) {
    sessionId = await sessions.ensure(
      sessionHeader ?? undefined,
      projectHeader,
      agent,
    );
    try {
      const resolved = await sessions.resolve(sessionId);
      // Only chain multi-turn when previous interaction is terminal.
      // Chaining an in_progress background job → Google 400 "Precondition check failed".
      if (
        !forceNew &&
        resolved.previous_interaction_id &&
        !body.previous_interaction_id
      ) {
        let canChain = true;
        try {
          const prev = await withKeyRetry(pool, { prefer: 'paid' }, async (key) => {
            const adapter = new GeminiInteractionsAdapter(key.apiKey);
            return adapter.get(resolved.previous_interaction_id!);
          });
          const st = String(
            (prev as { status?: string; state?: string }).status ??
              (prev as { state?: string }).state ??
              '',
          ).toLowerCase();
          const terminal = [
            'completed',
            'succeeded',
            'failed',
            'cancelled',
            'error',
            'complete',
          ].includes(st);
          if (!terminal && st) {
            canChain = false;
          }
        } catch {
          // previous missing → start fresh
          canChain = false;
        }
        if (canChain) {
          body.previous_interaction_id = resolved.previous_interaction_id;
          if (resolved.environment_id && body.environment == null) {
            body.environment = resolved.environment_id;
          }
        } else {
          // Fresh sandbox; drop stale chain
          delete body.previous_interaction_id;
          body.environment = 'remote';
        }
      } else if (
        !forceNew &&
        resolved.environment_id &&
        body.environment == null &&
        body.previous_interaction_id
      ) {
        body.environment = resolved.environment_id;
      }
    } catch {
      // new session without history
    }
  }

  if (forceNew) {
    delete body.previous_interaction_id;
    body.environment = 'remote';
  }

  // Official API requires environment: "remote" for a fresh sandbox
  if (body.environment == null) {
    body.environment = 'remote';
  }

  const stream = body.stream === true;

  // Sticky Gemini key per gateway session + quota handoff
  const sticky = new StickyKeyService(c.env);
  const sid = sessionId ?? sessionHeader ?? '';
  let key = await sticky.acquireSticky(sid || crypto.randomUUID(), {
    prefer: 'paid',
  });
  let handoffFrom: string | undefined;

  if (key.needsHandoff && sid) {
    const original = extractInputText(body.input);
    const ho = await new HandoffService(c.env).runAgentHandoff({
      sessionId: sid,
      current: key,
      contextText: original,
      originalUserText: original,
    });
    handoffFrom = ho.oldKeyId;
    key = ho.newKey;
    // After key handoff, always new sandbox with successor prompt
    body.input = [{ type: 'text', text: ho.successorUserText }];
    delete body.previous_interaction_id;
    body.environment = 'remote';
  }

  const createOnce = (apiKey: string) => {
    const adapter = new GeminiInteractionsAdapter(apiKey);
    return adapter.create(body, { stream });
  };

  let result: Response;
  try {
    result = await createOnce(key.apiKey);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const status = e instanceof AppError ? e.status : 0;
    if (
      !stream &&
      (status === 400 || /precondition/i.test(msg)) &&
      (body.previous_interaction_id ||
        (typeof body.environment === 'string' && body.environment !== 'remote'))
    ) {
      delete body.previous_interaction_id;
      body.environment = 'remote';
      result = await createOnce(key.apiKey);
    } else if (
      e instanceof AppError &&
      (e.code === 'RATE_LIMITED' || e.status === 429) &&
      sid
    ) {
      await pool.mark429(key.keyId, 60);
      key = await sticky.rotateSessionKey(sid, key.keyId, 'paid');
      result = await createOnce(key.apiKey);
    } else {
      throw e;
    }
  }

  const usageAfter = await sticky.incrUsage(key.keyId, 1);

  if (stream) {
    const headers: Record<string, string> = {
      'X-Key-Id': key.keyId,
      'X-Key-Usage': `${usageAfter}/${key.limit}`,
      'X-Provider': 'gemini-sticky',
    };
    if (handoffFrom) {
      headers['X-Handoff'] = '1';
      headers['X-Handoff-From'] = handoffFrom;
    }
    if (sessionId) headers['X-Session-Id'] = sessionId;
    return pipeUpstreamSse(result, headers);
  }

  const payload = await result.json();
  const mapped = extractMappedIds(payload);

  // Remember which API key owns this interaction / environment
  {
    const ttl = 86400 * 2;
    if (mapped.interaction_id) {
      await c.env.KEY_POOL.put(`ixkey:${mapped.interaction_id}`, key.keyId, {
        expirationTtl: ttl,
      });
      const rawId = (payload as { id?: string }).id;
      const rawNorm = normalizeInteractionId(rawId);
      if (rawNorm && rawNorm !== mapped.interaction_id) {
        await c.env.KEY_POOL.put(`ixkey:${rawNorm}`, key.keyId, {
          expirationTtl: ttl,
        });
      }
    }
    if (mapped.environment_id) {
      const eid = mapped.environment_id.replace(/^environment-/, '');
      await c.env.KEY_POOL.put(`envkey:${eid}`, key.keyId, {
        expirationTtl: ttl,
      });
      await c.env.KEY_POOL.put(
        `envkey:${mapped.environment_id}`,
        key.keyId,
        { expirationTtl: ttl },
      );
    }
  }

  if (sessionId) {
    await sessions.touch(sessionId, {
      interaction_id: mapped.interaction_id,
      environment_id: mapped.environment_id,
    });
  }

  c.header('X-Session-Id', sessionId ?? '');
  if (mapped.interaction_id) c.header('X-Interaction-Id', mapped.interaction_id);
  if (mapped.environment_id) c.header('X-Environment-Id', mapped.environment_id);
  c.header('X-Key-Id', key.keyId);
  c.header('X-Key-Usage', `${usageAfter}/${key.limit}`);
  c.header('X-Provider', 'gemini-sticky');
  if (handoffFrom) {
    c.header('X-Handoff', '1');
    c.header('X-Handoff-From', handoffFrom);
  }

  return c.json(payload);
});

/**
 * Resolve the Gemini key that created this interaction.
 * Google Interactions are NOT visible across API keys — wrong key → 404.
 * Prefer ixkey:{id} mapping written at create time; then session sticky; then scan all keys.
 * Does not consume RPM slots (read-only materialize).
 */
async function resolveInteractionKey(
  env: Env,
  interactionId: string,
  sessionId?: string | null,
  preferredKeyId?: string | null,
): Promise<{ apiKey: string; keyId: string }> {
  const pool = new KeyPool(env);
  const sticky = new StickyKeyService(env);
  const id = normalizeInteractionId(interactionId) ?? interactionId;
  const allMeta = [
    ...pool.listCandidates('paid'),
    ...pool.listCandidates('free'),
  ];
  const secretOf = (keyId: string): string | null => {
    const meta = allMeta.find((m) => m.keyId === keyId);
    if (!meta) return null;
    const raw = (env as unknown as Record<string, string | undefined>)[
      meta.secretRef
    ];
    return raw && raw.length > 0 ? raw : null;
  };

  const tryIds: string[] = [];
  if (preferredKeyId) tryIds.push(preferredKeyId);
  const stored = await env.KEY_POOL.get(`ixkey:${id}`);
  if (stored && !tryIds.includes(stored)) tryIds.push(stored);
  if (sessionId) {
    const bound = await sticky.getBoundKeyId(sessionId);
    if (bound && !tryIds.includes(bound)) tryIds.push(bound);
  }
  for (const m of allMeta) {
    if (!tryIds.includes(m.keyId)) tryIds.push(m.keyId);
  }

  let lastErr: unknown;
  for (const keyId of tryIds) {
    const apiKey = secretOf(keyId);
    if (!apiKey) continue;
    try {
      const adapter = new GeminiInteractionsAdapter(apiKey);
      // try both raw and normalized id forms
      try {
        await adapter.get(id);
      } catch {
        if (id !== interactionId) await adapter.get(interactionId);
        else throw new Error('not found');
      }
      await env.KEY_POOL.put(`ixkey:${id}`, keyId, {
        expirationTtl: 86400 * 2,
      });
      return { apiKey, keyId };
    } catch (e) {
      lastErr = e;
      continue;
    }
  }

  throw lastErr instanceof AppError
    ? lastErr
    : new AppError(
        'NOT_FOUND',
        'Interaction not found on any configured Gemini key (wrong key or expired)',
        {
          status: 404,
          details: {
            interaction_id: id,
            tried_keys: tryIds.slice(0, 8),
            hint: 'GET must use the same API key that created the interaction',
          },
        },
      );
}

interactions.get('/:id', async (c) => {
  const interactionId =
    normalizeInteractionId(c.req.param('id')) ?? c.req.param('id');
  const sessionId = c.req.header('X-Session-Id');
  const preferredKeyId =
    c.req.header('X-Interaction-Key-Id') || c.req.header('X-Key-Id');

  const { apiKey, keyId } = await resolveInteractionKey(
    c.env,
    interactionId,
    sessionId,
    preferredKeyId,
  );
  const adapter = new GeminiInteractionsAdapter(apiKey);
  let payload: unknown;
  try {
    payload = await adapter.get(interactionId);
  } catch {
    payload = await adapter.get(c.req.param('id'));
  }

  const mapped = extractMappedIds(payload);
  if (sessionId && (mapped.interaction_id || mapped.environment_id)) {
    const sessions = new SessionManager(c.env);
    await sessions.touch(sessionId, {
      interaction_id: mapped.interaction_id,
      environment_id: mapped.environment_id,
    });
  }

  // Background create often returns env only after poll — bind env→key here too.
  if (mapped.environment_id) {
    const ttl = 86400 * 2;
    const eid = mapped.environment_id.replace(/^environment-/, '');
    await c.env.KEY_POOL.put(`envkey:${eid}`, keyId, { expirationTtl: ttl });
    await c.env.KEY_POOL.put(`envkey:${mapped.environment_id}`, keyId, {
      expirationTtl: ttl,
    });
  }
  if (mapped.interaction_id) {
    await c.env.KEY_POOL.put(`ixkey:${mapped.interaction_id}`, keyId, {
      expirationTtl: 86400 * 2,
    });
  }

  c.header('X-Key-Id', keyId);
  if (mapped.environment_id) c.header('X-Environment-Id', mapped.environment_id);
  if (mapped.interaction_id) c.header('X-Interaction-Id', mapped.interaction_id);
  return c.json(payload);
});

interactions.post('/:id/cancel', async (c) => {
  const interactionId = c.req.param('id');
  const sessionId = c.req.header('X-Session-Id');
  const { apiKey, keyId } = await resolveInteractionKey(
    c.env,
    interactionId,
    sessionId,
  );
  const adapter = new GeminiInteractionsAdapter(apiKey);
  const payload = await adapter.cancel(interactionId);
  c.header('X-Key-Id', keyId);
  return c.json(payload);
});

export default interactions;
