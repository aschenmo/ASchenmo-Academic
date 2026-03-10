/**
 * MarkdownRenderer — beautiful Markdown rendering with per-block copy buttons.
 * Uses react-markdown + remark-gfm + rehype-highlight.
 * Supports <think>...</think> blocks for Deep Thinking mode.
 */
import React, { useMemo, useRef, useCallback, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github-dark-dimmed.css';

interface MarkdownRendererProps {
    content: string;
    className?: string;
}

/** Parse <think>...</think> blocks from content */
function parseThinking(content: string): { thinking: string | null; answer: string } {
    const thinkMatch = content.match(/<think>([\s\S]*?)<\/think>/);
    if (thinkMatch) {
        return {
            thinking: thinkMatch[1].trim(),
            answer: content.replace(/<think>[\s\S]*?<\/think>/, '').trim(),
        };
    }
    // Handle unclosed think tag (still streaming)
    const openMatch = content.match(/<think>([\s\S]*)$/);
    if (openMatch) {
        return {
            thinking: openMatch[1].trim(),
            answer: '',
        };
    }
    return { thinking: null, answer: content };
}

/** Parse <doc name="...">...</doc> blocks from content */
function parseAttachments(content: string): { attachments: { name: string }[]; cleanContent: string } {
    const attachments: { name: string }[] = [];
    let cleanContent = content;

    // Find all <doc> blocks
    const docRegex = /<doc name="([^"]+)">[\s\S]*?<\/doc>/g;
    let match;
    while ((match = docRegex.exec(content)) !== null) {
        attachments.push({ name: match[1] });
    }

    // Remove them from text
    cleanContent = cleanContent.replace(/<doc name="[^"]+">[\s\S]*?<\/doc>\n*/g, '').trim();

    return { attachments, cleanContent };
}

/** Collapsible thinking panel */
function ThinkingPanel({ content }: { content: string }) {
    const [expanded, setExpanded] = useState(false);
    if (!content) return null;

    return (
        <div className="md-thinking-panel">
            <button
                onClick={() => setExpanded(!expanded)}
                className="md-thinking-toggle"
            >
                <i className={`bi ${expanded ? 'bi-chevron-down' : 'bi-chevron-right'}`} />
                <span>💭 思考过程</span>
                <span className="md-thinking-badge">Deep Thinking</span>
            </button>
            {expanded && (
                <div className="md-thinking-content">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {content}
                    </ReactMarkdown>
                </div>
            )}
        </div>
    );
}

/** Tiny copy button that shows ✓ after copying */
function CopyBtn({ getText }: { getText: () => string }) {
    const [copied, setCopied] = useState(false);
    const handleCopy = useCallback(async () => {
        try {
            await navigator.clipboard.writeText(getText());
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } catch { /* ignore */ }
    }, [getText]);

    return (
        <button
            onClick={handleCopy}
            className="md-copy-btn"
            title="复制"
        >
            <i className={`bi ${copied ? 'bi-check-lg' : 'bi-clipboard'}`} />
        </button>
    );
}

/** Wrapper that adds a copy button to any block element */
function CopyableBlock({ children, getText, className }: {
    children: React.ReactNode;
    getText: () => string;
    className?: string;
}) {
    return (
        <div className={`md-copyable-block ${className || ''}`}>
            <CopyBtn getText={getText} />
            {children}
        </div>
    );
}

const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, className }) => {
    const plugins = useMemo(() => [remarkGfm], []);
    const rehypePlugins = useMemo(
        () => [[rehypeHighlight, { detect: true, ignoreMissing: true }]] as never[],
        []
    );

    // Parse attachments and thinking blocks
    const { attachments, cleanContent } = useMemo(() => parseAttachments(content), [content]);
    const { thinking, answer } = useMemo(() => parseThinking(cleanContent), [cleanContent]);

    return (
        <div className={`md-body ${className || ''}`}>
            {/* Attachment chips */}
            {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-3">
                    {attachments.map((att, i) => (
                        <div key={i} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono shadow-sm" style={{ background: 'var(--glass-bg-secondary)', color: 'var(--text-secondary)', border: '1px solid var(--glass-border)' }}>
                            <i className="bi bi-file-earmark-text" style={{ color: 'var(--primary-500)' }} />
                            <span className="truncate max-w-[200px]">{att.name}</span>
                        </div>
                    ))}
                </div>
            )}

            {/* Thinking panel (if present) */}
            {thinking && <ThinkingPanel content={thinking} />}

            {/* Main answer */}
            <ReactMarkdown
                remarkPlugins={plugins}
                rehypePlugins={rehypePlugins}
                components={{
                    // ── Code blocks with language label + copy ──
                    pre({ children }) {
                        return <div className="md-code-wrapper">{children}</div>;
                    },
                    code({ className: codeClass, children, ...props }) {
                        const isInline = !codeClass;
                        if (isInline) {
                            return (
                                <code className="md-inline-code" {...props}>
                                    {children}
                                </code>
                            );
                        }
                        const lang =
                            codeClass
                                ?.replace('hljs language-', '')
                                .replace('language-', '') || '';
                        const codeText = extractText(children);
                        return (
                            <div className="md-code-block">
                                <div className="md-code-header">
                                    {lang && <span className="md-code-lang">{lang}</span>}
                                    <CopyBtn getText={() => codeText} />
                                </div>
                                <pre>
                                    <code className={codeClass} {...props}>
                                        {children}
                                    </code>
                                </pre>
                            </div>
                        );
                    },
                    // ── Blockquote with copy ──
                    blockquote({ children }) {
                        const ref = useRef<HTMLDivElement>(null);
                        return (
                            <CopyableBlock
                                getText={() => ref.current?.textContent || ''}
                                className="md-blockquote-wrap"
                            >
                                <blockquote ref={ref as React.Ref<HTMLQuoteElement>}>
                                    {children}
                                </blockquote>
                            </CopyableBlock>
                        );
                    },
                    // ── Table with copy ──
                    table({ children }) {
                        const ref = useRef<HTMLTableElement>(null);
                        return (
                            <CopyableBlock
                                getText={() => ref.current?.textContent || ''}
                                className="md-table-wrap"
                            >
                                <div className="md-table-wrapper">
                                    <table ref={ref}>{children}</table>
                                </div>
                            </CopyableBlock>
                        );
                    },
                    // ── Links open externally ──
                    a({ href, children, ...props }) {
                        return (
                            <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                {...props}
                            >
                                {children}
                            </a>
                        );
                    },
                }}
            >
                {answer}
            </ReactMarkdown>
        </div>
    );
};

/** Recursively extract plain text from React children (for copy) */
function extractText(node: React.ReactNode): string {
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (!node) return '';
    if (Array.isArray(node)) return node.map(extractText).join('');
    if (typeof node === 'object' && node !== null && 'props' in (node as unknown as Record<string, unknown>)) {
        const el = node as React.ReactElement<{ children?: React.ReactNode }>;
        return extractText(el.props.children);
    }
    return '';
}

export default React.memo(MarkdownRenderer);
