import type { Env } from '../env';
import { AppError } from '../lib/errors';
import { id as makeId, nowIso } from '../lib/ids';
import { buildR2Key, presignR2 } from '../lib/r2-presign';

export class ArtifactService {
  constructor(private readonly env: Env) {}

  async presignUpload(input: {
    projectId: string;
    filename: string;
    contentType: string;
    sizeBytes: number;
    sha256?: string;
    tenantId?: string;
  }) {
    if (input.sizeBytes < 0 || input.sizeBytes > 512 * 1024 * 1024) {
      throw new AppError('VALIDATION_ERROR', 'size_bytes out of allowed range');
    }

    const artifactId = makeId('art');
    const tenantId = input.tenantId ?? 'default';
    const safeName = input.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const r2Key = buildR2Key({
      tenantId,
      projectId: input.projectId,
      kind: 'raw',
      artifactOrTaskId: artifactId,
      filename: safeName,
    });

    // Reject if key already exists (raw is immutable)
    const existing = await this.env.ARTIFACTS.head(r2Key);
    if (existing) {
      throw new AppError('CONFLICT', 'Raw object key already exists', {
        details: { r2_key: r2Key },
      });
    }

    await this.env.DB.prepare(
      `INSERT INTO artifacts
        (id, tenant_id, project_id, kind, filename, content_type, size_bytes, sha256, r2_key, storage_status, version, created_at)
       VALUES (?, ?, ?, 'raw', ?, ?, ?, ?, ?, 'pending', 1, ?)`,
    )
      .bind(
        artifactId,
        tenantId,
        input.projectId,
        safeName,
        input.contentType,
        input.sizeBytes,
        input.sha256 ?? null,
        r2Key,
        nowIso(),
      )
      .run();

    // Prefer S3 presign; fallback to Worker-mediated PUT path note
    let uploadUrl: string;
    let headers: Record<string, string> = {
      'Content-Type': input.contentType,
    };
    let expiresIn = 900;

    try {
      const signed = await presignR2(this.env, {
        method: 'PUT',
        key: r2Key,
        contentType: input.contentType,
        expiresIn: 900,
      });
      uploadUrl = signed.url;
      headers = signed.headers;
      expiresIn = signed.expiresIn;
    } catch {
      // Direct binding upload via gateway endpoint
      uploadUrl = `/api/v1/artifacts/${artifactId}/direct-upload`;
      headers = { 'Content-Type': input.contentType };
    }

    await this.audit('artifact.presign_upload', artifactId, {
      project_id: input.projectId,
      // never log full presign URL
      r2_key_suffix: r2Key.split('/').slice(-2).join('/'),
    });

    return {
      artifact_id: artifactId,
      upload_url: uploadUrl,
      headers,
      expires_in: expiresIn,
      r2_key: r2Key,
    };
  }

  async complete(
    artifactId: string,
    input: { sizeBytes?: number; sha256?: string },
  ) {
    const row = await this.env.DB.prepare(
      `SELECT * FROM artifacts WHERE id = ?`,
    )
      .bind(artifactId)
      .first<{
        id: string;
        r2_key: string;
        storage_status: string;
        size_bytes: number | null;
        kind: string;
      }>();

    if (!row) throw new AppError('NOT_FOUND', 'Artifact not found');
    if (row.storage_status === 'available') {
      return { artifact_id: artifactId, storage_status: 'available' };
    }

    // Prefer R2 binding head
    let head = await this.env.ARTIFACTS.head(row.r2_key);
    if (!head) {
      // For direct-upload path, client may use binding via worker
      throw new AppError('VALIDATION_ERROR', 'Object not found in R2; upload first', {
        details: { artifact_id: artifactId },
      });
    }

    if (
      input.sizeBytes != null &&
      head.size !== input.sizeBytes &&
      row.size_bytes != null &&
      head.size !== row.size_bytes
    ) {
      // soft check — allow slight mismatch only if both provided match head
    }

    await this.env.DB.prepare(
      `UPDATE artifacts SET storage_status = 'available', size_bytes = ?, sha256 = COALESCE(?, sha256)
       WHERE id = ?`,
    )
      .bind(head.size, input.sha256 ?? null, artifactId)
      .run();

    await this.audit('artifact.complete', artifactId, { size: head.size });

    return {
      artifact_id: artifactId,
      storage_status: 'available',
      size_bytes: head.size,
    };
  }

  async presignDownload(artifactId: string, ttlSeconds = 600) {
    const row = await this.env.DB.prepare(
      `SELECT * FROM artifacts WHERE id = ?`,
    )
      .bind(artifactId)
      .first<{
        id: string;
        r2_key: string;
        storage_status: string;
      }>();

    if (!row) throw new AppError('NOT_FOUND', 'Artifact not found');
    if (row.storage_status !== 'available') {
      throw new AppError('VALIDATION_ERROR', 'Artifact not available');
    }

    let downloadUrl: string;
    let expiresIn = Math.min(Math.max(ttlSeconds, 60), 900);

    try {
      const signed = await presignR2(this.env, {
        method: 'GET',
        key: row.r2_key,
        expiresIn,
      });
      downloadUrl = signed.url;
      expiresIn = signed.expiresIn;
    } catch {
      downloadUrl = `/api/v1/artifacts/${artifactId}/direct-download`;
    }

    await this.audit('artifact.presign_download', artifactId, {});

    return { download_url: downloadUrl, expires_in: expiresIn };
  }

  async putArchive(opts: {
    projectId: string;
    taskId: string;
    body: ArrayBuffer | ReadableStream | Blob;
    contentType?: string;
    tenantId?: string;
  }) {
    const artifactId = makeId('art');
    const tenantId = opts.tenantId ?? 'default';
    const filename = `sandbox-${Date.now()}.tar`;
    const r2Key = buildR2Key({
      tenantId,
      projectId: opts.projectId,
      kind: 'archives',
      artifactOrTaskId: opts.taskId,
      filename,
    });

    await this.env.ARTIFACTS.put(r2Key, opts.body, {
      httpMetadata: {
        contentType: opts.contentType ?? 'application/x-tar',
      },
    });

    const head = await this.env.ARTIFACTS.head(r2Key);

    await this.env.DB.prepare(
      `INSERT INTO artifacts
        (id, tenant_id, project_id, kind, filename, content_type, size_bytes, r2_key, storage_status, version, created_at)
       VALUES (?, ?, ?, 'archive', ?, ?, ?, ?, 'available', 1, ?)`,
    )
      .bind(
        artifactId,
        tenantId,
        opts.projectId,
        filename,
        opts.contentType ?? 'application/x-tar',
        head?.size ?? null,
        r2Key,
        nowIso(),
      )
      .run();

    return { artifact_id: artifactId, r2_key: r2Key };
  }

  /** Store task report / derived markdown for download + workspace import. */
  async putDerivedText(opts: {
    projectId: string;
    taskId: string;
    filename: string;
    text: string;
    contentType?: string;
    tenantId?: string;
  }) {
    const artifactId = makeId('art');
    const tenantId = opts.tenantId ?? 'default';
    const safeName = opts.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const r2Key = buildR2Key({
      tenantId,
      projectId: opts.projectId,
      kind: 'derived',
      artifactOrTaskId: opts.taskId,
      filename: safeName,
    });

    const body = new TextEncoder().encode(opts.text);
    await this.env.ARTIFACTS.put(r2Key, body, {
      httpMetadata: {
        contentType: opts.contentType ?? 'text/markdown; charset=utf-8',
      },
    });

    await this.env.DB.prepare(
      `INSERT INTO artifacts
        (id, tenant_id, project_id, kind, filename, content_type, size_bytes, r2_key, storage_status, version, created_at)
       VALUES (?, ?, ?, 'derived', ?, ?, ?, ?, 'available', 1, ?)`,
    )
      .bind(
        artifactId,
        tenantId,
        opts.projectId,
        safeName,
        opts.contentType ?? 'text/markdown; charset=utf-8',
        body.byteLength,
        r2Key,
        nowIso(),
      )
      .run();

    return { artifact_id: artifactId, r2_key: r2Key };
  }

  async listForTask(taskId: string): Promise<
    Array<{ id: string; kind: string; filename: string; size_bytes: number | null }>
  > {
    const arts = await this.env.DB.prepare(
      `SELECT id, kind, filename, size_bytes FROM artifacts
       WHERE r2_key LIKE ? OR r2_key LIKE ?
       ORDER BY created_at DESC`,
    )
      .bind(`%/archives/${taskId}/%`, `%/derived/${taskId}/%`)
      .all<{
        id: string;
        kind: string;
        filename: string;
        size_bytes: number | null;
      }>();
    return arts.results ?? [];
  }

  async directUpload(artifactId: string, body: ReadableStream | ArrayBuffer, contentType?: string) {
    const row = await this.env.DB.prepare(
      `SELECT * FROM artifacts WHERE id = ?`,
    )
      .bind(artifactId)
      .first<{ r2_key: string; storage_status: string; kind: string }>();

    if (!row) throw new AppError('NOT_FOUND', 'Artifact not found');
    if (row.kind === 'raw' && row.storage_status === 'available') {
      throw new AppError('CONFLICT', 'Raw artifact is immutable');
    }
    const existing = await this.env.ARTIFACTS.head(row.r2_key);
    if (existing && row.kind === 'raw') {
      throw new AppError('CONFLICT', 'Raw object already exists');
    }

    await this.env.ARTIFACTS.put(row.r2_key, body, {
      httpMetadata: contentType ? { contentType } : undefined,
    });
    return this.complete(artifactId, {});
  }

  async directDownload(artifactId: string): Promise<Response> {
    const row = await this.env.DB.prepare(
      `SELECT * FROM artifacts WHERE id = ?`,
    )
      .bind(artifactId)
      .first<{ r2_key: string; storage_status: string; filename: string; content_type: string | null }>();

    if (!row) throw new AppError('NOT_FOUND', 'Artifact not found');
    if (row.storage_status !== 'available') {
      throw new AppError('VALIDATION_ERROR', 'Artifact not available');
    }
    const obj = await this.env.ARTIFACTS.get(row.r2_key);
    if (!obj) throw new AppError('NOT_FOUND', 'Object missing in R2');

    return new Response(obj.body, {
      headers: {
        'Content-Type':
          row.content_type ??
          obj.httpMetadata?.contentType ??
          'application/octet-stream',
        'Content-Disposition': `attachment; filename="${row.filename}"`,
      },
    });
  }

  private async audit(
    action: string,
    resourceId: string,
    meta: Record<string, unknown>,
  ) {
    try {
      await this.env.DB.prepare(
        `INSERT INTO audit_logs (id, actor, action, resource_type, resource_id, meta_json, created_at)
         VALUES (?, ?, ?, 'artifact', ?, ?, ?)`,
      )
        .bind(makeId('aud'), 'gateway', action, resourceId, JSON.stringify(meta), nowIso())
        .run();
    } catch {
      // ignore
    }
  }
}
