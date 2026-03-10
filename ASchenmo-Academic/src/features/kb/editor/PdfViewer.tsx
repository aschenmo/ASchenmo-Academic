import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import { kbApi } from '../../../services/tauri-client';
import { useSettingsStore, type Provider } from '../../../stores/useSettingsStore';

// PDF.js worker
pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface PdfViewerProps {
    filePath: string;
    parsedMd?: string | null;
    translatedMd?: string | null;
    docId: string;
}

interface TranslationConfig {
    providerId: string;
    modelId: string;
    systemPrompt: string;
    glossary: string;
}

const DEFAULT_SYSTEM_PROMPT = `你是一名专业的学术文献翻译助手。请将用户输入翻译成中文，要求：
1. 保持段落结构、列表、编号与公式格式。
2. 优先保证术语准确性，语义不得丢失。
3. 学术风格简洁、严谨，不添加无关解释。`;

function readInitialConfig(): TranslationConfig {
    const fallback: TranslationConfig = { providerId: '', modelId: '', systemPrompt: DEFAULT_SYSTEM_PROMPT, glossary: '' };
    try {
        const raw = localStorage.getItem('pdf-translate-config');
        if (!raw) return fallback;
        const saved = JSON.parse(raw) as Partial<TranslationConfig> & { provider?: string; model?: string };
        return {
            providerId: saved.providerId || saved.provider || '',
            modelId: saved.modelId || saved.model || '',
            systemPrompt: saved.systemPrompt || DEFAULT_SYSTEM_PROMPT,
            glossary: saved.glossary || '',
        };
    } catch { return fallback; }
}

function splitChunks(text: string, maxChars = 2600): string[] {
    const paras = text.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
    if (paras.length === 0) return [text.trim()].filter(Boolean);
    const chunks: string[] = [];
    let cur = '';
    for (const p of paras) {
        if (!cur) { cur = p; continue; }
        if (cur.length + p.length + 2 <= maxChars) { cur += `\n\n${p}`; }
        else { chunks.push(cur); cur = p; }
    }
    if (cur) chunks.push(cur);
    return chunks.length > 0 ? chunks : [text.trim()].filter(Boolean);
}

function apiEndpoint(baseUrl: string): string {
    const n = baseUrl.trim().replace(/\/+$/, '');
    return n.endsWith('/chat/completions') ? n : `${n}/chat/completions`;
}

async function translateChunk(
    provider: Provider, 
    modelId: string, 
    sysPrompt: string, 
    glossary: string, 
    chunk: string, 
    idx: number, 
    total: number,
    abortSignal?: AbortSignal
): Promise<string> {
    const endpoint = apiEndpoint(provider.baseUrl);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (provider.apiKey?.trim()) headers.Authorization = `Bearer ${provider.apiKey.trim()}`;

    const glossaryPart = glossary.trim() ? `\n术语库（必须优先采用）：\n${glossary.trim()}\n` : '';
    const userMsg = [
        `请翻译以下第 ${idx + 1}/${total} 段文本，输出仅包含译文。`,
        '要求：保持原段落顺序和换行，不要省略内容。',
        glossaryPart,
        '--- 原文开始 ---', chunk, '--- 原文结束 ---',
    ].join('\n');

    const resp = await fetch(endpoint, {
        method: 'POST', 
        headers,
        signal: abortSignal,
        body: JSON.stringify({
            model: modelId,
            messages: [
                { role: 'system', content: sysPrompt || DEFAULT_SYSTEM_PROMPT },
                { role: 'user', content: userMsg },
            ],
            temperature: 0.2, max_tokens: 4096,
        }),
    });
    if (!resp.ok) { const t = await resp.text().catch(() => ''); throw new Error(`API ${resp.status}: ${t.slice(0, 200)}`); }
    const data = await resp.json() as { choices?: Array<{ message?: { content?: string } }> };
    return data?.choices?.[0]?.message?.content?.trim() || '（空结果）';
}

/* ═══════════════════════════════════════════════════════════════ */
export default function PdfViewer({ filePath, parsedMd, translatedMd, docId }: PdfViewerProps) {
    const [numPages, setNumPages] = useState(0);
    const [currentPage, setCurrentPage] = useState(1);
    const [scale, setScale] = useState(1.4); // Default 140%
    const [showParsed, setShowParsed] = useState(false);
    const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);

    /* ── Translation ── */
    const [showTranslate, setShowTranslate] = useState(true); // Default Side-by-Side
    const [translating, setTranslating] = useState(false);
    const [selectedText, setSelectedText] = useState('');
    const [translatedText, setTranslatedText] = useState(translatedMd || '');
    const [translationProgress, setTranslationProgress] = useState(0);
    const [translationError, setTranslationError] = useState<string | null>(null);
    const [showSettings, setShowSettings] = useState(false);
    const [config, setConfig] = useState<TranslationConfig>(readInitialConfig);
    const abortControllerRef = useRef<AbortController | null>(null);

    /* ── Store ── */
    const providers = useSettingsStore(s => s.providers);
    const defaultTranslateModel = useSettingsStore(s => s.defaultModels.translate);
    const loadSettings = useSettingsStore(s => s.loadAll);

    /* ── Scrolling ── */
    const pdfScrollRef = useRef<HTMLDivElement>(null);
    const transScrollRef = useRef<HTMLDivElement>(null);
    const [hoverArea, setHoverArea] = useState<'pdf' | 'trans' | 'divider' | null>(null);
    const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());

    /* ── Derived ── */
    const availableProviders = useMemo(() =>
        providers.filter(p => p.enabled && p.apiKey?.trim() && p.models?.length > 0).map(p => ({
            id: p.id, name: p.name || p.id,
            models: (p.models || []).filter(m => (m.enabled !== false) && (m.type === 'chat')).map(m => ({ id: m.id, label: m.name || m.id })),
        })).filter(p => p.models.length > 0)
        , [providers]);

    const currentModels = useMemo(() =>
        availableProviders.find(p => p.id === config.providerId)?.models || []
        , [availableProviders, config.providerId]);

    const currentProvider = useMemo(() =>
        providers.find(p => p.id === config.providerId) || null
        , [providers, config.providerId]);

    /* ── Ensure settings loaded ── */
    useEffect(() => { loadSettings(); }, [loadSettings]);

    /* ── Sync Translated text when document changes ── */
    useEffect(() => {
        if (translatedMd) setTranslatedText(translatedMd);
    }, [translatedMd]);

    /* ── Auto-select provider/model ── */
    useEffect(() => {
        if (availableProviders.length === 0) return;
        setConfig(prev => {
            let pid = prev.providerId;
            let mid = prev.modelId;
            const prov = availableProviders.find(p => p.id === pid);
            const hasModel = prov?.models.some(m => m.id === mid);
            if (!prov || !hasModel) {
                const fb = defaultTranslateModel
                    ? availableProviders.find(p => p.models.some(m => m.id === defaultTranslateModel))
                    : undefined;
                if (fb) { pid = fb.id; mid = defaultTranslateModel; }
                else { pid = availableProviders[0].id; mid = availableProviders[0].models[0]?.id || ''; }
            } else if (!mid && prov.models.length > 0) { mid = prov.models[0].id; }
            if (pid === prev.providerId && mid === prev.modelId) return prev;
            return { ...prev, providerId: pid, modelId: mid };
        });
    }, [availableProviders, defaultTranslateModel]);

    /* ── Persist config ── */
    useEffect(() => { localStorage.setItem('pdf-translate-config', JSON.stringify(config)); }, [config]);

    /* ── Load PDF ── */
    useEffect(() => {
        let cancelled = false;
        let url: string | null = null;
        setPdfBlobUrl(null); setLoadError(null); setNumPages(0); setCurrentPage(1);
        (async () => {
            try {
                const bytes = await kbApi.readFileBytes(filePath);
                if (cancelled) return;
                const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
                url = URL.createObjectURL(blob);
                setPdfBlobUrl(url);
            } catch (err) { if (!cancelled) setLoadError(String(err)); }
        })();
        return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
    }, [filePath]);

    const onDocLoadSuccess = useCallback(({ numPages: n }: { numPages: number }) => setNumPages(n), []);

    /* ── IntersectionObserver ── */
    useEffect(() => {
        if (numPages === 0) return;
        const obs = new IntersectionObserver(entries => {
            for (const e of entries) { if (e.isIntersecting) { const p = Number(e.target.getAttribute('data-page')); if (p) setCurrentPage(p); } }
        }, { root: pdfScrollRef.current, threshold: 0.5 });
        const t = setTimeout(() => { pageRefs.current.forEach(el => obs.observe(el)); }, 500);
        return () => { clearTimeout(t); obs.disconnect(); };
    }, [numPages]);

    const jumpToPage = useCallback((p: number) => { pageRefs.current.get(p)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, []);

    const handleTextSel = useCallback(() => { const s = window.getSelection()?.toString().trim(); if (s && s.length > 5) setSelectedText(s); }, []);

    /* ── Sync Scrolling ── */
    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
        if (hoverArea !== 'divider') return;
        
        const source = e.currentTarget;
        const target = source === pdfScrollRef.current ? transScrollRef.current : pdfScrollRef.current;
        
        if (target) {
            const ratio = source.scrollTop / (source.scrollHeight - source.clientHeight);
            target.scrollTop = ratio * (target.scrollHeight - target.clientHeight);
        }
    }, [hoverArea]);

    /* ── Translate ── */
    const stopTranslation = useCallback(() => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
            setTranslating(false);
            setTranslationError('用户取消了翻译');
        }
    }, []);

    const handleTranslate = useCallback(async () => {
        const selText = selectedText.trim();
        const fullText = (parsedMd || '').trim();
        const text = selText || fullText;
        if (!text) { setTranslationError('暂无可翻译文本，请先等待文档解析完成'); return; }
        if (!currentProvider) { setTranslationError('请先选择翻译平台'); return; }
        if (!config.modelId) { setTranslationError('请先选择翻译模型'); return; }

        setTranslating(true); setTranslationError(null); setTranslatedText(''); setTranslationProgress(0);
        abortControllerRef.current = new AbortController();

        try {
            const chunks = splitChunks(text);
            const outputs: string[] = [];
            for (let i = 0; i < chunks.length; i++) {
                const result = await translateChunk(
                    currentProvider, 
                    config.modelId, 
                    config.systemPrompt, 
                    config.glossary, 
                    chunks[i], 
                    i, 
                    chunks.length,
                    abortControllerRef.current.signal
                );
                outputs.push(result);
                const combined = outputs.join('\n\n');
                setTranslatedText(combined);
                setTranslationProgress(Math.max(1, Math.round(((i + 1) / chunks.length) * 100)));
            }

            // PERSIST to DB after full translation
            if (!selText && outputs.length > 0) {
                await kbApi.updateTranslatedMd(docId, outputs.join('\n\n'));
            }
        } catch (err: any) {
            if (err.name === 'AbortError') return;
            setTranslationError(String(err));
        } finally {
            setTranslating(false);
            abortControllerRef.current = null;
        }
    }, [selectedText, parsedMd, currentProvider, config, docId]);

    const pageNumbers = useMemo(() => Array.from({ length: numPages }, (_, i) => i + 1), [numPages]);

    /* ── Header Portals ── */
    const headerControls = useMemo(() => {
        const pageEl = document.getElementById('pdf-page-controls');
        const zoomEl = document.getElementById('pdf-zoom-controls');
        const modelEl = document.getElementById('pdf-model-controls');

        return {
            pages: pageEl ? createPortal(<>
                <button onClick={() => jumpToPage(Math.max(1, currentPage - 1))} disabled={currentPage <= 1} className="pdf-mini-btn">
                    <i className="bi bi-chevron-left" />
                </button>
                <div className="pdf-page-badge">{currentPage} / {numPages || '?'}</div>
                <button onClick={() => jumpToPage(Math.min(numPages, currentPage + 1))} disabled={currentPage >= numPages} className="pdf-mini-btn">
                    <i className="bi bi-chevron-right" />
                </button>
            </>, pageEl) : null,
            zoom: zoomEl ? createPortal(<>
                <button onClick={() => setScale(s => Math.max(0.5, s - 0.1))} className="pdf-mini-btn"><i className="bi bi-dash" /></button>
                <div className="pdf-zoom-badge">{Math.round(scale * 100)}%</div>
                <button onClick={() => setScale(s => Math.min(3, s + 0.1))} className="pdf-mini-btn"><i className="bi bi-plus" /></button>
            </>, zoomEl) : null,
            models: modelEl ? createPortal(<>
                <select className="pdf-mini-select"
                    value={config.providerId}
                    onChange={e => {
                        const pid = e.target.value;
                        const models = availableProviders.find(p => p.id === pid)?.models || [];
                        setConfig(prev => ({ ...prev, providerId: pid, modelId: models[0]?.id || '' }));
                    }}>
                    <option value="">平台...</option>
                    {availableProviders.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <select className="pdf-mini-select"
                    value={config.modelId}
                    onChange={e => setConfig(prev => ({ ...prev, modelId: e.target.value }))}>
                    <option value="">模型...</option>
                    {currentModels.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
            </>, modelEl) : null,
        };
    }, [currentPage, numPages, scale, jumpToPage, config, availableProviders, currentModels]);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            {headerControls.pages}
            {headerControls.zoom}
            {headerControls.models}

            {/* ── Content area ── */}
            <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
                {/* LEFT: PDF rendering */}
                <div 
                    ref={pdfScrollRef} 
                    onMouseUp={handleTextSel}
                    onMouseEnter={() => setHoverArea('pdf')}
                    onScroll={handleScroll}
                    style={{
                        flex: (showParsed || showTranslate) ? 1 : 'auto',
                        width: (showParsed || showTranslate) ? undefined : '100%',
                        overflow: hoverArea === 'pdf' || hoverArea === 'divider' ? 'auto' : 'hidden', 
                        padding: '16px 8px', background: '#525659',
                    }}
                >
                    {loadError ? (
                        <div style={{ color: '#ef4444', textAlign: 'center', padding: 40 }}>
                            <i className="bi bi-exclamation-triangle" style={{ fontSize: 32, display: 'block', marginBottom: 8 }} />
                            PDF 读取失败<div style={{ marginTop: 8, fontSize: 12, opacity: 0.8 }}>{loadError}</div>
                        </div>
                    ) : (
                        <Document file={pdfBlobUrl || undefined} onLoadSuccess={onDocLoadSuccess}
                            loading={<div className="pdf-loading-overlay"><div className="pdf-loading-spinner" /></div>}
                        >
                            {pageNumbers.map(pn => (
                                <div key={pn} data-page={pn} ref={el => { if (el) pageRefs.current.set(pn, el); }}
                                    style={{ marginBottom: 12, display: 'flex', justifyContent: 'center' }}>
                                    <Page pageNumber={pn} scale={scale} renderTextLayer={true} renderAnnotationLayer={true} />
                                </div>
                            ))}
                        </Document>
                    )}
                </div>

                {/* ── Intelligent Divider ── */}
                {(showParsed || showTranslate) && (
                    <div 
                        className={`pdf-smart-divider ${hoverArea === 'divider' ? 'active' : ''}`}
                        onMouseEnter={() => setHoverArea('divider')}
                        onMouseLeave={() => setHoverArea(null)}
                    >
                        <div className="pdf-divider-line" />
                        <div className="pdf-divider-handle">
                            <i className="bi bi-grip-vertical" />
                        </div>
                    </div>
                )}

                {/* ── RIGHT: Translation/Parsed panel ── */}
                <div 
                    className="pdf-side-panel"
                    ref={transScrollRef}
                    onMouseEnter={() => setHoverArea('trans')}
                    onScroll={handleScroll}
                    style={{
                        display: (showParsed || showTranslate) ? 'flex' : 'none',
                        overflowY: hoverArea === 'trans' || hoverArea === 'divider' ? 'auto' : 'hidden',
                    }}
                >
                    <div className="pdf-translate-content">
                        <div className="pdf-side-header">
                            <div style={{ display: 'flex', gap: 6 }}>
                                <button className={`pdf-tab-btn ${showTranslate ? 'active' : ''}`} onClick={() => { setShowTranslate(true); setShowParsed(false); }}>
                                    <i className="bi bi-translate" /> 译文对照
                                </button>
                                <button className={`pdf-tab-btn ${showParsed ? 'active' : ''}`} onClick={() => { setShowParsed(true); setShowTranslate(false); }}>
                                    <i className="bi bi-magic" /> 原文解析
                                </button>
                            </div>
                            
                            <div style={{ display: 'flex', gap: 4 }}>
                                <button className="pdf-action-btn" onClick={() => translating ? stopTranslation() : void handleTranslate()}>
                                    {translating ? <><i className="bi bi-stop-circle-fill pulse" /> 终止</> : <><i className="bi bi-play-circle" /> {selectedText ? '翻译选中' : '翻译全文'}</>}
                                </button>
                                <button className="pdf-action-icon-btn" onClick={() => setShowSettings(!showSettings)} title="翻译设置">
                                    <i className="bi bi-sliders2-vertical" />
                                </button>
                            </div>
                        </div>

                        {translationProgress > 0 && (
                            <div className="pdf-mini-progress">
                                <div className="pdf-mini-progress-fill" style={{ width: `${translationProgress}%` }} />
                            </div>
                        )}

                        {translationError && (
                            <div className="pdf-translate-error-inline">
                                <i className="bi bi-info-circle-fill" /> {translationError}
                            </div>
                        )}

                        {showSettings && (
                            <div className="pdf-mini-settings">
                                <textarea placeholder="自定义翻译提示词..." value={config.systemPrompt} onChange={e => setConfig(prev => ({ ...prev, systemPrompt: e.target.value }))} />
                                <textarea placeholder="术语库：Key=Value" value={config.glossary} onChange={e => setConfig(prev => ({ ...prev, glossary: e.target.value }))} />
                            </div>
                        )}

                        <div className="pdf-translated-text">
                            {showTranslate ? (
                                translatedText || <div className="pdf-placeholder">{translatedMd ? '' : '点击上方“翻译全文”或选中文本'}</div>
                            ) : (
                                parsedMd || <div className="pdf-placeholder">暂无解析内容</div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
