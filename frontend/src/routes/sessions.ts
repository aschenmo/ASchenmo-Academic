import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { SessionManager } from '../services/session-manager';
import { AGENT_ANTIGRAVITY } from '../adapters/gemini-interactions';
import { AppError } from '../lib/errors';

const sessions = new Hono<{ Bindings: Env; Variables: AppVariables }>();

sessions.post('/', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    project_id?: string;
    agent?: string;
  };
  const projectId = body.project_id ?? 'proj_default';
  const agent = body.agent ?? AGENT_ANTIGRAVITY;
  const mgr = new SessionManager(c.env);
  const created = await mgr.create(projectId, agent);
  return c.json(created, 201);
});

sessions.get('/:sessionId', async (c) => {
  const mgr = new SessionManager(c.env);
  const row = await mgr.get(c.req.param('sessionId'));
  // Never leak secrets
  return c.json({
    session_id: row.session_id,
    project_id: row.project_id,
    latest_interaction_id: row.latest_interaction_id,
    environment_id: row.environment_id,
    agent: row.agent,
    created_at: row.created_at,
    expires_at: row.expires_at,
  });
});

sessions.delete('/:sessionId', async (c) => {
  const mgr = new SessionManager(c.env);
  await mgr.softDelete(c.req.param('sessionId'));
  return c.json({ ok: true });
});

export default sessions;
