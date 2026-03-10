/**
 * SearchResultCard - Display web search results
 */
import { useState } from 'react';
import type { SearchResult } from '../../../types/search';

interface SearchResultCardProps {
    result: SearchResult;
    index: number;
    onCite?: () => void;
}

export default function SearchResultCard({ result, index, onCite }: SearchResultCardProps) {
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        await navigator.clipboard.writeText(`[${index}] ${result.title}\n${result.url}\n${result.content}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handleOpen = () => {
        window.open(result.url, '_blank', 'noopener,noreferrer');
    };

    const handleCopyCitation = async () => {
        const citation = `${result.source || 'Web'}. (${new Date().getFullYear()}). ${result.title}. Retrieved from ${result.url}`;
        await navigator.clipboard.writeText(citation);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };


    return (
        <div className="glass-panel p-4 rounded-xl space-y-2">
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-bold"
                            style={{ background: 'rgba(6,182,212,0.15)', color: '#06b6d4' }}>
                            {index}
                        </span>
                        <h4 className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                            {result.title}
                        </h4>
                    </div>
                    <a href={result.url} target="_blank" rel="noopener noreferrer"
                        className="text-[11px] truncate block hover:underline"
                        style={{ color: 'var(--text-tertiary)' }}>
                        🔗 {result.url}
                    </a>
                </div>
            </div>

            {/* Content */}
            <p className="text-xs leading-relaxed line-clamp-3" style={{ color: 'var(--text-secondary)' }}>
                {result.content}
            </p>

            {/* Meta */}
            <div className="flex items-center gap-2 text-[10px]" style={{ color: 'var(--text-tertiary)' }}>
                <span className="inline-flex items-center gap-1">
                    <i className="bi bi-tag" />
                    {result.source || 'Web'}
                </span>
                {result.publishedDate && (
                    <>
                        <span>·</span>
                        <span>{new Date(result.publishedDate).toLocaleDateString('zh-CN')}</span>
                    </>
                )}
                {result.score && (
                    <>
                        <span>·</span>
                        <span>相关度: {Math.round(result.score * 100)}%</span>
                    </>
                )}
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 pt-2">
                <button onClick={handleCopy}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all"
                    style={{
                        background: copied ? 'rgba(34,197,94,0.15)' : 'rgba(100,116,139,0.1)',
                        color: copied ? '#22c55e' : 'var(--text-secondary)',
                    }}>
                    <i className={`bi ${copied ? 'bi-check-lg' : 'bi-clipboard'}`} /> {copied ? '已复制内容' : '复制内容'}
                </button>
                <button onClick={handleCopyCitation}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all"
                    style={{
                        background: 'rgba(100,116,139,0.1)',
                        color: 'var(--text-secondary)',
                    }}>
                    <i className="bi bi-quote" /> 复制引用
                </button>
                <button onClick={handleOpen}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all"
                    style={{ background: 'rgba(100,116,139,0.1)', color: 'var(--text-secondary)' }}>
                    <i className="bi bi-box-arrow-up-right" /> 打开链接
                </button>
                {onCite && (
                    <button onClick={onCite}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all"
                        style={{ background: 'rgba(100,116,139,0.1)', color: 'var(--text-secondary)' }}>
                        <i className="bi bi-bookmark-plus" /> 添加引用
                    </button>
                )}
            </div>
        </div>
    );
}
