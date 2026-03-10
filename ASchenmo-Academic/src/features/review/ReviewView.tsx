/**
 * ReviewView — AI literature review assistant with section-based writing.
 */
import { useState } from 'react';

interface ReviewSection {
    id: string; title: string; content: string; sources: string[];
    status: 'draft' | 'reviewing' | 'done'; wordCount: number;
}

const defaultSections: ReviewSection[] = [
    { id: 's1', title: '1. 引言', content: 'Transformer 架构自 2017 年提出以来，在自然语言处理、计算机视觉乃至生物信息学等众多领域取得了突破性进展...', sources: ['Vaswani2017', 'Devlin2019'], status: 'done', wordCount: 850 },
    { id: 's2', title: '2. 蛋白质结构预测', content: 'AlphaFold2 利用 Transformer 的注意力机制，从氨基酸序列直接预测三维蛋白质结构...', sources: ['Jumper2021', 'Lin2023'], status: 'done', wordCount: 1200 },
    { id: 's3', title: '3. 基因组学应用', content: '', sources: [], status: 'reviewing', wordCount: 0 },
    { id: 's4', title: '4. 药物发现', content: '', sources: [], status: 'draft', wordCount: 0 },
    { id: 's5', title: '5. 讨论与展望', content: '', sources: [], status: 'draft', wordCount: 0 },
];

const statusStyle: Record<string, { bg: string; text: string; label: string }> = {
    draft: { bg: 'rgba(100,116,139,0.15)', text: '#94a3b8', label: '草稿' },
    reviewing: { bg: 'rgba(245,158,11,0.15)', text: '#f59e0b', label: '生成中' },
    done: { bg: 'rgba(16,185,129,0.15)', text: '#10b981', label: '完成' },
};

export default function ReviewView() {
    const [sections] = useState<ReviewSection[]>(defaultSections);
    const [activeId, setActiveId] = useState('s1');
    const [isGenerating, setIsGenerating] = useState(false);

    const active = sections.find(s => s.id === activeId) || sections[0];
    const totalWords = sections.reduce((s, sec) => s + sec.wordCount, 0);
    const progress = Math.round((sections.filter(s => s.status === 'done').length / sections.length) * 100);

    const handleGenerate = () => { setIsGenerating(true); setTimeout(() => setIsGenerating(false), 3000); };

    return (
        <div className="flex flex-col h-full" style={{ background: 'var(--background-primary)' }}>
            <header className="h-16 flex-shrink-0 flex items-center justify-between px-6 border-b" style={{ borderColor: 'var(--border-primary)' }}>
                <h2 className="text-xl font-bold flex items-center gap-3" style={{ color: 'var(--text-primary)' }}>
                    <i className="bi bi-journal-text text-amber-500"></i> 综述助手
                </h2>
                <div className="flex items-center gap-3">
                    <span className="text-xs px-3 py-1.5 rounded-lg font-mono" style={{ background: 'var(--background-tertiary)', color: 'var(--text-muted)' }}>
                        {totalWords.toLocaleString()} 词 · {progress}%
                    </span>
                    <button className="px-4 py-2 rounded-lg text-sm font-medium" style={{ background: 'var(--background-tertiary)', color: 'var(--text-secondary)' }}>
                        <i className="bi bi-download mr-1"></i> 导出
                    </button>
                </div>
            </header>

            <div className="flex-1 overflow-hidden flex">
                {/* Section Sidebar */}
                <div className="w-72 border-r flex flex-col" style={{ borderColor: 'var(--border-primary)', background: 'var(--background-secondary)' }}>
                    <div className="p-4 border-b" style={{ borderColor: 'var(--border-primary)' }}>
                        <h3 className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Transformer 在生物信息学中的应用综述</h3>
                        <div className="mt-3 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--background-tertiary)' }}>
                            <div className="h-full rounded-full" style={{ width: `${progress}%`, background: 'linear-gradient(90deg, #f59e0b, #10b981)' }}></div>
                        </div>
                    </div>
                    <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                        {sections.map(s => {
                            const st = statusStyle[s.status];
                            return (
                                <div key={s.id} onClick={() => setActiveId(s.id)} className="p-3 rounded-xl cursor-pointer transition-all"
                                    style={{ background: activeId === s.id ? 'var(--accent-primary)' : 'var(--background-tertiary)', border: `1px solid ${activeId === s.id ? 'rgba(245,158,11,0.3)' : 'var(--border-primary)'}` }}>
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{s.title}</span>
                                        <span className="text-[10px] px-2 py-0.5 rounded-full" style={{ background: st.bg, color: st.text }}>{st.label}</span>
                                    </div>
                                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{s.wordCount} 词 · {s.sources.length} 引用</div>
                                </div>
                            );
                        })}
                    </div>
                    <div className="p-4 border-t" style={{ borderColor: 'var(--border-primary)' }}>
                        <button onClick={handleGenerate} disabled={isGenerating}
                            className="w-full px-4 py-3 rounded-xl text-sm font-bold text-white transition-all disabled:opacity-50"
                            style={{ background: isGenerating ? '#6b7280' : '#f59e0b' }}>
                            {isGenerating ? <span className="flex items-center justify-center gap-2"><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin inline-block"></span>AI 生成中...</span>
                                : <span><i className="bi bi-magic mr-2"></i>AI 生成当前章节</span>}
                        </button>
                    </div>
                </div>

                {/* Content Area */}
                <div className="flex-1 overflow-y-auto p-8">
                    <div className="max-w-3xl mx-auto">
                        <div className="mb-4 flex items-center gap-3">
                            <h3 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{active.title}</h3>
                            <span className="text-[10px] px-2 py-0.5 rounded-full" style={{ background: statusStyle[active.status].bg, color: statusStyle[active.status].text }}>
                                {statusStyle[active.status].label}
                            </span>
                        </div>
                        {active.content ? (
                            <>
                                <div className="p-6 rounded-2xl mb-6" style={{ background: 'var(--background-secondary)', border: '1px solid var(--border-primary)' }}>
                                    <p className="text-sm leading-relaxed" style={{ color: 'var(--text-primary)', lineHeight: '1.8' }}>{active.content}</p>
                                </div>
                                {active.sources.length > 0 && (
                                    <div className="p-4 rounded-xl" style={{ background: 'var(--background-tertiary)', border: '1px solid var(--border-primary)' }}>
                                        <div className="text-[10px] font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--text-muted)' }}>参考文献</div>
                                        {active.sources.map((src, i) => (
                                            <div key={i} className="flex items-center gap-2 py-1">
                                                <span className="text-xs font-mono px-2 py-0.5 rounded" style={{ background: 'var(--accent-primary)', color: '#fff' }}>[{i + 1}]</span>
                                                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{src}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </>
                        ) : (
                            <div className="text-center py-20">
                                <i className="bi bi-journal-text text-6xl mb-4" style={{ color: 'var(--text-muted)', opacity: 0.3 }}></i>
                                <h3 className="text-base font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>{active.title} — 待编写</h3>
                                <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>点击左侧按钮让 AI 根据知识库文献自动生成</p>
                                <button onClick={handleGenerate} className="px-6 py-3 bg-amber-600 hover:bg-amber-500 rounded-xl text-sm font-bold text-white transition-all">
                                    <i className="bi bi-magic mr-2"></i> AI 生成此章节
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
