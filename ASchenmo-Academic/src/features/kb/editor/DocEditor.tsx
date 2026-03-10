/**
 * DocEditor — Smart format router for the KB document editor.
 *
 * Detects the document format and renders the appropriate component:
 *   .md      → MdEditorCore (edit mode)
 *   .pdf     → PdfViewer + optional Kreuzberg panel
 *   .txt     → MdEditorCore (plain text)
 *   .docx/.xlsx/.pptx/.epub → MdEditorCore with parsed_md (readonly by default)
 *   others   → if parsed_md exists, show as markdown; else show placeholder
 */

import { useState, useEffect, useCallback } from 'react';
import type { KBDocumentDTO } from '../../../services/tauri-client';
import { kbApi } from '../../../services/tauri-client';
import { useAppStore } from '../../../stores/useAppStore';
import MdEditorCore from './MdEditorCore';
import PdfViewer from './PdfViewer';

interface DocEditorProps {
    document: KBDocumentDTO;
    onContentChange?: (content: string) => void;
}

type EditorType = 'markdown' | 'pdf' | 'text' | 'parsed' | 'unsupported';

function detectEditorType(fileType: string, hasParsedMd: boolean): EditorType {
    const ft = fileType.toLowerCase();
    if (['md', 'markdown'].includes(ft)) return 'markdown';
    if (ft === 'pdf') return 'pdf';
    if (['txt', 'text', 'csv', 'json', 'xml', 'html', 'htm', 'log', 'yaml', 'yml', 'toml',
        'ini', 'cfg', 'conf', 'tex', 'bib', 'rtf', 'tsv'].includes(ft)) return 'text';
    // Structured docs (docx, xlsx, pptx, epub, odt, etc.) — show parsed markdown if available
    if (['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'epub', 'odt', 'ods', 'odp'].includes(ft)) {
        return hasParsedMd ? 'parsed' : 'unsupported';
    }
    // Images and other formats
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp'].includes(ft)) return 'unsupported';
    // Fallback: if there's parsed content, show it
    return hasParsedMd ? 'parsed' : 'unsupported';
}

export default function DocEditor({ document: doc, onContentChange }: DocEditorProps) {
    const [editable, setEditable] = useState(false);
    const [content, setContent] = useState(doc.parsed_md || '');
    const [saving, setSaving] = useState(false);
    const addNotification = useAppStore((s) => s.addNotification);

    const hasParsedMd = !!(doc.parsed_md && doc.parsed_md.trim());
    const editorType = detectEditorType(doc.file_type, hasParsedMd);

    useEffect(() => {
        setContent(doc.parsed_md || '');
        setEditable(false);
    }, [doc.id, doc.parsed_md]);

    const handleSave = useCallback(async (newContent: string) => {
        setContent(newContent);
        onContentChange?.(newContent);
        setSaving(true);
        try {
            await kbApi.updateParsedMd(doc.id, newContent);
        } catch (err) {
            addNotification({ type: 'error', title: '保存失败', message: String(err) });
        }
        setSaving(false);
    }, [doc.id, onContentChange, addNotification]);

    /* ── Status label helpers ── */
    const editorLabel = () => {
        switch (editorType) {
            case 'pdf': return 'PDF 阅读器';
            case 'markdown': return editable ? 'Markdown 编辑' : 'Markdown 预览';
            case 'text': return editable ? '文本编辑' : '文本预览';
            case 'parsed': return editable ? '解析内容编辑' : '解析内容预览';
            default: return '不支持预览';
        }
    };

    const canEdit = editorType === 'markdown' || editorType === 'text' || editorType === 'parsed';

    // Status info for unsupported: show parsing status
    const statusInfo = () => {
        if (editorType === 'unsupported') {
            const st = doc.embedding_status;
            if (st === 'parsing') return '⏳ 正在解析中，请稍候…';
            if (st === 'failed') return '❌ 解析失败，请尝试重新上传';
            if (st === 'pending') return '⏳ 等待解析';
            return '此格式需要先经过云端解析';
        }
        return null;
    };

    const renderHeader = () => (
        <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '8px 16px', borderBottom: '1px solid var(--border-primary)',
            background: 'var(--background-secondary)', gap: 12, height: 48,
        }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                <div style={{
                    width: 28, height: 28, borderRadius: 6,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'rgba(16,185,129,0.12)', color: '#10b981', fontSize: 13,
                }}>
                    <i className={`bi ${editorType === 'pdf' ? 'bi-file-earmark-pdf' :
                        editorType === 'markdown' ? 'bi-markdown' :
                            editorType === 'parsed' ? 'bi-file-earmark-check' :
                                'bi-file-earmark-text'
                        }`} />
                </div>
                <div style={{ maxWidth: 200, overflow: 'hidden' }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{doc.title}</div>
                    <div style={{ fontSize: 9, color: 'var(--text-tertiary)' }}>
                        {doc.file_type.toUpperCase()} · {editorLabel()}
                    </div>
                </div>
            </div>

            {/* Middle: Integrated PDF/Translation Controls (Only for PDF type) */}
            {editorType === 'pdf' && (
                <div id="pdf-header-controls" style={{ display: 'flex', alignItems: 'center', gap: 16, flex: 1, justifyContent: 'center' }}>
                    {/* Page Nav placeholder (will be populated by PdfViewer via event/ref) */}
                    <div id="pdf-page-controls" style={{ display: 'flex', alignItems: 'center', gap: 4 }}></div>
                    
                    <div style={{ width: 1, height: 16, background: 'var(--border-primary)' }} />
                    
                    {/* Zoom placeholder */}
                    <div id="pdf-zoom-controls" style={{ display: 'flex', alignItems: 'center', gap: 4 }}></div>

                    <div style={{ width: 1, height: 16, background: 'var(--border-primary)' }} />

                    {/* Platform/Model placeholder */}
                    <div id="pdf-model-controls" style={{ display: 'flex', alignItems: 'center', gap: 6 }}></div>
                </div>
            )}

            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                {canEdit && (
                    <button
                        onClick={() => setEditable(v => !v)}
                        className={`md-toolbar-btn ${editable ? 'active' : ''}`}
                        style={{ height: 28, fontSize: 11 }}
                    >
                        <i className={`bi ${editable ? 'bi-pencil-fill' : 'bi-pencil'}`} style={{ marginRight: 4 }} />
                        {editable ? '编辑中' : '编辑'}
                    </button>
                )}
            </div>
        </div>
    );

    return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border-primary)' }}>
            {renderHeader()}

            <div style={{ flex: 1, overflow: 'hidden' }}>
                {(editorType === 'markdown' || editorType === 'text' || editorType === 'parsed') ? (
                    <MdEditorCore
                        value={content}
                        onChange={handleSave}
                        readonly={!editable}
                        mode={editable ? 'visual' : 'source'}
                        autoSaveMs={editable ? 2000 : 0}
                        placeholder={
                            editorType === 'markdown' ? '开始编写 Markdown 内容…' :
                                editorType === 'parsed' ? '云端解析内容（点击右上角"编辑"可修改）' :
                                    '文本内容…'
                        }
                    />
                ) : editorType === 'pdf' ? (
                    <PdfViewer
                        docId={doc.id}
                        filePath={doc.file_path}
                        parsedMd={doc.parsed_md}
                        translatedMd={doc.translated_md}
                    />
                ) : (
                    <div style={{
                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                        height: '100%', color: 'var(--text-tertiary)', padding: 40, textAlign: 'center',
                    }}>
                        <i className={`bi ${doc.embedding_status === 'parsing' ? 'bi-arrow-repeat animate-spin' : 'bi-file-earmark-x'}`}
                            style={{ fontSize: 48, marginBottom: 12, opacity: 0.4 }} />
                        <p style={{ fontSize: 14, fontWeight: 600 }}>{statusInfo()}</p>
                        <p style={{ fontSize: 12, marginTop: 4 }}>类型: {doc.file_type.toUpperCase()}</p>
                        {doc.embedding_status === 'parsing' && (
                            <p style={{ fontSize: 11, marginTop: 8, color: '#3b82f6' }}>
                                <i className="bi bi-arrow-repeat animate-spin" style={{ marginRight: 4 }} />
                                文档正在云端解析中，完成后将自动显示内容
                            </p>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
