import { useState } from 'react';
import { downloadUrl, uploadFile } from '../api/artifacts';
import { getConfig } from '../stores/session';
import { logger } from '../lib/logger';

export function UploadView() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [artifactId, setArtifactId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const onUpload = async () => {
    if (!file) return;
    setBusy(true);
    setErr(null);
    try {
      logger.info('upload', 'start', {
        name: file.name,
        size: file.size,
        type: file.type,
      });
      const { artifact_id } = await uploadFile(file);
      setArtifactId(artifact_id);
      logger.info('upload', 'ok', { artifact_id });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(msg);
      logger.error('upload', 'failed', { error: msg });
    } finally {
      setBusy(false);
    }
  };

  const onDownload = async () => {
    if (!artifactId) return;
    setBusy(true);
    try {
      const url = await downloadUrl(artifactId);
      const cfg = getConfig();
      logger.info('upload', 'download', { url: url.slice(0, 80) });
      if (url.includes(cfg.baseUrl)) {
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${cfg.token}` },
        });
        if (!res.ok) throw new Error(`download ${res.status}`);
        const blob = await res.blob();
        const obj = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = obj;
        a.download = file?.name ?? 'download';
        a.click();
        URL.revokeObjectURL(obj);
      } else {
        window.open(url, '_blank');
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(msg);
      logger.error('upload', 'download failed', { error: msg });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="content-scroll">
      <div className="content-inner">
        <div className="card">
          <h3>上传到 R2（经网关）</h3>
          <p className="muted small">
            客户端不持有 R2 密钥：presign → PUT → complete。
          </p>
          <div className="form-group">
            <input
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          {file && (
            <p className="muted small">
              {file.name} · {(file.size / 1024).toFixed(1)} KB
            </p>
          )}
          {err && <p className="error-text">{err}</p>}
          {artifactId && (
            <p>
              artifact_id: <code>{artifactId}</code>
            </p>
          )}
          <div className="btn-row">
            <button
              type="button"
              className="btn-primary"
              disabled={!file || busy}
              onClick={() => void onUpload()}
            >
              {busy ? '处理中…' : '上传'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={!artifactId || busy}
              onClick={() => void onDownload()}
            >
              下载校验
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
