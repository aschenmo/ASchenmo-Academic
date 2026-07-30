/**
 * Canvas-style sandbox file browser (Perplexity / Gemini / Claude artifact panel).
 * Official env tar is a near-full rootfs — we only show agent work products by default.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  decodeText,
  displayTarName,
  downloadBytes,
  isImagePath,
  isTextPath,
  isUserArtifactPath,
  normalizeTarPath,
  parseTarAsync,
  pickDefaultArtifact,
  sortArtifacts,
  type TarEntry,
} from '../lib/tar';
import { downloadEnvironmentSnapshot } from '../api/environments';
import { showToast } from '../lib/toast';
import { logger } from '../lib/logger';
import { MarkdownBody } from './MarkdownBody';
import { parseVizSpec } from '../lib/vizSpec';
import { publishViz } from '../lib/vizBus';


type Props = {
  envId: string | null;
  keyId?: string | null;
  open: boolean;
  onClose: () => void;
  autoSync?: boolean;
  /** D8: 每轮 Agent 回复完成后父组件递增此计数，画布据此静默增量同步（同 env 后续轮产物不刷新的修复） */
  syncNonce?: number;
};

function extractBase64ImageUrl(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.startsWith('data:image/') && trimmed.includes(';base64,')) {
    return trimmed;
  }
  const match = text.match(/(data:image\/(?:png|jpg|jpeg|svg\+xml|webp);base64,[A-Za-z0-9+/=]+)/i);
  if (match) {
    return match[1];
  }
  return null;
}

export function SandboxCanvas({
  envId,
  keyId,
  open,
  onClose,
  autoSync = true,
  syncNonce = 0,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [viewMode, setViewMode] = useState<'render' | 'code'>('render');
  const [entries, setEntries] = useState<TarEntry[]>([]);
  const [rawTar, setRawTar] = useState<ArrayBuffer | null>(null);
  const [tarName, setTarName] = useState('snapshot.tar');
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  /** Default OFF: hide /usr/local, dist-packages, OS image noise */
  const [showSystem, setShowSystem] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** D4: 应用内全屏预览 HTML 产物（替代 window.open + document.write，防 Token 被窃） */
  const [htmlFullscreen, setHtmlFullscreen] = useState(false);
  const lastSyncedEnv = useRef<string | null>(null);
  const failedEnv = useRef<string | null>(null);
  const inFlight = useRef(false);
  const previewUrlRef = useRef<string | null>(null);

  const allFiles = useMemo(
    () => entries.filter((e) => e.type === 'file'),
    [entries],
  );

  const artifactFiles = useMemo(
    () => allFiles.filter((f) => isUserArtifactPath(f.name)).sort(sortArtifacts),
    [allFiles],
  );

  const systemCount = allFiles.length - artifactFiles.length;

  const files = useMemo(() => {
    const base = showSystem
      ? [...allFiles].sort(sortArtifacts)
      : artifactFiles;
    if (!filter.trim()) return base;
    const q = filter.toLowerCase();
    return base.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        displayTarName(f.name).toLowerCase().includes(q),
    );
  }, [allFiles, artifactFiles, filter, showSystem]);

  const current =
    files.find((f) => f.name === selected) ??
    allFiles.find((f) => f.name === selected) ??
    null;

  const htmlUrlRef = useRef<string | null>(null);

  const previewUrl = useMemo(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    if (!current || !isImagePath(current.name)) return null;
    const mime = current.name.endsWith('.svg')
      ? 'image/svg+xml'
      : current.name.endsWith('.jpg') || current.name.endsWith('.jpeg')
        ? 'image/jpeg'
        : current.name.endsWith('.webp')
          ? 'image/webp'
          : 'image/png';
    const blob = new Blob([current.data], { type: mime });
    const url = URL.createObjectURL(blob);
    previewUrlRef.current = url;
    return url;
  }, [current]);

  const htmlUrl = useMemo(() => {
    if (htmlUrlRef.current) {
      URL.revokeObjectURL(htmlUrlRef.current);
      htmlUrlRef.current = null;
    }
    if (!current || (!current.name.endsWith('.html') && !current.name.endsWith('.htm'))) return null;
    const blob = new Blob([current.data], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    htmlUrlRef.current = url;
    return url;
  }, [current]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      if (htmlUrlRef.current) {
        URL.revokeObjectURL(htmlUrlRef.current);
        htmlUrlRef.current = null;
      }
    };
  }, []);

  // D4: 全屏模态 Esc 关闭；切换文件时退出全屏
  useEffect(() => {
    if (!htmlFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHtmlFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [htmlFullscreen]);

  useEffect(() => {
    setHtmlFullscreen(false);
  }, [current?.name]);

  const applyBuffer = async (buffer: ArrayBuffer, filename: string) => {
    setStatus('正在解压 tar…');
    setRawTar(buffer);
    setTarName(filename);
    const parsed = await parseTarAsync(buffer);
    
    // 增量文件比对
    const oldFileNames = new Set(entries.filter((e) => e.type === 'file').map((e) => e.name));
    setEntries(parsed);
    const fileOnly = parsed.filter((e) => e.type === 'file');
    const arts = fileOnly.filter((e) => isUserArtifactPath(e.name));

    // 检测本次增量产出的新文件
    const newlyCreatedFiles = fileOnly.filter((e) => !oldFileNames.has(e.name) && isUserArtifactPath(e.name));

    if (newlyCreatedFiles.length > 0) {
      // 自动高亮选中最新新增的产物文件
      const newest = newlyCreatedFiles[newlyCreatedFiles.length - 1];
      setSelected(newest.name);
      showToast(`✨ 自动高亮新产物: ${newest.name.split('/').pop()}`, 'ok');
    } else if (!selected) {
      const prefer = pickDefaultArtifact(fileOnly);
      setSelected(prefer?.name ?? null);
    }

    setShowSystem(arts.length === 0 && fileOnly.length > 0);
    return { parsed, arts: arts.length, total: fileOnly.length };
  };

  const sync = async (force = false): Promise<ArrayBuffer | null> => {
    if (!envId) {
      showToast('尚无 environment_id，请先跑一轮 Agent', 'err');
      return null;
    }
    if (inFlight.current) return null;
    if (!force && lastSyncedEnv.current === envId && entries.length > 0) {
      return rawTar;
    }

    inFlight.current = true;
    setBusy(true);
    setErr(null);
    setStatus(
      '正在后台静默同步产物（网关 1KB 极速过滤中）…',
    );
    try {
      const { buffer, filename, keyId: usedKey, kept, skipped, mode } =
        await downloadEnvironmentSnapshot(envId, {
          keyId,
          mode: 'artifacts',
        });
      setStatus(
        `已收到 ${(buffer.byteLength / 1024).toFixed(0)} KB 产物包，解析中…`,
      );
      const { arts, total } = await applyBuffer(buffer, filename);
      lastSyncedEnv.current = envId;
      failedEnv.current = null;
      const skipHint =
        skipped && skipped !== 'streaming' ? ` · 网关已丢弃 ${skipped} 个系统路径` : '';
      const keepHint =
        kept && kept !== 'streaming' ? `网关保留 ${kept} · ` : '';
      setStatus(
        `${keepHint}画布 ${arts} 个产物（包内 ${total} 文件）${skipHint} · mode=${mode}`,
      );
      logger.info('sandbox', 'canvas artifacts pulled', {
        envId,
        artifacts: arts,
        total,
        keyId: usedKey,
        bytes: buffer.byteLength,
        kept,
        skipped,
        mode,
      });
      return buffer;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(msg);
      setStatus('');
      failedEnv.current = envId;
      logger.error('sandbox', 'sync failed', { error: msg, envId });
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  // D8: 自动同步竞态修复 —— envId 变化瞬间若正忙，旧逻辑直接 return 后该 env 永不再同步；
  // 改为正忙时 1.2s 后自动重试，保证最终一定会同步
  const autoSyncRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastNonceRef = useRef(0);

  const tryAutoSync = (bypassFailedGuard = false) => {
    if (!autoSync || !envId) return;
    if (inFlight.current || busy) {
      if (autoSyncRetryTimer.current) clearTimeout(autoSyncRetryTimer.current);
      autoSyncRetryTimer.current = setTimeout(() => tryAutoSync(bypassFailedGuard), 1200);
      return;
    }
    if (!bypassFailedGuard && failedEnv.current === envId) return;
    void sync(true);
  };

  // 后台静默预拉取与增量同步：无论侧边栏是否展开，envId 更新后静默后台预加载
  useEffect(() => {
    if (!autoSync || !envId) return;
    if (lastSyncedEnv.current === envId && entries.length > 0) return;
    if (failedEnv.current === envId) return;
    tryAutoSync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, autoSync]);

  // D8: 每轮 Agent 回复完成后（父组件递增 syncNonce），强制增量同步画布产物
  useEffect(() => {
    if (!syncNonce || syncNonce === lastNonceRef.current) return;
    lastNonceRef.current = syncNonce;
    if (!envId) return;
    tryAutoSync(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncNonce]);

  useEffect(() => {
    return () => {
      if (autoSyncRetryTimer.current) clearTimeout(autoSyncRetryTimer.current);
    };
  }, []);

  useEffect(() => {
    if (envId) {
      if (failedEnv.current !== envId) {
        failedEnv.current = null;
      }
      setErr(null);
    }
  }, [envId]);

  const downloadTar = async () => {
    let buf = rawTar;
    let name = tarName;
    if (!buf) {
      buf = await sync(true);
      if (!buf) return;
      name = tarName;
    }
    downloadBytes(new Uint8Array(buf), name, 'application/x-tar');
  };

  const downloadAllArtifacts = () => {
    if (artifactFiles.length === 0) {
      showToast('没有可下载的工作产物', 'err');
      return;
    }
    for (const f of artifactFiles) {
      const base = normalizeTarPath(f.name).split('/').pop() || 'file';
      const mime = isImagePath(f.name)
        ? 'image/png'
        : f.name.endsWith('.html')
          ? 'text/html'
          : 'application/octet-stream';
      downloadBytes(f.data, base, mime);
    }
    showToast(`已触发下载 ${artifactFiles.length} 个产物`, 'ok');
  };

  if (!open) return null;

  return (
    <aside className="sandbox-canvas" aria-label="沙箱文件画布">
      <div className="sandbox-canvas-header">
        <div>
          <strong>
            <i className="bi bi-layout-sidebar-inset-reverse" /> 沙箱画布
          </strong>
          <div className="small muted">
            只拿产物：png/html/workspace 等。不是同步整台虚拟机。
          </div>
        </div>
        <button type="button" className="btn-icon" onClick={onClose} title="关闭">
          <i className="bi bi-x-lg" />
        </button>
      </div>

      <div className="sandbox-canvas-toolbar">
        <button
          type="button"
          className="btn-primary"
          disabled={busy || !envId}
          onClick={() => {
            failedEnv.current = null;
            void sync(true);
          }}
        >
          <i className={`bi bi-cloud-download${busy ? ' spin' : ''}`} />{' '}
          {busy ? '拉取中…' : '拉取产物'}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={busy || artifactFiles.length === 0}
          onClick={downloadAllArtifacts}
          title="下载画布里的工作产物"
        >
          <i className="bi bi-download" /> 下载产物
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={busy || (!rawTar && !envId)}
          onClick={() => void downloadTar()}
          title="当前已是过滤后的产物 tar（不是整机镜像）"
        >
          <i className="bi bi-file-earmark-zip" /> 产物 .tar
        </button>
      </div>

      {envId ? (
        <div className="small muted sandbox-env-line">
          env: <code>{envId.slice(0, 20)}…</code>
          {keyId ? (
            <>
              {' '}
              · key: <code>{keyId}</code>
            </>
          ) : null}
          {status ? (
            <>
              <br />
              {status}
            </>
          ) : null}
        </div>
      ) : (
        <div className="muted small" style={{ padding: '0 12px 8px' }}>
          还没有 environment_id。请用 Antigravity 跑一轮任务后再同步。
        </div>
      )}

      {err && (
        <div className="error-text sandbox-err" style={{ padding: '0 12px 8px' }}>
          <div style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{err}</div>
          <button
            type="button"
            className="btn-secondary"
            style={{ marginTop: 8, padding: '2px 10px', fontSize: 12 }}
            disabled={busy || !envId}
            onClick={() => {
              failedEnv.current = null;
              void sync(true);
            }}
          >
            重试同步
          </button>
        </div>
      )}

      <div className="sandbox-canvas-body">
        <div className="sandbox-file-list">
          <div className="sandbox-list-controls">
            <input
              className="form-input"
              placeholder={
                showSystem ? '筛选全部文件…' : '筛选产物（如 surface / png）…'
              }
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <label className="sandbox-sys-toggle small" title="官方快照含完整 Python/系统目录，一般无需打开">
              <input
                type="checkbox"
                checked={showSystem}
                onChange={(e) => setShowSystem(e.target.checked)}
              />
              系统文件
              {systemCount > 0 ? ` (${systemCount})` : ''}
            </label>
          </div>
          <div className="sandbox-file-scroll">
            {busy && files.length === 0 && (
              <div className="muted small" style={{ padding: 8 }}>
                {status || '正在拉取产物…'}
                <div className="small" style={{ marginTop: 6, opacity: 0.7 }}>
                  官方只能下整包，网关会滤掉系统目录后再给你。
                </div>
              </div>
            )}
            {!busy && files.length === 0 && (
              <div className="muted small" style={{ padding: 8 }}>
                {entries.length === 0
                  ? err
                    ? '同步失败，请重试'
                    : '点「同步产物」拉取'
                  : showSystem
                    ? '无匹配文件'
                    : `已隐藏 ${systemCount} 个系统路径。若产物在非常规目录，可勾选「系统文件」。`}
              </div>
            )}
            {files.map((f) => (
              <button
                key={f.name}
                type="button"
                className={`sandbox-file-item${selected === f.name ? ' active' : ''}${
                  isUserArtifactPath(f.name) ? ' artifact' : ' system-file'
                }`}
                onClick={() => setSelected(f.name)}
              >
                <i
                  className={`bi ${
                    isImagePath(f.name)
                      ? 'bi-file-image'
                      : /\.html?$/i.test(f.name)
                        ? 'bi-filetype-html'
                        : isTextPath(f.name)
                          ? 'bi-file-earmark-text'
                          : 'bi-file-earmark'
                  }`}
                />
                <span className="sandbox-file-name" title={f.name}>
                  {displayTarName(f.name)}
                </span>
                <em>
                  {f.size > 1024 * 1024
                    ? `${(f.size / 1024 / 1024).toFixed(1)}M`
                    : f.size > 1024
                      ? `${Math.round(f.size / 1024)}K`
                      : f.size}
                </em>
              </button>
            ))}
          </div>
        </div>

        <div className="sandbox-preview">
          {!current ? (
            <div className="muted" style={{ padding: 16 }}>
              选择左侧产物预览。默认不显示 /usr、dist-packages 等系统镜像文件。
            </div>
          ) : (
            <>
              <div className="sandbox-preview-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <code title={current.name}>{displayTarName(current.name)}</code>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  {(current.name.endsWith('.md') || current.name.endsWith('.markdown') || extractBase64ImageUrl(decodeText(current.data))) && (
                    <div className="btn-group" style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className={`btn-secondary${viewMode === 'render' ? ' active' : ''}`}
                        style={{ padding: '2px 8px', fontSize: 11 }}
                        onClick={() => setViewMode('render')}
                      >
                        🖼️ 渲染视图
                      </button>
                      <button
                        type="button"
                        className={`btn-secondary${viewMode === 'code' ? ' active' : ''}`}
                        style={{ padding: '2px 8px', fontSize: 11 }}
                        onClick={() => setViewMode('code')}
                      >
                        📝 源码视图
                      </button>
                    </div>
                  )}
                  {current.name.endsWith('.viz.json') && (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ padding: '2px 8px', fontSize: 12, marginRight: '4px' }}
                      onClick={() => {
                        try {
                          const jsonText = decodeText(current.data);
                          const spec = parseVizSpec(jsonText);
                          publishViz({ spec, source: current.name });
                        } catch (e: any) {
                          showToast(e.message || '解析失败', 'err');
                        }
                      }}
                    >
                      📊 在 Viz Studio 打开
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '2px 8px', fontSize: 12 }}

                    onClick={() => {
                      const mime = isImagePath(current.name)
                        ? 'image/png'
                        : current.name.endsWith('.html')
                          ? 'text/html'
                          : 'application/octet-stream';
                      const base =
                        normalizeTarPath(current.name).split('/').pop() || 'file';
                      downloadBytes(current.data, base, mime);
                    }}
                  >
                    下载此文件
                  </button>
                </div>
              </div>
              <div className="sandbox-preview-content">
                {(() => {
                  const decodedText = decodeText(current.data);
                  const b64Url = extractBase64ImageUrl(decodedText);

                  // 1. 如果是原生图片文件，或者文本中包含 Base64 图片且在 渲染模式
                  if (isImagePath(current.name) && previewUrl) {
                    return <img src={previewUrl} alt={current.name} className="sandbox-img" style={{ maxWidth: '100%', maxHeight: 500, borderRadius: 6, objectFit: 'contain' }} />;
                  }

                  if (b64Url && viewMode === 'render') {
                    return (
                      <div className="sandbox-b64-wrap" style={{ textAlign: 'center', padding: 12 }}>
                        <img src={b64Url} alt="Base64 渲染" className="sandbox-img" style={{ maxHeight: 400, borderRadius: 8, boxShadow: '0 2px 12px rgba(0,0,0,0.1)' }} />
                      </div>
                    );
                  }

                  // 2. 交互式 HTML 页面 (Plotly 3D 等)
                  if (current.name.endsWith('.html') || current.name.endsWith('.htm')) {
                    const targetSrc = htmlUrl || undefined;
                    return (
                      <div className="sandbox-html-wrap" style={{ width: '100%', height: '100%', minHeight: 520, display: 'flex', flexDirection: 'column' }}>
                        <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                          <span className="small muted">💡 交互式 HTML（支持鼠标 360 度旋转、缩放与视角拖拽）：</span>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            style={{ fontSize: 12, padding: '2px 8px' }}
                            onClick={() => setHtmlFullscreen(true)}
                            title="应用内全屏预览（sandbox 隔离，产物脚本无法读取本机 Token）"
                          >
                            ⛶ 全屏打开
                          </button>
                        </div>
                        <iframe
                          title={current.name}
                          className="sandbox-html-frame"
                          // D4: sandbox 隔离 —— 产物脚本可运行，但 opaque origin 碰不到 localStorage/DOM
                          sandbox="allow-scripts"
                          style={{ width: '100%', height: 520, border: '1px solid var(--border-color, #eee)', borderRadius: 8, background: '#ffffff', flexGrow: 1 }}
                          src={targetSrc}
                          srcDoc={!targetSrc ? decodedText : undefined}
                        />
                      </div>
                    );
                  }

                  // 3. Markdown 文档渲染
                  if ((current.name.endsWith('.md') || current.name.endsWith('.markdown')) && viewMode === 'render') {
                    return (
                      <div className="md-body sandbox-md">
                        <MarkdownBody content={decodedText} />
                      </div>
                    );
                  }

                  // 4. 通用文本 / 源码视图 / 代码
                  if (isTextPath(current.name) || current.size < 300_000) {
                    return (
                      <pre className="sandbox-code">
                        {decodedText}
                      </pre>
                    );
                  }

                  // 5. 大文件或二进制
                  return (
                    <div className="muted" style={{ padding: 16 }}>
                      二进制或过大文件（{(current.size / 1024 / 1024).toFixed(1)} MB），请点击「下载此文件」。
                    </div>
                  );
                })()}
              </div>
            </>
          )}
        </div>
      </div>

      {htmlFullscreen &&
        current &&
        (current.name.endsWith('.html') || current.name.endsWith('.htm')) && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`全屏预览 ${displayTarName(current.name)}`}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9999,
              background: 'rgba(0, 0, 0, 0.75)',
              display: 'flex',
              flexDirection: 'column',
            }}
            onClick={() => setHtmlFullscreen(false)}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '8px 14px',
                flexShrink: 0,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <span style={{ color: '#fff', fontSize: 13 }}>
                <i className="bi bi-filetype-html" /> {displayTarName(current.name)}
                <span style={{ opacity: 0.6, marginLeft: 8, fontSize: 11 }}>
                  sandbox 隔离预览 · 产物脚本无法访问本机 Token
                </span>
              </span>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '4px 12px', fontSize: 12 }}
                onClick={() => setHtmlFullscreen(false)}
                title="关闭（Esc）"
              >
                <i className="bi bi-x-lg" /> 关闭 Esc
              </button>
            </div>
            <div
              style={{ flex: 1, padding: '0 14px 14px', minHeight: 0 }}
              onClick={(e) => e.stopPropagation()}
            >
              <iframe
                title={`${current.name} (fullscreen)`}
                // D4: 与画布内预览一致 —— allow-scripts，绝不加 allow-same-origin
                sandbox="allow-scripts"
                style={{
                  width: '100%',
                  height: '100%',
                  border: 'none',
                  borderRadius: 8,
                  background: '#ffffff',
                  display: !htmlUrl ? 'none' : 'block',
                }}
                src={htmlUrl || undefined}
                srcDoc={!htmlUrl ? decodeText(current.data) : undefined}
              />
            </div>
          </div>
        )}
    </aside>
  );
}
