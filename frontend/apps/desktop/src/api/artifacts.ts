import { apiJson } from './client';
import { getConfig, getSession } from '../stores/session';

export type PresignUpload = {
  artifact_id: string;
  upload_url: string;
  headers: Record<string, string>;
  expires_in: number;
  r2_key: string;
};

export async function presignUpload(file: File): Promise<PresignUpload> {
  const session = getSession();
  return apiJson('/api/v1/artifacts/presign-upload', {
    method: 'POST',
    body: {
      project_id: session.projectId,
      filename: file.name,
      content_type: file.type || 'application/octet-stream',
      size_bytes: file.size,
    },
  });
}

export async function completeUpload(
  artifactId: string,
  sizeBytes: number,
): Promise<{ artifact_id: string; storage_status: string }> {
  return apiJson(`/api/v1/artifacts/${artifactId}/complete`, {
    method: 'POST',
    body: { size_bytes: sizeBytes },
  });
}

export async function presignDownload(
  artifactId: string,
): Promise<{ download_url: string; expires_in: number }> {
  return apiJson('/api/v1/artifacts/presign-download', {
    method: 'POST',
    body: { artifact_id: artifactId, ttl_seconds: 600 },
  });
}

/** Full upload: presign → PUT → complete */
export async function uploadFile(file: File): Promise<{ artifact_id: string }> {
  const presign = await presignUpload(file);
  const cfg = getConfig();
  let uploadUrl = presign.upload_url;
  if (uploadUrl.startsWith('/')) {
    uploadUrl = `${cfg.baseUrl.replace(/\/$/, '')}${uploadUrl}`;
  }

  const headers: Record<string, string> = {
    ...(presign.headers ?? {}),
  };
  if (!headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = file.type || 'application/octet-stream';
  }
  // Gateway direct-upload needs Bearer
  if (uploadUrl.includes(cfg.baseUrl) || presign.upload_url.startsWith('/')) {
    headers.Authorization = `Bearer ${cfg.token}`;
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers,
    body: file,
  });
  if (!putRes.ok) {
    const t = await putRes.text().catch(() => '');
    throw new Error(`upload failed ${putRes.status}: ${t.slice(0, 200)}`);
  }

  // direct-upload may already complete
  try {
    await completeUpload(presign.artifact_id, file.size);
  } catch {
    // ignore if already available
  }

  return { artifact_id: presign.artifact_id };
}

export async function downloadUrl(artifactId: string): Promise<string> {
  const { download_url } = await presignDownload(artifactId);
  if (download_url.startsWith('/')) {
    const cfg = getConfig();
    return `${cfg.baseUrl.replace(/\/$/, '')}${download_url}`;
  }
  return download_url;
}

export async function createSessionOnGateway(): Promise<{
  session_id: string;
  project_id: string;
  agent: string;
  expires_at: string;
}> {
  const s = getSession();
  return apiJson('/api/v1/sessions', {
    method: 'POST',
    body: { project_id: s.projectId, agent: s.agent },
    session: false,
  });
}
