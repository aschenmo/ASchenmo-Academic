/**
 * MdEditorCore — Unified Tiptap-based Markdown editor for academic writing.
 *
 * Supports three modes:
 *   - Visual: WYSIWYG editing via Tiptap
 *   - Source: Raw Markdown textarea
 *   - Split:  Side-by-side source + preview
 *
 * Used by KBView (document editing), ReviewView (writing), and future modules.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import MdEditorToolbar, { type EditorMode } from './MdEditorToolbar';
import MarkdownRenderer from '../../../components/MarkdownRenderer';
import './MdEditor.css';

interface MdEditorCoreProps {
    /** Markdown content */
    value: string;
    /** Callback when content changes */
    onChange?: (value: string) => void;
    /** Initial editing mode */
    mode?: EditorMode;
    /** Read-only mode */
    readonly?: boolean;
    /** Placeholder text */
    placeholder?: string;
    /** Auto-save interval in ms (0 = disabled) */
    autoSaveMs?: number;
}

/**
 * Simple Tiptap HTML ↔ Markdown conversion.
 * For the MVP we use the editor's HTML output as-is and trust
 * Tiptap's markdown shortcuts. A full markdown serializer can be
 * added later via @tiptap/extension-markdown or prosemirror-markdown.
 */
function htmlToMarkdown(html: string): string {
    // Basic HTML → Markdown conversion for the source view
    return html
        .replace(/<h1[^>]*>(.*?)<\/h1>/gi, '# $1\n')
        .replace(/<h2[^>]*>(.*?)<\/h2>/gi, '## $1\n')
        .replace(/<h3[^>]*>(.*?)<\/h3>/gi, '### $1\n')
        .replace(/<h4[^>]*>(.*?)<\/h4>/gi, '#### $1\n')
        .replace(/<strong>(.*?)<\/strong>/gi, '**$1**')
        .replace(/<b>(.*?)<\/b>/gi, '**$1**')
        .replace(/<em>(.*?)<\/em>/gi, '*$1*')
        .replace(/<i>(.*?)<\/i>/gi, '*$1*')
        .replace(/<s>(.*?)<\/s>/gi, '~~$1~~')
        .replace(/<del>(.*?)<\/del>/gi, '~~$1~~')
        .replace(/<code>(.*?)<\/code>/gi, '`$1`')
        .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, content) =>
            content.replace(/<p[^>]*>(.*?)<\/p>/gi, '> $1\n'))
        .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
        .replace(/<hr\s*\/?>/gi, '---\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n\n')
        .replace(/<pre><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, '```\n$1\n```\n')
        .replace(/<[^>]+>/g, '')  // Strip remaining HTML
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

export default function MdEditorCore({
    value,
    onChange,
    mode: initialMode = 'visual',
    readonly = false,
    placeholder = '开始编写学术内容…\n\n支持 Markdown 快捷输入：# 标题、- 列表、> 引用',
    autoSaveMs = 0,
}: MdEditorCoreProps) {
    const [mode, setMode] = useState<EditorMode>(initialMode);
    const [sourceValue, setSourceValue] = useState(value);
    const lastSaveRef = useRef(value);
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Tiptap editor instance
    const editor = useEditor({
        extensions: [
            StarterKit.configure({
                heading: { levels: [1, 2, 3, 4] },
            }),
            Placeholder.configure({
                placeholder,
            }),
        ],
        content: value,
        editable: !readonly,
        onUpdate: ({ editor: e }) => {
            if (readonly) return;
            const html = e.getHTML();
            const md = htmlToMarkdown(html);
            setSourceValue(md);
            if (autoSaveMs > 0) {
                scheduleSave(md);
            } else {
                onChange?.(md);
            }
        },
    });

    // Keep editor editable state in sync
    useEffect(() => {
        if (editor) {
            editor.setEditable(!readonly);
        }
    }, [readonly, editor]);

    // Auto-save debounce
    const scheduleSave = useCallback((md: string) => {
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
            if (md !== lastSaveRef.current) {
                lastSaveRef.current = md;
                onChange?.(md);
            }
        }, autoSaveMs);
    }, [autoSaveMs, onChange]);

    // Source mode change handler
    const handleSourceChange = useCallback((newMd: string) => {
        setSourceValue(newMd);
        // When switching back to visual mode, we'll set the content
        onChange?.(newMd);
    }, [onChange]);

    // Mode switch side effects
    const handleModeChange = useCallback((newMode: EditorMode) => {
        if (newMode === 'visual' && mode === 'source' && editor) {
            // Source → Visual: update editor content
            editor.commands.setContent(sourceValue);
        } else if (newMode === 'source' && mode === 'visual' && editor) {
            // Visual → Source: extract markdown
            setSourceValue(htmlToMarkdown(editor.getHTML()));
        }
        setMode(newMode);
    }, [mode, editor, sourceValue]);

    // Word count
    const wordCount = useMemo(() => {
        const text = mode === 'source' ? sourceValue : (editor ? htmlToMarkdown(editor.getHTML()) : value);
        return text.replace(/\s+/g, '').length;
    }, [mode, sourceValue, editor, value]);

    return (
        <div className="md-editor-container">
            <MdEditorToolbar
                editor={editor}
                mode={mode}
                onModeChange={handleModeChange}
                readonly={readonly}
                wordCount={wordCount}
            />

            {mode === 'visual' && (
                <div className="md-editor-content">
                    <EditorContent editor={editor} />
                </div>
            )}

            {mode === 'source' && (
                <textarea
                    className="md-source-editor"
                    value={sourceValue}
                    onChange={(e) => handleSourceChange(e.target.value)}
                    placeholder={placeholder}
                    readOnly={readonly}
                    spellCheck={false}
                />
            )}

            {mode === 'split' && (
                <div className="md-split-container">
                    <textarea
                        className="md-source-editor"
                        value={sourceValue}
                        onChange={(e) => {
                            setSourceValue(e.target.value);
                            onChange?.(e.target.value);
                        }}
                        placeholder={placeholder}
                        readOnly={readonly}
                        spellCheck={false}
                    />
                    <div className="md-split-divider" />
                    <div className="md-editor-content" style={{ padding: '16px 24px' }}>
                        <MarkdownRenderer content={sourceValue} />
                    </div>
                </div>
            )}

            <div className="md-status-bar">
                <span>{readonly ? '只读' : '编辑中'}</span>
                <span>{wordCount} 字 · {mode === 'visual' ? '可视模式' : mode === 'source' ? '源码模式' : '分栏模式'}</span>
            </div>
        </div>
    );
}
