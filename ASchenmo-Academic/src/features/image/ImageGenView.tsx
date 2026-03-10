/**
 * ImageGenView — Academic image generation lab matching the demo.
 * Left: dual-prompt input (CN → EN), aspect ratio, count, generate button
 * Right: preview area with 3 states (empty/loading/result)
 */
import { useEffect, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';

const ratios = [
    { value: '16:9', label: '16:9 (壁纸/PPT)' },
    { value: '9:16', label: '9:16 (竖屏/短视频)' },
    { value: '1:1', label: '1:1 (正方形)' },
    { value: '4:3', label: '4:3 (桌面/幻灯)' },
    { value: '3:4', label: '3:4 (竖屏文档)' },
    { value: '3:2', label: '3:2 (照片经典)' },
    { value: '2:3', label: '2:3 (摄影/海报)' },
    { value: '21:9', label: '21:9 (超宽屏)' },
];

export default function ImageGenView() {
    const { consumeModuleIntentHint, addNotification } = useAppStore();
    const [promptCn, setPromptCn] = useState('');
    const [promptEn, setPromptEn] = useState('');
    const [ratio, setRatio] = useState('16:9');
    const [count, setCount] = useState(1);
    const [state, setState] = useState<'empty' | 'loading' | 'result'>('empty');

    useEffect(() => {
        const hint = consumeModuleIntentHint('image');
        if (hint) {
            addNotification({ type: 'info', title: hint.title, message: hint.message });
        }
    }, [consumeModuleIntentHint, addNotification]);

    const handleTranslate = () => {
        if (!promptCn.trim()) return;
        // Simulate translation — will be replaced by LLM call
        setPromptEn(`A scientifically accurate illustration of: ${promptCn}. Academic style, high resolution, detailed, professional, suitable for publication.`);
    };

    const handleGenerate = () => {
        if (!promptEn.trim()) {
            if (promptCn.trim()) handleTranslate();
            return;
        }
        setState('loading');
        // Simulate generation
        setTimeout(() => {
            setState('result');
        }, 3000);
    };

    return (
        <div className="flex h-full" style={{ background: 'var(--background-primary)' }}>
            {/* Controls */}
            <div className="w-96 shrink-0 flex flex-col" style={{ borderRight: '1px solid var(--border-primary)', background: 'var(--glass-bg)' }}>
                <div className="p-8 space-y-8 flex-1 overflow-y-auto">
                    {/* Title */}
                    <div className="space-y-4">
                        <h2 className="text-xl font-black tracking-tight flex items-center gap-3" style={{ color: 'var(--text-primary)' }}>
                            <i className="bi bi-palette2" style={{ color: 'var(--primary-500)' }}></i> 学术图像实验室
                        </h2>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-tertiary)' }}>
                            基于 DALL-E 3 / SDXL 核心，为您的研究生成精准的流程图、插图与概念视觉报告。
                        </p>
                    </div>

                    {/* Dual Prompt */}
                    <div className="space-y-4">
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <label className="text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>中文创意描述</label>
                                <button onClick={handleTranslate}
                                    className="text-[10px] font-bold flex items-center gap-1 group transition-colors cursor-pointer"
                                    style={{ color: 'var(--primary-500)' }}>
                                    <i className="bi bi-translate transition-transform group-hover:rotate-12"></i>
                                    翻译并优化
                                </button>
                            </div>
                            <textarea rows={3} value={promptCn} onChange={(e) => setPromptCn(e.target.value)}
                                className="w-full rounded-2xl p-4 text-sm resize-none" placeholder="输入中文描述..." />
                        </div>
                        <div className="space-y-3">
                            <label className="text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>
                                ENGLISH OPTIMIZED PROMPT
                            </label>
                            <textarea rows={4} value={promptEn} onChange={(e) => setPromptEn(e.target.value)}
                                className="w-full rounded-2xl p-4 text-sm font-mono resize-none"
                                style={{ color: 'var(--primary-500)' }}
                                placeholder="Final English prompt for AI generation..." />
                        </div>
                    </div>

                    {/* Parameters */}
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <label className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-tertiary)' }}>纵横比</label>
                            <select value={ratio} onChange={(e) => setRatio(e.target.value)}
                                className="w-full rounded-xl px-4 py-2.5 text-xs">
                                {ratios.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                            </select>
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-tertiary)' }}>生成张数</label>
                            <select value={count} onChange={(e) => setCount(Number(e.target.value))}
                                className="w-full rounded-xl px-4 py-2.5 text-xs">
                                {[1, 2, 4].map((c) => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </div>
                    </div>

                    {/* Generate Button */}
                    <button onClick={handleGenerate}
                        className="w-full rounded-2xl py-4 font-black text-sm uppercase tracking-widest shadow-xl text-white hover-lift transition-all cursor-pointer"
                        style={{ background: 'var(--primary-500)' }}>
                        开始魔法般生成
                    </button>
                </div>
            </div>

            {/* Preview */}
            <div className="flex-1 flex items-center justify-center p-12 relative overflow-hidden"
                style={{ background: 'var(--background-primary)' }}>
                {/* Dot grid background */}
                <div className="absolute inset-0 opacity-10 pointer-events-none"
                    style={{ backgroundImage: 'radial-gradient(circle at center, var(--primary-500) 1px, transparent 1px)', backgroundSize: '32px 32px' }}>
                </div>

                <div className="relative group max-w-4xl w-full h-full flex flex-col items-center justify-center gap-8 z-10">
                    {state === 'empty' && (
                        <div className="text-center">
                            <div className="w-32 h-32 rounded-full flex items-center justify-center mx-auto mb-6"
                                style={{ border: '1px solid var(--border-primary)', background: 'var(--glass-bg-secondary)' }}>
                                <i className="bi bi-magic text-4xl animate-pulse" style={{ color: 'var(--text-tertiary)' }}></i>
                            </div>
                            <p className="text-sm italic font-mono uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>
                                Waiting for creation...
                            </p>
                        </div>
                    )}

                    {state === 'loading' && (
                        <div className="text-center space-y-6">
                            <div className="relative w-24 h-24 mx-auto">
                                <div className="absolute inset-0 rounded-full animate-spin"
                                    style={{ border: '2px solid transparent', borderTopColor: 'var(--primary-500)', borderRightColor: 'rgba(59,73,146,0.2)' }}></div>
                                <div className="absolute inset-4 rounded-full animate-spin"
                                    style={{ border: '2px solid transparent', borderBottomColor: 'var(--primary-500)', borderLeftColor: 'rgba(59,73,146,0.1)', animationDuration: '2s' }}></div>
                            </div>
                            <div className="space-y-2">
                                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>正在构思视觉方案...</p>
                                <p className="text-[10px] uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>Estimated 15-20 seconds</p>
                            </div>
                        </div>
                    )}

                    {state === 'result' && (
                        <>
                            <div className="glass-panel p-2 rounded-3xl overflow-hidden shadow-2xl relative">
                                <div className="w-[600px] h-[340px] rounded-2xl flex items-center justify-center"
                                    style={{ background: 'linear-gradient(135deg, rgba(59,73,146,0.3), rgba(0,130,128,0.2))', border: '1px solid var(--glass-border)' }}>
                                    <div className="text-center">
                                        <i className="bi bi-image text-6xl mb-4" style={{ color: 'var(--primary-500)' }}></i>
                                        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>AI 生成的图像将显示在此处</p>
                                        <p className="text-[10px] mt-2" style={{ color: 'var(--text-tertiary)' }}>实际版本将通过 DALL-E 3 / SDXL API 生成</p>
                                    </div>
                                </div>
                                {/* Hover actions */}
                                <div className="absolute bottom-6 right-6 flex gap-3 opacity-0 group-hover:opacity-100 transition-all">
                                    <button className="w-12 h-12 rounded-2xl flex items-center justify-center text-white transition-all cursor-pointer"
                                        style={{ background: 'rgba(255,255,255,0.1)', backdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,0.2)' }}>
                                        <i className="bi bi-download text-xl"></i>
                                    </button>
                                    <button className="w-12 h-12 rounded-2xl flex items-center justify-center text-white transition-all cursor-pointer"
                                        style={{ background: 'rgba(255,255,255,0.1)', backdropFilter: 'blur(12px)', border: '1px solid rgba(255,255,255,0.2)' }}>
                                        <i className="bi bi-share text-xl"></i>
                                    </button>
                                </div>
                            </div>
                            <div className="flex items-center gap-6 opacity-50">
                                <div className="flex items-center gap-2 text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
                                    <i className="bi bi-aspect-ratio"></i> {ratio}
                                </div>
                                <div className="flex items-center gap-2 text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
                                    <i className="bi bi-cpu"></i> DALL-E 3 EXTREME
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
