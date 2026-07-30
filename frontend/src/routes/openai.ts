import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import {
  GeminiGenerateAdapter,
  type OpenAIChatRequest,
  type OpenAIMessage,
} from '../adapters/gemini-generate';
import { FallbackOpenAIAdapter } from '../adapters/fallback-openai';
import { ProviderRouter } from '../services/provider-router';
import { KeyPool } from '../services/key-pool';
import { StickyKeyService } from '../services/sticky-key';
import { HandoffService, lastUserText } from '../services/handoff';
import { AppError, UpstreamError } from '../lib/errors';
import {
  defaultModel,
  isRetryableUpstreamBody,
  isRetryableUpstreamStatus,
  modelRetryChain,
  type ModelRole,
} from '../lib/model-policy';

const openai = new Hono<{ Bindings: Env; Variables: AppVariables }>();

function detectRole(model?: string): ModelRole {
  const m = (model ?? '').toLowerCase();
  if (m.includes('embed')) return 'embedding';
  if (m.includes(':web') || m === 'web') return 'web';
  if (m.includes('2.5-flash')) return 'web';
  return 'chat';
}

function stickyChatEnabled(env: Env): boolean {
  // Default ON when any free/paid gemini key exists
  if (env.STICKY_CHAT_DIRECT === '0' || env.STICKY_CHAT_DIRECT === 'false') {
    return false;
  }
  const pool = new KeyPool(env);
  return pool.listCandidates('free').length + pool.listCandidates('paid').length > 0;
}

function setKeyHeaders(
  headers: Headers,
  info: {
    keyId: string;
    usage: number;
    limit: number;
    handoff?: boolean;
    oldKeyId?: string;
  },
) {
  headers.set('X-Key-Id', info.keyId);
  headers.set('X-Key-Usage', `${info.usage}/${info.limit}`);
  if (info.handoff) {
    headers.set('X-Handoff', '1');
    if (info.oldKeyId) headers.set('X-Handoff-From', info.oldKeyId);
  }
}

openai.post('/', async (c) => {
  const body = (await c.req.json().catch(() => null)) as OpenAIChatRequest | null;
  if (!body || !Array.isArray(body.messages)) {
    throw new AppError('VALIDATION_ERROR', 'messages array required');
  }

  const sessionId =
    c.req.header('X-Session-Id')?.trim() ||
    c.req.header('X-Gateway-Session')?.trim() ||
    '';

  const role = detectRole(body.model);
  const chain = modelRetryChain(body.model, role);
  const useSticky = stickyChatEnabled(c.env) && Boolean(sessionId);

  // ── Sticky direct Gemini path (same key per session + handoff) ──
  if (useSticky) {
    const sticky = new StickyKeyService(c.env);
    const handoffSvc = new HandoffService(c.env);
    let key = await sticky.acquireSticky(sessionId, { prefer: 'free' });
    let handoffMeta: { from?: string; doc?: string } = {};

    if (key.needsHandoff) {
      const original = lastUserText(body.messages as OpenAIMessage[]);
      const ho = await handoffSvc.runChatHandoff({
        sessionId,
        current: key,
        messages: body.messages as OpenAIMessage[],
        originalUserText: original,
        summaryModel: chain[0],
      });
      handoffMeta = { from: ho.oldKeyId, doc: ho.handoffDoc };
      key = ho.newKey;
      // Replace last user message with successor prompt; keep system if any
      const msgs = [...(body.messages as OpenAIMessage[])];
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].role === 'user') {
          msgs[i] = { role: 'user', content: ho.successorUserText };
          break;
        }
      }
      body.messages = msgs;
    }

    const attempts: Array<{ model: string; error: string }> = [];
    let lastErr: unknown;

    for (const model of chain) {
      try {
        const adapter = new GeminiGenerateAdapter(key.apiKey);
        const res = await adapter.chatCompletions({ ...body, model });
        const usageAfter = await sticky.incrUsage(key.keyId, 1);
        const headers = new Headers(res.headers);
        headers.set('X-Provider', 'gemini-sticky');
        headers.set('X-Model', model);
        headers.set('X-Model-Role', role);
        setKeyHeaders(headers, {
          keyId: key.keyId,
          usage: usageAfter,
          limit: key.limit,
          handoff: Boolean(handoffMeta.from),
          oldKeyId: handoffMeta.from,
        });
        return new Response(res.body, { status: res.status, headers });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        attempts.push({ model, error: msg.slice(0, 200) });
        lastErr = e;
        if (e instanceof AppError && e.code === 'RATE_LIMITED') {
          await new KeyPool(c.env).mark429(key.keyId, 60);
          // rotate key mid-session on hard 429
          key = await sticky.rotateSessionKey(sessionId, key.keyId, 'free');
          continue;
        }
        if (
          e instanceof UpstreamError ||
          (e instanceof AppError &&
            (isRetryableUpstreamStatus(e.status) ||
              isRetryableUpstreamBody(msg)))
        ) {
          continue;
        }
        throw e;
      }
    }

    throw new AppError('UPSTREAM_ERROR', 'Sticky chat: all models failed', {
      status: 503,
      details: { attempts, last: String(lastErr), keyId: key.keyId },
    });
  }

  // ── Legacy: New API / non-sticky fallbacks ──
  const router = new ProviderRouter(c.env);
  const pool = new KeyPool(c.env);
  const attempts: Array<{ model: string; provider: string; status?: number; error?: string }> =
    [];
  let lastErr: unknown;

  for (const model of chain) {
    try {
      const route = await router.forChatCompletions();

      if (route.provider === 'gemini') {
        const adapter = new GeminiGenerateAdapter(route.apiKey, route.baseUrl);
        try {
          const res = await adapter.chatCompletions({ ...body, model });
          const headers = new Headers(res.headers);
          headers.set('X-Provider', 'gemini');
          headers.set('X-Model', model);
          if (route.keyId) headers.set('X-Key-Id', route.keyId);
          return new Response(res.body, { status: res.status, headers });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          attempts.push({ model, provider: 'gemini', error: msg });
          if (e instanceof AppError && e.code === 'RATE_LIMITED' && route.keyId) {
            await pool.mark429(route.keyId, 60);
            lastErr = e;
            continue;
          }
          if (
            e instanceof UpstreamError ||
            (e instanceof AppError && e.status === 503)
          ) {
            lastErr = e;
            continue;
          }
          throw e;
        }
      }

      const fallback = new FallbackOpenAIAdapter(
        route.apiKey,
        route.baseUrl,
        route.provider,
      );
      let modelToUse = model;
      if (!modelToUse || modelToUse.startsWith('antigravity') || modelToUse === 'web') {
        modelToUse =
          route.provider === 'new-api'
            ? defaultModel(role === 'web' ? 'web' : 'chat')
            : router.defaultChatModel(route.provider);
      }
      try {
        const res = await fallback.chatCompletions({ ...body, model: modelToUse });
        const headers = new Headers(res.headers);
        headers.set('X-Provider', route.provider);
        headers.set('X-Model', modelToUse);
        return new Response(res.body, { status: res.status, headers });
      } catch (e) {
        const status =
          e instanceof AppError
            ? e.status
            : e instanceof UpstreamError
              ? e.status
              : 502;
        const msg = e instanceof Error ? e.message : String(e);
        attempts.push({
          model: modelToUse,
          provider: route.provider,
          status,
          error: msg.slice(0, 200),
        });
        lastErr = e;
        if (
          (e instanceof AppError && e.code === 'RATE_LIMITED') ||
          isRetryableUpstreamStatus(status) ||
          isRetryableUpstreamBody(msg)
        ) {
          continue;
        }
        throw e;
      }
    } catch (e) {
      lastErr = e;
      if (e instanceof AppError && e.code === 'TASK_NO_HEALTHY_PROVIDER') throw e;
      const msg = e instanceof Error ? e.message : String(e);
      if (isRetryableUpstreamBody(msg)) continue;
      throw e;
    }
  }

  throw new AppError(
    'UPSTREAM_ERROR',
    `All models in chain failed for role=${role}`,
    {
      status: 503,
      details: { role, chain, attempts, last: String(lastErr) },
    },
  );
});

export default openai;
