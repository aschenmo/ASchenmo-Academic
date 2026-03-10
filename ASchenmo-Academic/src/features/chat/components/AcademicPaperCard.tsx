/**
 * AcademicPaperCard - Display academic paper information
 */
import { useState } from 'react';
import type { AcademicPaper } from '../../../types/search';

interface AcademicPaperCardProps {
    paper: AcademicPaper;
    onDownload?: () => void;
    onCite?: (format: 'bibtex' | 'apa' | 'mla' | 'gb7714') => void;
}

export default function AcademicPaperCard({ paper, onDownload, onCite }: AcademicPaperCardProps) {
    const [showAbstract, setShowAbstract] = useState(false);
    const [copied, setCopied] = useState(false);

    const handleCopyDOI = async () => {
        if (!paper.doi) return;
        await navigator.clipboard.writeText(paper.doi);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const formatAuthors = (authors: string[]) => {
        if (authors.length === 0) return '未知作者';
        if (authors.length <= 3) return authors.join(', ');
        return `${authors.slice(0, 3).join(', ')} et al.`;
    };

    const getOABadge = () => {
        if (paper.isOA) {
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold"
                    style={{ background: 'rgba(34,197,94,0.15)', color: '#22c55e' }}>
                    🟢 OA 全文
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold"
                style={{ background: 'rgba(239,68,68,0.15)', color: '#ef4444' }}>
                🔴 需订阅
            </span>
        );
    };

    return (
        <div className="glass-panel p-4 rounded-xl space-y-3">
            {/* Header */}
            <div className="space-y-2">
                <div className="flex items-start gap-2">
                    <i className="bi bi-file-earmark-text text-lg" style={{ color: '#8b5cf6' }} />
                    <h4 className="text-sm font-semibold leading-tight flex-1" style={{ color: 'var(--text-primary)' }}>
                        {paper.title}
                    </h4>
                </div>

                {/* Authors */}
                <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    <i className="bi bi-person" />
                    <span>{formatAuthors(paper.authors)}</span>
                </div>

                {/* Journal & Year */}
                <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    <i className="bi bi-journal-text" />
                    <span>{paper.journal || '未知期刊'} · {paper.year}</span>
                    {paper.doi && (
                        <>
                            <span>·</span>
                            <button onClick={handleCopyDOI}
                                className="hover:underline"
                                style={{ color: copied ? '#22c55e' : 'inherit' }}>
                                DOI: {paper.doi.slice(0, 30)}{paper.doi.length > 30 ? '...' : ''}
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Metrics */}
            <div className="flex items-center gap-3 flex-wrap">
                {getOABadge()}
                {paper.citationCount !== undefined && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold"
                        style={{ background: 'rgba(139,92,246,0.15)', color: '#8b5cf6' }}>
                        📊 {paper.citationCount.toLocaleString()} 引用
                    </span>
                )}
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold"
                    style={{ background: 'rgba(100,116,139,0.1)', color: 'var(--text-tertiary)' }}>
                    {paper.source}
                </span>
            </div>

            {/* Abstract */}
            {paper.abstractText && (
                <div className="space-y-1">
                    <button onClick={() => setShowAbstract(!showAbstract)}
                        className="text-[11px] font-medium flex items-center gap-1"
                        style={{ color: 'var(--text-secondary)' }}>
                        <i className={`bi bi-chevron-${showAbstract ? 'up' : 'down'}`} />
                        {showAbstract ? '隐藏摘要' : '显示摘要'}
                    </button>
                    {showAbstract && (
                        <p className="text-xs leading-relaxed p-3 rounded-lg"
                            style={{ background: 'rgba(100,116,139,0.05)', color: 'var(--text-secondary)' }}>
                            {paper.abstractText}
                        </p>
                    )}
                </div>
            )}

            {/* Actions */}
            <div className="flex items-center gap-2 flex-wrap pt-2">
                {paper.isOA && paper.pdfUrl && onDownload && (
                    <button onClick={onDownload}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all"
                        style={{ background: 'rgba(34,197,94,0.15)', color: '#22c55e' }}>
                        <i className="bi bi-download" /> 下载 PDF
                    </button>
                )}
                {onCite && (
                    <>
                        <button onClick={() => onCite('bibtex')}
                            className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all"
                            style={{ background: 'rgba(100,116,139,0.1)', color: 'var(--text-secondary)' }}>
                            <i className="bi bi-code-square" /> BibTeX
                        </button>
                        <button onClick={() => onCite('apa')}
                            className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all"
                            style={{ background: 'rgba(100,116,139,0.1)', color: 'var(--text-secondary)' }}>
                            <i className="bi bi-file-text" /> APA
                        </button>
                    </>
                )}
                {paper.doi && (
                    <button onClick={() => window.open(`https://doi.org/${paper.doi}`, '_blank')}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-medium transition-all"
                        style={{ background: 'rgba(100,116,139,0.1)', color: 'var(--text-secondary)' }}>
                        <i className="bi bi-box-arrow-up-right" /> 查看详情
                    </button>
                )}
            </div>
        </div>
    );
}
