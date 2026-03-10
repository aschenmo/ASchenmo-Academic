/**
 * MdEditorToolbar — Enhanced formatting toolbar for the Tiptap Markdown editor.
 *
 * Provides buttons for: headings, text formatting (bold/italic/strike/underline/code),
 * lists, quotes, code blocks, horizontal rules, undo/redo, table insertion,
 * image insertion (via URL), link insertion, and mode switching.
 * Designed to be beginner-friendly with Chinese labels on hover.
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import type { Editor } from '@tiptap/react';

export type EditorMode = 'visual' | 'source' | 'split';

interface MdEditorToolbarProps {
    editor: Editor | null;
    mode: EditorMode;
    onModeChange: (mode: EditorMode) => void;
    readonly?: boolean;
    wordCount?: number;
}

interface ToolbarAction {
    icon: string;
    title: string;
    action: (editor: Editor) => void;
    isActive?: (editor: Editor) => boolean;
    disabled?: boolean;
}

/* ── Table insertion popover ── */
function TablePopover({ onInsert, onClose }: { onInsert: (rows: number, cols: number) => void; onClose: () => void }) {
    const [rows, setRows] = useState(3);
    const [cols, setCols] = useState(3);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) onClose();
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [onClose]);

    return (
        <div ref={ref} className="md-popover">
            <div className="md-popover-title">插入表格</div>
            <div className="md-popover-row">
                <label>行数</label>
                <input type="number" min={1} max={20} value={rows} onChange={e => setRows(+e.target.value)} />
            </div>
            <div className="md-popover-row">
                <label>列数</label>
                <input type="number" min={1} max={10} value={cols} onChange={e => setCols(+e.target.value)} />
            </div>
            <button className="md-popover-btn" onClick={() => { onInsert(rows, cols); onClose(); }}>
                插入
            </button>
        </div>
    );
}

/* ── Link/Image URL popover ── */
function UrlPopover({ title, placeholder, onInsert, onClose }: {
    title: string; placeholder: string;
    onInsert: (url: string, text?: string) => void; onClose: () => void;
}) {
    const [url, setUrl] = useState('');
    const [text, setText] = useState('');
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) onClose();
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [onClose]);

    return (
        <div ref={ref} className="md-popover">
            <div className="md-popover-title">{title}</div>
            {title === '插入链接' && (
                <div className="md-popover-row">
                    <label>文本</label>
                    <input type="text" value={text} onChange={e => setText(e.target.value)} placeholder="链接文本..." />
                </div>
            )}
            <div className="md-popover-row">
                <label>URL</label>
                <input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder={placeholder} autoFocus />
            </div>
            <button className="md-popover-btn" onClick={() => { if (url.trim()) { onInsert(url, text); onClose(); } }} disabled={!url.trim()}>
                插入
            </button>
        </div>
    );
}

export default function MdEditorToolbar({ editor, mode, onModeChange, readonly, wordCount }: MdEditorToolbarProps) {
    const [showTable, setShowTable] = useState(false);
    const [showImage, setShowImage] = useState(false);
    const [showLink, setShowLink] = useState(false);

    /* ── Table insertion via raw HTML ── */
    const handleInsertTable = useCallback((rows: number, cols: number) => {
        if (!editor) return;
        let md = '\n\n';
        // Header row
        md += '| ' + Array(cols).fill('标题').map((h, i) => `${h}${i + 1}`).join(' | ') + ' |\n';
        md += '| ' + Array(cols).fill('---').join(' | ') + ' |\n';
        for (let r = 0; r < rows - 1; r++) {
            md += '| ' + Array(cols).fill('  ').join(' | ') + ' |\n';
        }
        md += '\n';
        // Insert via source mode technique: inject HTML
        const tableHtml = `<table><thead><tr>${Array(cols).fill(0).map((_, i) => `<th>标题${i + 1}</th>`).join('')}</tr></thead><tbody>${Array(rows - 1).fill(0).map(() => `<tr>${Array(cols).fill('<td>&nbsp;</td>').join('')}</tr>`).join('')}</tbody></table>`;
        editor.chain().focus().insertContent(tableHtml).run();
    }, [editor]);

    /* ── Image insertion ── */
    const handleInsertImage = useCallback((url: string) => {
        if (!editor) return;
        editor.chain().focus().insertContent(`<img src="${url}" alt="image" />`).run();
    }, [editor]);

    /* ── Link insertion ── */
    const handleInsertLink = useCallback((url: string, text?: string) => {
        if (!editor) return;
        const linkText = text || url;
        editor.chain().focus().insertContent(`<a href="${url}">${linkText}</a>`).run();
    }, [editor]);

    if (readonly) {
        return (
            <div className="md-toolbar">
                <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontWeight: 600 }}>
                    <i className="bi bi-eye" style={{ marginRight: 4 }} />只读模式
                </span>
                <div className="md-mode-switcher">
                    {(['visual', 'source'] as EditorMode[]).map(m => (
                        <button key={m} className={`md-mode-btn ${mode === m ? 'active' : ''}`}
                            onClick={() => onModeChange(m)}>
                            {m === 'visual' ? '渲染' : '源码'}
                        </button>
                    ))}
                </div>
            </div>
        );
    }

    const groups: (ToolbarAction | 'divider')[][] = [
        // Undo / Redo
        [
            { icon: 'bi-arrow-counterclockwise', title: '撤销 (Ctrl+Z)', action: (e) => e.chain().focus().undo().run() },
            { icon: 'bi-arrow-clockwise', title: '重做 (Ctrl+Shift+Z)', action: (e) => e.chain().focus().redo().run() },
        ],
        // Heading group
        [
            { icon: 'bi-type-h1', title: '标题 1', action: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(), isActive: (e) => e.isActive('heading', { level: 1 }) },
            { icon: 'bi-type-h2', title: '标题 2', action: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(), isActive: (e) => e.isActive('heading', { level: 2 }) },
            { icon: 'bi-type-h3', title: '标题 3', action: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(), isActive: (e) => e.isActive('heading', { level: 3 }) },
        ],
        // Formatting group
        [
            { icon: 'bi-type-bold', title: '粗体 (Ctrl+B)', action: (e) => e.chain().focus().toggleBold().run(), isActive: (e) => e.isActive('bold') },
            { icon: 'bi-type-italic', title: '斜体 (Ctrl+I)', action: (e) => e.chain().focus().toggleItalic().run(), isActive: (e) => e.isActive('italic') },
            { icon: 'bi-type-strikethrough', title: '删除线', action: (e) => e.chain().focus().toggleStrike().run(), isActive: (e) => e.isActive('strike') },
            { icon: 'bi-code', title: '行内代码', action: (e) => e.chain().focus().toggleCode().run(), isActive: (e) => e.isActive('code') },
        ],
        // Structure group
        [
            { icon: 'bi-list-ul', title: '无序列表', action: (e) => e.chain().focus().toggleBulletList().run(), isActive: (e) => e.isActive('bulletList') },
            { icon: 'bi-list-ol', title: '有序列表', action: (e) => e.chain().focus().toggleOrderedList().run(), isActive: (e) => e.isActive('orderedList') },
            { icon: 'bi-blockquote-left', title: '引用块', action: (e) => e.chain().focus().toggleBlockquote().run(), isActive: (e) => e.isActive('blockquote') },
            { icon: 'bi-code-square', title: '代码块', action: (e) => e.chain().focus().toggleCodeBlock().run(), isActive: (e) => e.isActive('codeBlock') },
        ],
        // Insert group
        [
            { icon: 'bi-dash-lg', title: '分隔线', action: (e) => e.chain().focus().setHorizontalRule().run() },
        ],
    ];

    return (
        <div className="md-toolbar">
            {groups.map((group, gi) => (
                <div key={gi} style={{ display: 'contents' }}>
                    {gi > 0 && <div className="md-toolbar-divider" />}
                    <div className="md-toolbar-group">
                        {group.map((item, ii) => {
                            if (item === 'divider') return <div key={ii} className="md-toolbar-divider" />;
                            const action = item as ToolbarAction;
                            return (
                                <button
                                    key={ii}
                                    className={`md-toolbar-btn ${editor && action.isActive?.(editor) ? 'active' : ''}`}
                                    onClick={() => editor && action.action(editor)}
                                    title={action.title}
                                    disabled={!editor || mode !== 'visual'}
                                >
                                    <i className={`bi ${action.icon}`} />
                                </button>
                            );
                        })}
                    </div>
                </div>
            ))}

            {/* ── Insert: Table / Image / Link ── */}
            <div className="md-toolbar-divider" />
            <div className="md-toolbar-group" style={{ position: 'relative' }}>
                <button
                    className={`md-toolbar-btn ${showTable ? 'active' : ''}`}
                    onClick={() => { setShowTable(v => !v); setShowImage(false); setShowLink(false); }}
                    title="插入表格"
                    disabled={!editor || mode !== 'visual'}
                >
                    <i className="bi bi-table" />
                </button>
                <button
                    className={`md-toolbar-btn ${showImage ? 'active' : ''}`}
                    onClick={() => { setShowImage(v => !v); setShowTable(false); setShowLink(false); }}
                    title="插入图片"
                    disabled={!editor || mode !== 'visual'}
                >
                    <i className="bi bi-image" />
                </button>
                <button
                    className={`md-toolbar-btn ${showLink ? 'active' : ''}`}
                    onClick={() => { setShowLink(v => !v); setShowTable(false); setShowImage(false); }}
                    title="插入链接"
                    disabled={!editor || mode !== 'visual'}
                >
                    <i className="bi bi-link-45deg" />
                </button>

                {showTable && (
                    <TablePopover onInsert={handleInsertTable} onClose={() => setShowTable(false)} />
                )}
                {showImage && (
                    <UrlPopover title="插入图片" placeholder="图片 URL..." onInsert={handleInsertImage} onClose={() => setShowImage(false)} />
                )}
                {showLink && (
                    <UrlPopover title="插入链接" placeholder="链接 URL..." onInsert={handleInsertLink} onClose={() => setShowLink(false)} />
                )}
            </div>

            {/* ── Mode switcher ── */}
            <div className="md-mode-switcher">
                {(['visual', 'source', 'split'] as EditorMode[]).map(m => (
                    <button key={m} className={`md-mode-btn ${mode === m ? 'active' : ''}`}
                        onClick={() => onModeChange(m)}>
                        {m === 'visual' ? '可视' : m === 'source' ? '源码' : '分栏'}
                    </button>
                ))}
            </div>

            {wordCount !== undefined && (
                <span style={{ fontSize: 10, color: 'var(--text-tertiary)', marginLeft: 8 }}>
                    {wordCount} 字
                </span>
            )}
        </div>
    );
}
