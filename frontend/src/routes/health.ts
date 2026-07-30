import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';

const health = new Hono<{ Bindings: Env; Variables: AppVariables }>();

health.get('/', (c) => {
  return c.json({
    status: 'ok',
    version: c.env.VERSION ?? '0.1.0',
    time: new Date().toISOString(),
    environment: c.env.ENVIRONMENT ?? 'dev',
  });
});

export default health;
