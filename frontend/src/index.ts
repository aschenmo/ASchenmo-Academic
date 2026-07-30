import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env, AppVariables } from './env';
import { requestId } from './middleware/request-id';
import { auth } from './middleware/auth';
import { errorHandler } from './middleware/error-handler';
import health from './routes/health';
import interactions from './routes/interactions';
import openai from './routes/openai';
import embeddings from './routes/embeddings';
import providers from './routes/providers';
import models from './routes/models';
import sessionKey from './routes/session-key';
import sessions from './routes/sessions';
import tasks from './routes/tasks';
import artifacts from './routes/artifacts';
import environments from './routes/environments';
import approvals from './routes/approvals';
import projects from './routes/projects';

// Re-export DO + Workflow for wrangler
export { KeyRateLimiter } from './durable-objects/key-rate-limiter';
export { LongTaskWorkflow } from './workflows/long-task';

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.onError(errorHandler);
app.use('*', requestId);

app.use(
  '*',
  cors({
    origin: (origin, c) => {
      if (!origin) return '*';
      if (c.env.ENVIRONMENT !== 'production') return origin;
      const allowed = [
        'https://aschenmo.dpdns.org',
        'tauri://localhost',
        'http://localhost:1420',
        'http://127.0.0.1:1420',
        'http://localhost:5173',
        'http://127.0.0.1:5173',
      ];
      return allowed.includes(origin) ? origin : allowed[0];
    },
    allowHeaders: [
      'Authorization',
      'Content-Type',
      'X-Request-Id',
      'X-Session-Id',
      'X-Project-Id',
      'X-Force-New-Sandbox',
      'X-Interaction-Key-Id',
      'X-Key-Id',
      'Last-Event-ID',
    ],
    exposeHeaders: [
      'X-Request-Id',
      'X-Session-Id',
      'X-Interaction-Id',
      'X-Environment-Id',
      'X-Provider',
      'X-Key-Id',
      'X-Key-Usage',
      'X-Handoff',
      'X-Handoff-From',
      'X-Model',
      'X-Model-Role',
      'Retry-After',
      'Content-Disposition',
      'X-Snapshot-Bytes',
      'Content-Length',
      'X-Snapshot-Mode',
      'X-Artifacts-Kept',
      'X-Artifacts-Skipped',
      'X-Artifacts-Names',
    ],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 86400,
  }),
);

app.use('*', auth);

app.route('/health', health);
app.get('/', (c) =>
  c.json({
    name: 'antigravity-gateway',
    version: c.env.VERSION ?? '0.1.0',
    docs: '开发契约/',
  }),
);

app.route('/v1beta/interactions', interactions);
app.route('/v1/chat/completions', openai);
app.route('/v1/embeddings', embeddings);
app.route('/v1/providers', providers);
app.route('/v1/models', models);
app.route('/v1/session/key', sessionKey);

const api = new Hono<{ Bindings: Env; Variables: AppVariables }>();
api.route('/sessions', sessions);
api.route('/tasks', tasks);
api.route('/artifacts', artifacts);
api.route('/environments', environments);
api.route('/approvals', approvals);
api.route('/projects', projects);
app.route('/api/v1', api);

export default app;
