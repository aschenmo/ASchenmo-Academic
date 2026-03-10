/**
 * KBView — Knowledge Base (Drawer-based Zotero-style layout).
 *
 * Layout: Collapsible FolderTree drawer | Collapsible DocList drawer | DocEditor (flex)
 */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { kbApi, type KBDocumentDTO } from '../../services/tauri-client';
import { useAppStore } from '../../stores/useAppStore';
import { motion, AnimatePresence } from 'framer-motion';
import DocEditor from './editor/DocEditor';
import FolderTree from './FolderTree';
import UploadQueue, { type UploadTask } from './UploadQueue';
import './kb.css';

const TEXT_EXTS = new Set([
    'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'html', 'htm',
    'rtf', 'log', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'tex', 'bib',
]);
const STRUCTURED_DOC_EXTS = new Set([
    'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'ods', 'odp', 'epub',
]);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'tiff', 'tif', 'heic', 'heif', 'avif']);

const BACKEND = (
    import.meta.env.VITE_ORCHESTRATOR_BACKEND_URL as string | undefined
)?.trim() || 'http://127.0.0.1:8765';

/* ═══════ Sort helpers ═══════ */
type SortKey = 'name' | 'date' | 'size' | 'status';
const SORT_FNS: Record<SortKey, (a: KBDocumentDTO, b: KBDocumentDTO) => number> = {
    name: (a, b) => a.title.localeCompare(b.title),
    date: (a, b) => b.created_at.localeCompare(a.created_at),
    size: (a, b) => b.file_size - a.file_size,
    status: (a, b) => a.embedding_status.localeCompare(b.embedding_status),
};

function fileIcon(ft: string): string {
    const t = ft.toLowerCase();
    if (t === 'pdf') return 'bi-file-earmark-pdf';
    if (['doc', 'docx', 'odt'].includes(t)) return 'bi-file-earmark-word';
    if (['xls', 'xlsx', 'ods', 'csv'].includes(t)) return 'bi-file-earmark-spreadsheet';
    if (['ppt', 'pptx', 'odp'].includes(t)) return 'bi-file-earmark-slides';
    if (['md', 'markdown', 'txt'].includes(t)) return 'bi-file-earmark-text';
    if (IMAGE_EXTS.has(t)) return 'bi-file-earmark-image';
    return 'bi-file-earmark';
}

function fmtSize(bytes: number) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1048576).toFixed(1)} MB`;
}

function StatusBadge({ status }: { status: string }) {
    const cfg = {
        done: { label: '已就绪', color: '#10b981', bg: 'rgba(16,185,129,0.12)' },
        parsing: { label: '解析中', color: '#3b82f6', bg: 'rgba(59,130,246,0.12)' },
        failed: { label: '失败', color: '#ef4444', bg: 'rgba(239,68,68,0.12)' },
        pending: { label: '待处理', color: '#f59e0b', bg: 'rgba(245,158,11,0.12)' },
    }[status] || { label: status, color: '#888', bg: 'rgba(136,136,136,0.12)' };
    return (
        <span className="kb-status-badge" style={{ color: cfg.color, background: cfg.bg }}>
            <span className={`kb-status-dot ${status === 'parsing' ? 'pulse' : ''}`} style={{ background: cfg.color }} />
            {cfg.label}
        </span>
    );
}

/* ═══════════════════════════════════════ */
export default function KBView() {
    const [documents, setDocuments] = useState<KBDocumentDTO[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedDoc, setSelectedDoc] = useState<KBDocumentDTO | null>(null);
    const [selectedFolder, setSelectedFolder] = useState('全部文档');
    const [sortKey, setSortKey] = useState<SortKey>('date');
    const [loading, setLoading] = useState(false);
    const [uploadTasks, setUploadTasks] = useState<UploadTask[]>([]);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const addNotification = useAppStore((s) => s.addNotification);

    /* ── Drawer state ── */
    const [folderCollapsed, setFolderCollapsed] = useState(true);
    const [docListCollapsed, setDocListCollapsed] = useState(false);

    /* ── Load ── */
    const loadDocs = useCallback(async (): Promise<KBDocumentDTO[]> => {
        setLoading(true);
        try {
            const docs = await kbApi.listDocuments();
            setDocuments(docs);
            return docs;
        } catch (err) {
            addNotification({ type: 'error', title: '加载知识库失败', message: String(err) });
            return [];
        } finally {
            setLoading(false);
        }
    }, [addNotification]);

    useEffect(() => { void loadDocs(); }, [loadDocs]);

    // Keep selected document in sync after async parsing/status updates.
    useEffect(() => {
        if (!selectedDoc) return;
        const latest = documents.find(d => d.id === selectedDoc.id);
        if (!latest) {
            setSelectedDoc(null);
            return;
        }
        if (
            latest.parsed_md !== selectedDoc.parsed_md ||
            latest.embedding_status !== selectedDoc.embedding_status ||
            latest.title !== selectedDoc.title ||
            latest.file_path !== selectedDoc.file_path ||
            latest.file_type !== selectedDoc.file_type
        ) {
            setSelectedDoc(latest);
        }
    }, [documents, selectedDoc]);

    /* ── Derived data ── */
    const categories = useMemo(() => {
        const cats = new Set(documents.map(d => d.category || '默认'));
        return Array.from(cats);
    }, [documents]);

    const docCounts = useMemo(() => {
        const counts: Record<string, number> = { '全部文档': documents.length };
        for (const d of documents) {
            const cat = d.category || '默认';
            counts[cat] = (counts[cat] || 0) + 1;
        }
        return counts;
    }, [documents]);

    const filtered = useMemo(() => {
        let docs = documents;
        if (selectedFolder !== '全部文档') {
            docs = docs.filter(d => (d.category || '默认') === selectedFolder);
        }
        if (searchQuery) {
            const q = searchQuery.toLowerCase();
            docs = docs.filter(d =>
                d.title.toLowerCase().includes(q) ||
                d.file_type.toLowerCase().includes(q) ||
                (d.tags || '').toLowerCase().includes(q)
            );
        }
        return [...docs].sort(SORT_FNS[sortKey]);
    }, [documents, selectedFolder, searchQuery, sortKey]);

    /* ── Helpers ── */
    const fileToBase64 = useCallback(async (file: File): Promise<string> => {
        const arrayBuf = await file.arrayBuffer();
        const uint8 = new Uint8Array(arrayBuf);
        let binary = '';
        for (let i = 0; i < uint8.length; i++) binary += String.fromCharCode(uint8[i]);
        return btoa(binary);
    }, []);

    const isBackendUp = useCallback(async (): Promise<boolean> => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1500);
        try {
            const res = await fetch(`${BACKEND}/health`, { signal: ctrl.signal });
            return res.ok;
        } catch { return false; }
        finally { clearTimeout(timer); }
    }, []);

    /* ── Real-time Progress Listener ── */
    useEffect(() => {
        const unlisten = (async () => {
            const { listen } = await import('@tauri-apps/api/event');
            return await listen<{ doc_id: string; status: string; progress: number; error?: string }>('kb-parsing-progress', (event) => {
                const { doc_id, status, progress, error } = event.payload;
                
                // Update upload tasks UI
                setUploadTasks(prev => prev.map(t => 
                    t.task_id === doc_id ? { ...t, status: (status === 'done' ? 'done' : status === 'failed' ? 'failed' : 'extracting') as any, progress, error } : t
                ));

                // Refresh document list on completion or failure
                if (status === 'done' || status === 'failed') {
                    void loadDocs();
                }
            });
        })();
        return () => { void unlisten.then(u => u()); };
    }, [loadDocs]);

    /* ── Upload: non-blocking async flow ── */
    const handleUpload = async () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.accept = '.pdf,.doc,.docx,.txt,.md,.csv,.xlsx,.pptx,.json,.xml,.html,.epub,.png,.jpg,.jpeg,.webp,.gif,.svg';
        input.onchange = async () => {
            const files = Array.from(input.files || []);
            if (files.length === 0) return;

            for (const file of files) {
                try {
                    const base64Content = await fileToBase64(file);
                    const ext = file.name.split('.').pop()?.toLowerCase() || 'unknown';
                    
                    // Trigger backend ingestion (now async)
                    const doc = await kbApi.ingestFile(file.name, ext, file.size, base64Content);
                    
                    if (selectedFolder !== '全部文档') {
                        await kbApi.updateCategory(doc.id, selectedFolder);
                    }

                    // Add to visible queue instantly
                    setUploadTasks(prev => [...prev, {
                        task_id: doc.id,
                        filename: file.name,
                        status: 'queued',
                        progress: 0,
                    }]);

                    addNotification({ type: 'info', title: '开始解析', message: `${file.name} 已加入后台队列` });
                } catch (err) {
                    addNotification({ type: 'error', title: '上传失败', message: `${file.name}: ${err}` });
                }
            }
            await loadDocs();
        };
        input.click();
    };

    /* ── Task completion handler (for UploadQueue polling) ── */
    const handleTaskComplete = useCallback(async (task: UploadTask) => {
        if (!task.markdown) return;
        const docId = task.task_id;
        try {
            await kbApi.updateParsedMd(docId, task.markdown);
            await kbApi.updateEmbeddingStatus(docId, 'done');
            addNotification({ type: 'success', title: '解析完成', message: `${task.filename}` });
            await loadDocs();
        } catch (err) {
            addNotification({ type: 'error', title: '后处理失败', message: String(err) });
        }
    }, [addNotification, loadDocs]);

    /* ── Delete ── */
    const handleDelete = async (id: string) => {
        try {
            await kbApi.deleteDocument(id);
            setDocuments(docs => docs.filter(d => d.id !== id));
            if (selectedDoc?.id === id) setSelectedDoc(null);
            selectedIds.delete(id);
            setSelectedIds(new Set(selectedIds));
        } catch (err) {
            addNotification({ type: 'error', title: '删除失败', message: String(err) });
        }
    };

    const handleBatchDelete = async () => {
        for (const id of selectedIds) await handleDelete(id);
        setSelectedIds(new Set());
    };

    /* ── Batch move to folder ── */
    const handleBatchMove = async (targetFolder: string) => {
        for (const id of selectedIds) {
            try {
                await kbApi.updateCategory(id, targetFolder);
            } catch { /* ignore */ }
        }
        setSelectedIds(new Set());
        await loadDocs();
        addNotification({ type: 'success', title: '批量移动完成', message: `${selectedIds.size} 个文档移至 "${targetFolder}"` });
    };

    /* ── Select ── */
    const handleDocClick = (doc: KBDocumentDTO, e: React.MouseEvent) => {
        if (e.ctrlKey || e.metaKey) {
            setSelectedIds(prev => {
                const next = new Set(prev);
                next.has(doc.id) ? next.delete(doc.id) : next.add(doc.id);
                return next;
            });
        } else if (e.shiftKey && selectedDoc) {
            const allIds = filtered.map(d => d.id);
            const startIdx = allIds.indexOf(selectedDoc.id);
            const endIdx = allIds.indexOf(doc.id);
            const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
            setSelectedIds(new Set(allIds.slice(from, to + 1)));
        } else {
            setSelectedDoc(doc);
            setSelectedIds(new Set([doc.id]));
        }
    };

    /* ── Folder ── */
    const handleCreateFolder = (_name: string) => {
        addNotification({ type: 'success', title: '分类已创建', message: `"${_name}"` });
    };
    const handleDeleteFolder = (name: string) => {
        addNotification({ type: 'info', title: '分类已删除', message: `"${name}"（文档不受影响）` });
    };
    const handleRenameFolder = async (oldName: string, newName: string) => {
        // Update all documents in that folder
        const docsInFolder = documents.filter(d => (d.category || '默认') === oldName);
        for (const doc of docsInFolder) {
            try { await kbApi.updateCategory(doc.id, newName); } catch { /* ignore */ }
        }
        await loadDocs();
        addNotification({ type: 'success', title: '分类已重命名', message: `"${oldName}" → "${newName}"` });
    };

    /* ═══════ RENDER ═══════ */
    return (
        <div className="kb-root">
            {/* ── Drawer 1: Folder Tree ── */}
            <FolderTree
                categories={categories}
                selected={selectedFolder}
                onSelect={setSelectedFolder}
                onCreateFolder={handleCreateFolder}
                onDeleteFolder={handleDeleteFolder}
                onRenameFolder={handleRenameFolder}
                docCounts={docCounts}
                collapsed={folderCollapsed}
                onToggleCollapse={() => setFolderCollapsed(v => !v)}
            />

            {/* ── Drawer 2: Document List ── */}
            {docListCollapsed ? (
                <div className="kb-doclist-rail">
                    <button className="kb-rail-toggle" onClick={() => setDocListCollapsed(false)} title="展开文档列表">
                        <i className="bi bi-layout-sidebar-inset" />
                    </button>
                    <div className="kb-rail-count">{filtered.length}</div>
                    <button className="kb-rail-upload" onClick={handleUpload} title="上传">
                        <i className="bi bi-plus-lg" />
                    </button>
                </div>
            ) : (
                <div className="kb-doclist-col">
                    <div className="kb-doclist-header">
                        <div className="kb-doclist-search-row">
                            <div className="kb-search-box">
                                <i className="bi bi-search" />
                                <input type="text" placeholder="搜索文档..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
                            </div>
                            <button className="kb-upload-btn" onClick={handleUpload}>
                                <i className="bi bi-plus-lg" />
                                <span>上传</span>
                            </button>
                            <button className="kb-collapse-btn" onClick={() => setDocListCollapsed(true)} title="收起文档列表">
                                <i className="bi bi-chevron-bar-left" />
                            </button>
                        </div>

                        <div className="kb-doclist-toolbar">
                            <div className="kb-sort-group">
                                {(['date', 'name', 'size', 'status'] as SortKey[]).map(k => (
                                    <button key={k} className={`kb-sort-btn ${sortKey === k ? 'active' : ''}`} onClick={() => setSortKey(k)}>
                                        {{ date: '时间', name: '名称', size: '大小', status: '状态' }[k]}
                                    </button>
                                ))}
                            </div>
                            {selectedIds.size > 1 && (
                                <div className="kb-batch-actions">
                                    <button className="kb-batch-delete" onClick={handleBatchDelete}>
                                        <i className="bi bi-trash3" /> 删除 {selectedIds.size}
                                    </button>
                                    <select
                                        className="kb-batch-move-select"
                                        value=""
                                        onChange={(e) => { if (e.target.value) void handleBatchMove(e.target.value); }}
                                    >
                                        <option value="">移动到...</option>
                                        {categories.map(c => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                </div>
                            )}
                        </div>

                        <div className="kb-doclist-count">
                            {loading && <i className="bi bi-arrow-repeat animate-spin" />}
                            <span>{filtered.length} 个文档</span>
                        </div>
                    </div>

                    <div className="kb-doclist-scroll">
                        <AnimatePresence>
                            {filtered.map((doc, idx) => (
                                <motion.div
                                    key={doc.id}
                                    initial={{ opacity: 0, x: -12 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: 12 }}
                                    transition={{ delay: idx * 0.02 }}
                                    className={`kb-doc-item ${selectedIds.has(doc.id) ? 'selected' : ''} ${selectedDoc?.id === doc.id ? 'active' : ''}`}
                                    onClick={(e) => handleDocClick(doc, e)}
                                >
                                    <div className="kb-doc-icon">
                                        <i className={`bi ${fileIcon(doc.file_type)}`} />
                                    </div>
                                    <div className="kb-doc-info">
                                        <div className="kb-doc-title">{doc.title}</div>
                                        <div className="kb-doc-meta">
                                            <span>{doc.file_type.toUpperCase()}</span>
                                            <span>·</span>
                                            <span>{fmtSize(doc.file_size)}</span>
                                            {doc.tags && (<><span>·</span><span className="kb-doc-tags-inline">{doc.tags}</span></>)}
                                        </div>
                                    </div>
                                    <div className="kb-doc-actions">
                                        <StatusBadge status={doc.embedding_status} />
                                        <button className="kb-doc-delete-btn" onClick={(e) => { e.stopPropagation(); handleDelete(doc.id); }} title="删除">
                                            <i className="bi bi-trash3" />
                                        </button>
                                    </div>
                                </motion.div>
                            ))}
                        </AnimatePresence>

                        {filtered.length === 0 && !loading && (
                            <div className="kb-empty">
                                <i className="bi bi-inbox" />
                                <p>暂无文档</p>
                                <p className="kb-empty-hint">点击上方"上传"按钮添加学术文献</p>
                            </div>
                        )}
                    </div>

                    <UploadQueue tasks={uploadTasks} onTasksUpdate={setUploadTasks} onTaskComplete={handleTaskComplete} />
                </div>
            )}

            {/* ── Main: Doc Editor / Preview ── */}
            <div className="kb-editor-col">
                <AnimatePresence mode="wait">
                    {selectedDoc ? (
                        <motion.div key={selectedDoc.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} style={{ height: '100%' }}>
                            <DocEditor
                                document={selectedDoc}
                                onContentChange={(newContent) => {
                                    setDocuments(docs => docs.map(d => d.id === selectedDoc.id ? { ...d, parsed_md: newContent } : d));
                                }}
                            />
                        </motion.div>
                    ) : (
                        <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="kb-editor-empty">
                            <i className="bi bi-journal-richtext" />
                            <h3>学术知识库</h3>
                            <p>从左侧选择文档开始阅读或编辑</p>
                            <div className="kb-editor-empty-features">
                                <div><i className="bi bi-markdown" /> Markdown 编辑</div>
                                <div><i className="bi bi-file-earmark-pdf" /> PDF 阅读器</div>
                                <div><i className="bi bi-cloud-arrow-up" /> 云端智能解析</div>
                                <div><i className="bi bi-vector-pen" /> 向量化检索</div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
}
