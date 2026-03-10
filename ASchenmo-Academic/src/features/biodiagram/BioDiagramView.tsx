import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { convertFileSrc } from '@tauri-apps/api/core';
import { svgToDrawioXml } from './utils/drawio-utils';
import { createDrawioBridge } from './utils/drawio-bridge';
import { tauriClient, type KBDocumentDTO, type BioDiagramGenerationResult } from '../../services/tauri-client';
import './BioDiagramView.css';

interface BioIcon {
    uuid: string;
    name: string;
    category: string;
    file_path: string;
}

type IframeStatus = 'loading' | 'ready' | 'error';

const BioDiagramView: React.FC = () => {
    const [searchQuery, setSearchQuery] = useState('');
    const [icons, setIcons] = useState<BioIcon[]>([]);
    const [loading, setLoading] = useState(false);
    const [generating, setGenerating] = useState(false);
    const [prompt, setPrompt] = useState('');
    const [referenceText, setReferenceText] = useState('');
    const [selectedDocId, setSelectedDocId] = useState('');
    const [documents, setDocuments] = useState<KBDocumentDTO[]>([]);
    const [lastResult, setLastResult] = useState<BioDiagramGenerationResult | null>(null);
    const [iframeStatus, setIframeStatus] = useState<IframeStatus>('loading');
    const [iframeErrorMsg, setIframeErrorMsg] = useState('');
    const [savedXml, setSavedXml] = useState<string | null>(null);
    const [exportedSvg, setExportedSvg] = useState<string | null>(null);
    const drawioSrc = '/drawio/index.html?embed=1&proto=json&spin=1&ui=min';
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const iframeLoadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Create the Draw.io bridge
    const bridge = useMemo(() => createDrawioBridge(iframeRef, {
        onInit: () => {
            console.info('[BioDiagram] Bridge: editor initialized');
            setIframeStatus('ready');
            if (iframeLoadTimer.current) clearTimeout(iframeLoadTimer.current);
        },
        onSave: (xml: string) => {
            console.info('[BioDiagram] Bridge: diagram saved');
            setSavedXml(xml);
        },
        onExport: (data: string, format: string) => {
            console.info('[BioDiagram] Bridge: export received, format:', format);
            if (format === 'svg') {
                setExportedSvg(data);
            } else if (format === 'xml') {
                setSavedXml(data);
            }
        },
        onAutoSave: (xml: string) => {
            setSavedXml(xml);
        },
        onExit: () => {
            console.info('[BioDiagram] Bridge: exit requested');
        },
    }), []);

    useEffect(() => {
        handleSearch('');
        loadDocuments();
        return () => {
            if (iframeLoadTimer.current) clearTimeout(iframeLoadTimer.current);
        };
    }, []);

    // Set a timeout to detect if iframe takes too long to load
    useEffect(() => {
        if (iframeStatus === 'loading') {
            iframeLoadTimer.current = setTimeout(() => {
                if (iframeStatus === 'loading') {
                    console.warn('[BioDiagram] iframe load timed out after 15s');
                    setIframeStatus('error');
                    setIframeErrorMsg('Draw.io 编辑器加载超时（15秒），请检查 /drawio/ 资源是否可用');
                }
            }, 15000);
        }
        return () => {
            if (iframeLoadTimer.current) clearTimeout(iframeLoadTimer.current);
        };
    }, [iframeStatus]);

    // Listen for Draw.io messages via the bridge
    useEffect(() => {
        const handler = (event: MessageEvent) => bridge.handleMessage(event);
        window.addEventListener('message', handler);
        return () => window.removeEventListener('message', handler);
    }, [bridge]);

    const loadDocuments = async () => {
        try {
            const docs = await tauriClient.kb.listDocuments();
            setDocuments(docs);
        } catch (err) {
            console.error('Failed to load KB documents:', err);
        }
    };

    const handleSearch = async (query: string) => {
        setLoading(true);
        try {
            const resp: any = await invoke('bio_icons_search', { query, limit: 100 });
            if (resp.status === 'success') {
                setIcons(resp.data);
            }
        } catch (err) {
            console.error('Failed to search icons:', err);
        } finally {
            setLoading(false);
        }
    };

    const insertIcon = async (icon: BioIcon) => {
        try {
            const svgContent: string = await invoke('tauri_plugin_fs_read_text', {
                path: icon.file_path
            });
            const xml = svgToDrawioXml(svgContent);
            bridge.importXml(xml);
        } catch (err) {
            console.error('Failed to insert icon:', err);
        }
    };

    const handleAiGenerate = async () => {
        if (!prompt.trim()) return;
        setGenerating(true);
        try {
            const result = await tauriClient.biodiagram.generateFromDoc(
                prompt.trim(),
                selectedDocId || undefined,
                referenceText.trim() || undefined,
            );
            setLastResult(result);
            bridge.loadXml(result.mxgraph_xml);
        } catch (err) {
            console.error('Failed to generate biodiagram:', err);
            alert('AI 生成机制图失败，请检查后端侧车或重试');
        } finally {
            setGenerating(false);
        }
    };

    const handleExportPng = () => {
        bridge.requestExport('png');
    };

    /** Download saved XML as file */
    const handleDownloadXml = () => {
        const xml = savedXml;
        if (!xml) {
            bridge.requestExport('xml');
            return;
        }
        const blob = new Blob([xml], { type: 'application/xml' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `biodiagram_${Date.now()}.drawio`;
        a.click();
        URL.revokeObjectURL(url);
    };

    /** Download SVG export */
    const handleDownloadSvg = useCallback(() => {
        if (exportedSvg) {
            // SVG data is base64 encoded from draw.io export
            const blob = new Blob([atob(exportedSvg)], { type: 'image/svg+xml' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `biodiagram_${Date.now()}.svg`;
            a.click();
            URL.revokeObjectURL(url);
            setExportedSvg(null);
        } else {
            bridge.requestExport('svg');
        }
    }, [exportedSvg, bridge]);

    const handleIframeLoad = useCallback(() => {
        console.info('[BioDiagram] iframe onLoad fired');
        if (iframeLoadTimer.current) clearTimeout(iframeLoadTimer.current);
    }, []);

    const handleIframeError = useCallback(() => {
        console.error('[BioDiagram] iframe onError fired');
        setIframeStatus('error');
        setIframeErrorMsg('Draw.io 编辑器加载失败。可能是资源文件缺失或端口冲突所致。');
    }, []);

    const handleRetryIframe = () => {
        setIframeStatus('loading');
        setIframeErrorMsg('');
        if (iframeRef.current) {
            iframeRef.current.src = drawioSrc;
        }
    };

    return (
        <div className="biodiagram-container">
            <aside className="biodiagram-sidebar glass-panel">
                <div className="ai-panel">
                    <div className="ai-panel-title">AI 自动出图</div>
                    <textarea
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        placeholder="例如：根据文档内容绘制细胞凋亡机制图，标出 Caspase-8/9/3 与 Bcl-2 家族关系"
                        className="ai-prompt-input"
                    />
                    <select
                        className="ai-doc-select"
                        value={selectedDocId}
                        onChange={(e) => setSelectedDocId(e.target.value)}
                    >
                        <option value="">不引用 KB 文档</option>
                        {documents.map((doc) => (
                            <option key={doc.id} value={doc.id}>
                                {doc.title}
                            </option>
                        ))}
                    </select>
                    <textarea
                        value={referenceText}
                        onChange={(e) => setReferenceText(e.target.value)}
                        placeholder="可选：补充参考文本（粘贴段落、实验步骤、模块输出）"
                        className="ai-ref-input"
                    />
                    <button
                        className="ai-generate-btn"
                        onClick={handleAiGenerate}
                        disabled={generating || !prompt.trim()}
                    >
                        {generating ? '生成中...' : '一键生成机制图'}
                    </button>
                    {lastResult && (
                        <div className="ai-stats">
                            节点 {lastResult.stats.entity_count} · 关系 {lastResult.stats.relation_count}
                        </div>
                    )}
                </div>

                {/* Export toolbar */}
                {iframeStatus === 'ready' && (
                    <div className="export-toolbar">
                        <div className="export-toolbar-title">
                            <i className="bi bi-download" style={{ marginRight: 4 }} />
                            导出 / 保存
                        </div>
                        <div className="export-toolbar-buttons">
                            <button onClick={handleDownloadXml} className="export-btn" title="下载 .drawio 文件">
                                <i className="bi bi-filetype-xml" /> XML
                            </button>
                            <button onClick={handleDownloadSvg} className="export-btn" title="导出 SVG 矢量图">
                                <i className="bi bi-filetype-svg" /> SVG
                            </button>
                            <button onClick={handleExportPng} className="export-btn" title="导出 PNG 图片">
                                <i className="bi bi-filetype-png" /> PNG
                            </button>
                        </div>
                        {savedXml && (
                            <div className="save-indicator">
                                <i className="bi bi-check-circle-fill" style={{ color: '#22c55e', marginRight: 4 }} />
                                图表已同步
                            </div>
                        )}
                    </div>
                )}

                <div className="search-box">
                    <i className="bi bi-search" />
                    <input
                        type="text"
                        placeholder="搜索生物符号 (如: Cell, Virus...)"
                        value={searchQuery}
                        onChange={(e) => {
                            setSearchQuery(e.target.value);
                            handleSearch(e.target.value);
                        }}
                    />
                </div>

                <div className="icon-grid">
                    {loading && <div className="loading-spinner"><i className="bi bi-arrow-repeat spin" /></div>}
                    {icons.map(icon => (
                        <div
                            key={icon.uuid}
                            className="icon-item hover-scale"
                            onClick={() => insertIcon(icon)}
                            title={icon.name}
                        >
                            <img
                                src={convertFileSrc(icon.file_path)}
                                alt={icon.name}
                            />
                            <span>{icon.name}</span>
                        </div>
                    ))}
                </div>
            </aside>

            <main className="biodiagram-main">
                {/* Loading overlay */}
                {iframeStatus === 'loading' && (
                    <div className="drawio-overlay drawio-loading">
                        <div className="drawio-overlay-inner">
                            <div className="drawio-spinner" />
                            <span className="drawio-overlay-text">正在加载 Draw.io 编辑器…</span>
                        </div>
                    </div>
                )}

                {/* Error overlay */}
                {iframeStatus === 'error' && (
                    <div className="drawio-overlay drawio-error">
                        <div className="drawio-overlay-inner">
                            <i className="bi bi-exclamation-triangle drawio-error-icon" />
                            <h3 className="drawio-error-title">编辑器加载失败</h3>
                            <p className="drawio-error-msg">{iframeErrorMsg || '未知错误'}</p>
                            <button className="drawio-retry-btn" onClick={handleRetryIframe}>
                                <i className="bi bi-arrow-clockwise" /> 重试加载
                            </button>
                        </div>
                    </div>
                )}

                <iframe
                    ref={iframeRef}
                    src={drawioSrc}
                    title="Draw.io Editor"
                    className="drawio-iframe"
                    onLoad={handleIframeLoad}
                    onError={handleIframeError}
                />
            </main>
        </div>
    );
};

export default BioDiagramView;
