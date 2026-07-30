import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { AppError } from '../lib/errors';
import { id as makeId, nowIso } from '../lib/ids';

const projects = new Hono<{ Bindings: Env; Variables: AppVariables }>();

projects.post('/', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    name?: string;
    description?: string;
  } | null;
  if (!body?.name) {
    throw new AppError('VALIDATION_ERROR', 'name required');
  }
  const projectId = makeId('proj');
  await c.env.DB.prepare(
    `INSERT INTO projects (id, tenant_id, name, description, created_at)
     VALUES (?, 'default', ?, ?, ?)`,
  )
    .bind(projectId, body.name, body.description ?? null, nowIso())
    .run();

  return c.json(
    {
      id: projectId,
      name: body.name,
      description: body.description ?? null,
      tenant_id: 'default',
    },
    201,
  );
});

projects.get('/', async (c) => {
  const result = await c.env.DB.prepare(
    `SELECT id, tenant_id, name, description, created_at FROM projects
     ORDER BY created_at DESC LIMIT 100`,
  ).all();
  return c.json({ items: result.results ?? [] });
});

projects.get('/:projectId', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT id, tenant_id, name, description, created_at FROM projects WHERE id = ?`,
  )
    .bind(c.req.param('projectId'))
    .first();
  if (!row) throw new AppError('NOT_FOUND', 'Project not found');
  return c.json(row);
});

export default projects;
