import { createMiddleware } from 'hono/factory';
import type { Env, AppVariables } from '../env';
import { AppError } from '../lib/errors';
import { id as makeId } from '../lib/ids';

const PUBLIC_PATHS = new Set(['/health', '/openapi.json']);

export const auth = createMiddleware<{
  Bindings: Env;
  Variables: AppVariables;
}>(async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (PUBLIC_PATHS.has(path) || path === '/') {
    await next();
    return;
  }

  const header = c.req.header('Authorization');
  if (!header || !header.startsWith('Bearer ')) {
    await writeAuthFailureAudit(c.env, 'missing_bearer');
    throw new AppError('UNAUTHORIZED', 'Missing or invalid Authorization header');
  }

  const token = header.slice('Bearer '.length).trim();
  const expected = c.env.GATEWAY_TOKEN;

  if (!expected || !token || !timingSafeEqual(token, expected)) {
    await writeAuthFailureAudit(c.env, 'invalid_token');
    throw new AppError('UNAUTHORIZED', 'Invalid gateway token');
  }

  await next();
});

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    // still compare to reduce timing leak of length
    let r = 0;
    const max = Math.max(a.length, b.length);
    for (let i = 0; i < max; i++) {
      r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    }
    return false;
  }
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

async function writeAuthFailureAudit(env: Env, reason: string): Promise<void> {
  try {
    // Sample-friendly: always write for MVP
    await env.DB.prepare(
      `INSERT INTO audit_logs (id, actor, action, resource_type, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))`,
    )
      .bind(makeId('aud'), null, 'auth.failed', 'gateway', JSON.stringify({ reason }))
      .run();
  } catch {
    // DB may not be migrated yet; ignore
  }
}
