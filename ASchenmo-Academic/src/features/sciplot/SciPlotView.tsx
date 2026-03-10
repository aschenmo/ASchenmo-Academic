import React, { useState } from 'react';
import Plot from 'react-plotly.js';
import { sciplotApi, type PlotExecutionResult } from '../../services/tauri-client';
import { useAppStore } from '../../stores/useAppStore';

const ORCHESTRATOR_BACKEND_URL = (
    import.meta.env.VITE_ORCHESTRATOR_BACKEND_URL as string | undefined
) || 'http://127.0.0.1:5000';

const SciPlotView: React.FC = () => {
    const [prompt, setPrompt] = useState('');
    const [code, setCode] = useState('');
    const [result, setResult] = useState<PlotExecutionResult | null>(null);
    const [loading, setLoading] = useState(false);
    const [generating, setGenerating] = useState(false);
    const { addNotification } = useAppStore();

    /** AI: Generate Plotly code from natural language prompt */
    const handleGenerate = async () => {
        if (!prompt.trim()) return;
        setGenerating(true);
        try {
            const res = await fetch(`${ORCHESTRATOR_BACKEND_URL}/sciplot/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: prompt.trim() }),
            });
            if (!res.ok) throw new Error(`Server returned ${res.status}`);
            const data = await res.json();
            if (data.success && data.code) {
                setCode(data.code);
                addNotification({ type: 'success', title: '代码已生成', message: '可点击"运行绘图"按钮预览图表' });
            } else {
                addNotification({ type: 'error', title: '生成失败', message: data.error || '未知错误' });
            }
        } catch (err) {
            addNotification({ type: 'error', title: 'AI 生成失败', message: String(err) });
        } finally {
            setGenerating(false);
        }
    };

    /** Execute the current code in the sandbox */
    const handleExecute = async () => {
        if (!code.trim()) return;
        setLoading(true);
        try {
            const res = await sciplotApi.executePlot(code, prompt);
            setResult(res);
            if (!res.success) {
                addNotification({
                    type: 'error',
                    title: '绘图失败',
                    message: res.stderr || '未知错误'
                });
            }
        } catch (err) {
            addNotification({
                type: 'error',
                title: '执行错误',
                message: String(err)
            });
        } finally {
            setLoading(false);
        }
    };

    /** Generate + immediately execute */
    const handleGenerateAndRun = async () => {
        if (!prompt.trim()) return;
        setGenerating(true);
        try {
            const res = await fetch(`${ORCHESTRATOR_BACKEND_URL}/sciplot/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: prompt.trim() }),
            });
            if (!res.ok) throw new Error(`Server returned ${res.status}`);
            const data = await res.json();
            if (data.success && data.code) {
                setCode(data.code);
                setGenerating(false);
                // Auto-execute
                setLoading(true);
                try {
                    const execRes = await sciplotApi.executePlot(data.code, prompt);
                    setResult(execRes);
                    if (!execRes.success) {
                        addNotification({ type: 'error', title: '绘图失败', message: execRes.stderr || '未知错误' });
                    }
                } finally {
                    setLoading(false);
                }
            } else {
                addNotification({ type: 'error', title: '生成失败', message: data.error || '未知错误' });
            }
        } catch (err) {
            addNotification({ type: 'error', title: 'AI 生成失败', message: String(err) });
        } finally {
            setGenerating(false);
        }
    };

    return (
        <div className="flex flex-col h-full bg-[var(--bg-primary)] p-6 overflow-auto">
            <div className="max-w-6xl mx-auto w-full space-y-6">
                <header className="flex items-center justify-between mb-2">
                    <div>
                        <h1 className="text-2xl font-bold flex items-center gap-2">
                            <i className="bi bi-graph-up-arrow text-[var(--primary-500)]" />
                            SciPlotAgent <span className="text-xs font-normal opacity-50">v2.0</span>
                        </h1>
                        <p className="text-sm text-[var(--text-tertiary)]">AI 驱动的科研绘图专家 · NL→Plotly 代码生成 · 安全沙箱执行</p>
                    </div>
                </header>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-[700px]">
                    {/* Left: Input & Code */}
                    <div className="flex flex-col gap-4">
                        <section className="glass-panel p-4 flex flex-col gap-3">
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-bold uppercase tracking-wider opacity-60">绘图说明 / Prompt</h3>
                            </div>
                            <textarea
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                placeholder="描述你想画的图表，例如：'绘制 y=sin(x) 在 0 到 2π 之间的波形图'..."
                                className="w-full h-24 bg-black/20 border border-[var(--border-color)] rounded-xl p-3 text-sm focus:border-[var(--primary-500)] outline-none transition-all resize-none"
                                onKeyDown={(e) => { if (e.ctrlKey && e.key === 'Enter') handleGenerateAndRun(); }}
                            />
                            <div className="flex gap-2">
                                <button
                                    onClick={handleGenerate}
                                    disabled={generating || !prompt.trim()}
                                    className="flex-1 px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                                    style={{ background: 'var(--accent-primary)', color: 'white' }}
                                >
                                    {generating ? <i className="bi bi-arrow-repeat spin" /> : <i className="bi bi-magic" />}
                                    AI 生成代码
                                </button>
                                <button
                                    onClick={handleGenerateAndRun}
                                    disabled={generating || loading || !prompt.trim()}
                                    className="flex-1 px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                                    style={{ background: 'linear-gradient(135deg, var(--accent-primary), var(--primary-500))', color: 'white' }}
                                >
                                    {(generating || loading) ? <i className="bi bi-arrow-repeat spin" /> : <i className="bi bi-lightning-charge-fill" />}
                                    生成并运行
                                </button>
                            </div>
                        </section>

                        <section className="glass-panel p-4 flex-1 flex flex-col gap-3 overflow-hidden">
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-bold uppercase tracking-wider opacity-60">Python 代码 (Secured)</h3>
                                <div className="flex gap-2">
                                    <button
                                        onClick={handleExecute}
                                        disabled={loading || !code.trim()}
                                        className="px-4 py-1.5 rounded-lg bg-[var(--primary-500)] text-white text-xs font-bold hover:bg-[var(--primary-600)] disabled:opacity-50 transition-all flex items-center gap-2 cursor-pointer"
                                    >
                                        {loading ? <i className="bi bi-arrow-repeat spin" /> : <i className="bi bi-play-fill" />}
                                        运行绘图
                                    </button>
                                </div>
                            </div>
                            <textarea
                                value={code}
                                onChange={(e) => setCode(e.target.value)}
                                placeholder={"# 在此处输入代码或由 AI 生成...\n# 使用 fig = go.Figure(...) 定义图像\n# Ctrl+Enter 从 Prompt 一键生成并运行"}
                                className="flex-1 w-full bg-black/40 font-mono text-sm border border-[var(--border-color)] rounded-xl p-4 focus:border-[var(--primary-500)] outline-none transition-all resize-none text-emerald-400"
                            />
                        </section>
                    </div>

                    {/* Right: Preview */}
                    <div className="flex flex-col gap-4">
                        <section className="glass-panel p-4 flex-1 flex flex-col overflow-hidden relative premium-glow">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-sm font-bold uppercase tracking-wider opacity-60">输出预览 / Preview</h3>
                                {result && result.success && (
                                    <Badge text={result.plot_type === 'plotly' ? "Interactive" : "Static"} color={result.plot_type === 'plotly' ? "#3b82f6" : "#f59e0b"} />
                                )}
                            </div>

                            <div className="flex-1 rounded-xl bg-black/10 border border-[var(--border-color)] flex items-center justify-center overflow-hidden">
                                {(loading || generating) ? (
                                    <div className="flex flex-col items-center gap-4">
                                        <div className="relative w-16 h-16">
                                            <div className="absolute inset-0 border-4 border-[var(--primary-500)]/20 rounded-full" />
                                            <div className="absolute inset-0 border-4 border-t-[var(--primary-500)] rounded-full animate-spin" />
                                        </div>
                                        <p className="text-sm animate-pulse">
                                            {generating ? 'AI 正在生成代码...' : '沙箱执行中...'}
                                        </p>
                                    </div>
                                ) : result ? (
                                    result.success ? (
                                        result.plot_type === 'plotly' ? (
                                            <Plot
                                                data={result.plot_data.data}
                                                layout={{
                                                    ...result.plot_data.layout,
                                                    autosize: true,
                                                    paper_bgcolor: 'transparent',
                                                    plot_bgcolor: 'transparent',
                                                    font: { color: 'rgba(255,255,255,0.7)' },
                                                }}
                                                useResizeHandler
                                                className="w-full h-full"
                                                config={{ responsive: true, displaylogo: false }}
                                            />
                                        ) : (
                                            <img
                                                src={`data:image/png;base64,${result.plot_data}`}
                                                alt="Matplotlib Chart"
                                                className="max-w-full max-h-full object-contain"
                                            />
                                        )
                                    ) : (
                                        <div className="p-6 text-red-400 font-mono text-xs overflow-auto max-h-full w-full">
                                            <p className="font-bold mb-2">执行错误:</p>
                                            <pre className="whitespace-pre-wrap">{result.stderr}</pre>
                                        </div>
                                    )
                                ) : (
                                    <div className="text-center opacity-30">
                                        <i className="bi bi-image text-6xl mb-4 block" />
                                        <p>输入 Prompt 后点击「生成并运行」</p>
                                        <p className="text-xs mt-1">支持 Plotly 交互式图表 / Matplotlib 静态图</p>
                                    </div>
                                )}
                            </div>

                            {result?.stdout && (
                                <div className="mt-4 p-3 bg-black/40 rounded-lg border border-[var(--border-color)] overflow-auto max-h-32">
                                    <h4 className="text-[10px] font-bold opacity-40 mb-1 uppercase">Terminal Output</h4>
                                    <pre className="text-xs font-mono text-gray-300">{result.stdout}</pre>
                                </div>
                            )}
                        </section>
                    </div>
                </div>
            </div>
        </div>
    );
};

// Simplified Badge component local to this file
const Badge: React.FC<{ text: string, color: string }> = ({ text, color }) => (
    <span className="px-2 py-0.5 rounded text-[10px] font-bold text-white uppercase" style={{ backgroundColor: color }}>
        {text}
    </span>
);

export default SciPlotView;
