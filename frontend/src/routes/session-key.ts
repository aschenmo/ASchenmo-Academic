import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { StickyKeyService } from '../services/sticky-key';

const sessionKey = new Hono<{ Bindings: Env; Variables: AppVariables }>();

/** GET /v1/session/key — sticky key + usage for current X-Session-Id */
sessionKey.get('/', async (c) => {
  const sessionId = c.req.header('X-Session-Id')?.trim() || '';
  const sticky = new StickyKeyService(c.env);
  const bound = sessionId ? await sticky.getBoundKeyId(sessionId) : null;
  const usage = bound ? await sticky.getUsage(bound) : 0;
  return c.json({
    session_id: sessionId || null,
    key_id: bound,
    usage,
    limit: sticky.dailyLimit,
    handoff_at: sticky.handoffAt,
    needs_handoff: bound ? usage >= sticky.handoffAt : false,
    usage_label: bound ? `${usage}/${sticky.dailyLimit}` : null,
  });
});

/** POST /v1/session/key/reset — new conversation: clear sticky (next call picks key) */
sessionKey.post('/reset', async (c) => {
  const sessionId = c.req.header('X-Session-Id')?.trim() || '';
  const sticky = new StickyKeyService(c.env);
  if (sessionId) await sticky.clearSession(sessionId);
  return c.json({ ok: true, session_id: sessionId || null });
});

export default sessionKey;
