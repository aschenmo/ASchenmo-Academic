import { createMiddleware } from 'hono/factory';
import type { Env, AppVariables } from '../env';
import { uuid } from '../lib/ids';

export const requestId = createMiddleware<{
  Bindings: Env;
  Variables: AppVariables;
}>(async (c, next) => {
  const existing = c.req.header('X-Request-Id');
  const id = existing && existing.length > 0 ? existing : uuid();
  c.set('requestId', id);
  c.header('X-Request-Id', id);
  await next();
});
