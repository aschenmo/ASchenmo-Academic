import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { ArtifactService } from '../services/artifact-service';
import { AppError } from '../lib/errors';

const artifacts = new Hono<{ Bindings: Env; Variables: AppVariables }>();

artifacts.post('/presign-upload', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    project_id?: string;
    filename?: string;
    content_type?: string;
    size_bytes?: number;
    sha256?: string;
  } | null;

  if (!body?.project_id || !body.filename || !body.content_type || body.size_bytes == null) {
    throw new AppError(
      'VALIDATION_ERROR',
      'project_id, filename, content_type, size_bytes required',
    );
  }

  const svc = new ArtifactService(c.env);
  const result = await svc.presignUpload({
    projectId: body.project_id,
    filename: body.filename,
    contentType: body.content_type,
    sizeBytes: body.size_bytes,
    sha256: body.sha256,
  });
  return c.json(result);
});

artifacts.post('/presign-download', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    artifact_id?: string;
    ttl_seconds?: number;
  } | null;
  if (!body?.artifact_id) {
    throw new AppError('VALIDATION_ERROR', 'artifact_id required');
  }
  const svc = new ArtifactService(c.env);
  const result = await svc.presignDownload(body.artifact_id, body.ttl_seconds);
  return c.json(result);
});

artifacts.post('/:artifactId/complete', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    size_bytes?: number;
    sha256?: string;
  };
  const svc = new ArtifactService(c.env);
  const result = await svc.complete(c.req.param('artifactId'), {
    sizeBytes: body.size_bytes,
    sha256: body.sha256,
  });
  return c.json(result);
});

artifacts.put('/:artifactId/direct-upload', async (c) => {
  const svc = new ArtifactService(c.env);
  const contentType = c.req.header('Content-Type') ?? undefined;
  const body = c.req.raw.body;
  if (!body) throw new AppError('VALIDATION_ERROR', 'body required');
  const result = await svc.directUpload(
    c.req.param('artifactId'),
    body,
    contentType,
  );
  return c.json(result);
});

artifacts.get('/:artifactId/direct-download', async (c) => {
  const svc = new ArtifactService(c.env);
  return svc.directDownload(c.req.param('artifactId'));
});

export default artifacts;
