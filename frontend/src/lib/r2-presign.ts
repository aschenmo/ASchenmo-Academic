import { AwsClient } from 'aws4fetch';
import type { Env } from '../env';

export type PresignOptions = {
  method: 'PUT' | 'GET';
  key: string;
  contentType?: string;
  expiresIn?: number;
  maxSize?: number;
};

/**
 * S3-compatible presigned URL for R2.
 * Requires R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_ACCOUNT_ID secrets.
 */
export async function presignR2(
  env: Env,
  opts: PresignOptions,
): Promise<{ url: string; expiresIn: number; headers: Record<string, string> }> {
  const accountId = env.R2_ACCOUNT_ID;
  const accessKeyId = env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY;
  const bucket = env.R2_BUCKET ?? 'antigravity-prod';

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error('R2 S3 credentials not configured (R2_ACCOUNT_ID / keys)');
  }

  const expiresIn = opts.expiresIn ?? 900;
  const endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  const url = new URL(`${endpoint}/${bucket}/${opts.key}`);
  url.searchParams.set('X-Amz-Expires', String(expiresIn));

  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region: 'auto',
  });

  const headers: Record<string, string> = {};
  if (opts.method === 'PUT' && opts.contentType) {
    headers['Content-Type'] = opts.contentType;
  }

  const signed = await client.sign(
    new Request(url.toString(), { method: opts.method, headers }),
    { aws: { signQuery: true } },
  );

  return {
    url: signed.url,
    expiresIn,
    headers: opts.method === 'PUT' && opts.contentType
      ? { 'Content-Type': opts.contentType }
      : {},
  };
}

export function buildR2Key(opts: {
  tenantId: string;
  projectId: string;
  kind: 'raw' | 'derived' | 'archives';
  artifactOrTaskId: string;
  filename: string;
  version?: number;
}): string {
  const { tenantId, projectId, kind, artifactOrTaskId, filename, version } = opts;
  if (kind === 'raw') {
    return `tenant/${tenantId}/projects/${projectId}/raw/${artifactOrTaskId}/${filename}`;
  }
  if (kind === 'derived') {
    const v = version ?? 1;
    return `tenant/${tenantId}/projects/${projectId}/derived/${artifactOrTaskId}/v${v}/${filename}`;
  }
  return `tenant/${tenantId}/projects/${projectId}/archives/${artifactOrTaskId}/${filename}`;
}
