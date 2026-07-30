import { useMemo, useState } from 'react';
import { getSession } from '../stores/session';
import {
  WORKSPACE_DIRS,
  type WorkspaceDir,
  type WorkspaceFile,
  countsByDir,
  deleteFile,
  dirMeta,
  importTextToWorkspace,
  listFiles,
  upsertFile,
} from '../lib/workspace';
import { logger } from '../lib/logger';
import { showToast } from '../lib/toast';

export function WorkspaceView() {
  const projectId = getSession().projectId;
  const [dir, setDir] = useState<WorkspaceDir>('papers');
  const [tick, setTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftBody, setDraftBody] = useState('');

  const files = useMemo(() => {
    void tick;
    return listFiles(projectId, dir);
  }, [projectId, dir, tick]);

  const counts = useMemo(() => {
    void tick;
    return countsByDir(projectId);
  }, [projectId, tick]);

  const selected: WorkspaceFile | null = useMemo(() => {
    if (!selectedId) return null;
    return files.find((f) => f.id === selectedId) ?? null;
  }, [files, selectedId]);

  const refresh = () => setTick((n) => n + 1);

  const openFile = (f: WorkspaceFile) => {
    setSelectedId(f.id);
    setDraftName(f.name);
    setDraftBody(f.content);
  };

  const newFile = () => {
    const name =
      dir === 'code'
        ? `script-${Date.now()}.py`
        : dir === 'data'
          ? `notes-${Date.now()}.md`
          : dir === 'figures'
            ? `figure-caption-${Date.now()}.md`
            : dir === 'manuscript'
              ? `section-${Date.now()}.md`
              : `note-${Date.now()}.md`;
    const f = importTextToWorkspace(
      projectId,
      dir,
      name,
      `# ${name}\n\n`,
      { source: 'workspace:new' },
    );
    openFile(f);
    refresh();
    showToast('已新建文件', 'ok');
    logger.info('workspace', 'new file', { dir, name });
  };

  const save = () => {
    if (!selectedId) {
      const f = upsertFile(projectId, {
        dir,
        name: draftName || 'untitled.md',
        content: draftBody,
      });
      setSelectedId(f.id);
    } else {
      upsertFile(projectId, {
        id: selectedId,
        dir,
        name: draftName || 'untitled.md',
        content: draftBody,
      });
    }
    refresh();
    showToast('已保存到本地工作区', 'ok');
  };

  const remove = () => {
    if (!selectedId) return;
    deleteFile(projectId, selectedId);
    setSelectedId(null);
    setDraftName('');
    setDraftBody('');
    refresh();
    showToast('已删除', 'ok');
  };

  return (
    <div className="content-scroll">
      <div className="content-inner workspace-layout">
        <div className="card workspace-sidebar">
          <h3>科研工作区</h3>
          <p className="muted small">
            五目录联动（本机 localStorage）。任务产物可「导入工作区」。
          </p>
          <div className="workspace-dirs">
            {WORKSPACE_DIRS.map((d) => {
              const meta = dirMeta(d);
              return (
                <button
                  key={d}
                  type="button"
                  className={`workspace-dir${dir === d ? ' active' : ''}`}
                  onClick={() => {
                    setDir(d);
                    setSelectedId(null);
                    setDraftName('');
                    setDraftBody('');
                  }}
                >
                  <i className={`bi ${meta.icon}`} />
                  <span>{meta.label}</span>
                  <em>{counts[d]}</em>
                </button>
              );
            })}
          </div>
          <p className="muted small" style={{ marginTop: 12 }}>
            {dirMeta(dir).hint}
          </p>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button type="button" className="btn-primary" onClick={newFile}>
              <i className="bi bi-plus-lg" /> 新建
            </button>
          </div>
          <div className="workspace-file-list">
            {files.length === 0 && (
              <div className="muted small" style={{ padding: 8 }}>
                此目录暂无文件
              </div>
            )}
            {files.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`workspace-file${
                  selectedId === f.id ? ' active' : ''
                }`}
                onClick={() => openFile(f)}
              >
                <i className="bi bi-file-earmark-text" />
                <span>{f.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="card workspace-editor">
          <h3>编辑器</h3>
          {!selectedId && !draftBody ? (
            <p className="muted">选择左侧文件，或新建。</p>
          ) : (
            <>
              <div className="form-group">
                <label className="form-label">文件名</label>
                <input
                  className="form-input"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label className="form-label">内容</label>
                <textarea
                  className="form-textarea workspace-textarea"
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  rows={18}
                />
              </div>
              <div className="btn-row">
                <button type="button" className="btn-primary" onClick={save}>
                  保存
                </button>
                {selectedId && (
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={remove}
                  >
                    删除
                  </button>
                )}
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    void navigator.clipboard.writeText(draftBody).then(() =>
                      showToast('已复制全文', 'ok'),
                    );
                  }}
                >
                  复制
                </button>
              </div>
              {selected?.artifactId && (
                <p className="muted small" style={{ marginTop: 8 }}>
                  关联 artifact: <code>{selected.artifactId}</code>
                </p>
              )}
              {selected?.source && (
                <p className="muted small">来源: {selected.source}</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
