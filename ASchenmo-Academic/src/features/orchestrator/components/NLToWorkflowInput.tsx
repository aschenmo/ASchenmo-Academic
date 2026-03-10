/**
 * NLToWorkflowInput — 画布底部浮动聊天栏 + 模型选择器。
 *
 * 类似 ChatGPT 的输入框体验：用户在画布底部输入自然语言描述，
 * AI 一次性生成完整工作流（所有节点+连线）并在画布上自动排列。
 *
 * 模型选择器从全局 useSettingsStore 读取已启用的 Provider + Models，
 * 直接将 api_key / base_url / model 传给后端。
 */

import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { ipcInvoke } from '../../../services/tauri-client';
import { useOrchestratorStore } from '../../../stores/useOrchestratorStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import type { Provider } from '../../../stores/useSettingsStore';
import type { Workflow, WorkflowNode, WorkflowEdge } from '../../../types/orchestrator';

// ─── 工具调用能力标记 ─────────────────────────────────────────────────
// 标记已知支持 Function Calling / JSON Mode 的模型系列
const TOOL_CAPABLE_PATTERNS = [
    'deepseek', 'gpt', 'glm', 'qwen', 'kimi', 'minimax', 'llama-3',
    'mixtral', 'mimo', 'gemini', 'claude',
];

function isToolCapable(modelId: string): boolean {
    const lower = modelId.toLowerCase();
    return TOOL_CAPABLE_PATTERNS.some(p => lower.includes(p));
}

// ─── 可用模型扁平列表 ────────────────────────────────────────────────

interface FlatModel {
    providerId: string;
    providerName: string;
    providerIcon: string;
    apiKey: string;
    baseUrl: string;
    modelId: string;
    modelName: string;
    free: boolean;
    toolCapable: boolean;
}

function getAvailableModels(providers: Provider[]): FlatModel[] {
    const result: FlatModel[] = [];
    for (const p of providers) {
        if (!p.enabled || !p.apiKey) continue;
        for (const m of p.models) {
            if (m.enabled === false) continue;
            if (m.type !== 'chat' && m.type !== 'code') continue; // only chat models
            result.push({
                providerId: p.id,
                providerName: p.name,
                providerIcon: p.icon || '🤖',
                apiKey: p.apiKey,
                baseUrl: p.baseUrl,
                modelId: m.id,
                modelName: m.name || m.id.split('/').pop() || m.id,
                free: m.free || false,
                toolCapable: isToolCapable(m.id),
            });
        }
    }
    return result;
}

// ─── AI 返回的精简格式 ──────────────────────────────────────────────

interface AIGeneratedNode {
    id: string;
    type: string;
    tool: string;
    name: string;
    params: Record<string, unknown>;
}

interface AIGeneratedEdge {
    id: string;
    source: string;
    target: string;
}

interface AIGeneratedWorkflow {
    nodes: AIGeneratedNode[];
    edges: AIGeneratedEdge[];
    name?: string;
    description?: string;
}

// ─── AI JSON → 完整 Workflow 转换 ────────────────────────────────────

function convertToFullWorkflow(aiResult: AIGeneratedWorkflow): Workflow {
    const VERTICAL_SPACING = 140;
    const CENTER_X = typeof window !== 'undefined' ? window.innerWidth / 2 - 250 : 400;

    const fullNodes: WorkflowNode[] = aiResult.nodes.map((raw, index) => {
        let nodeType: WorkflowNode['type'] = 'tool';
        if (raw.type === 'start' || raw.tool?.startsWith('trigger_')) nodeType = 'start';
        else if (raw.type === 'end' || raw.tool === 'end_node') nodeType = 'end';
        else if (raw.type === 'condition' || raw.tool === 'condition_branch') nodeType = 'condition';
        else if (raw.type === 'loop' || raw.tool === 'loop_foreach') nodeType = 'loop';
        else if (raw.type === 'approval' || raw.tool === 'approval_node') nodeType = 'approval';

        const node: WorkflowNode = {
            id: raw.id,
            type: nodeType,
            name: raw.name || raw.tool || `节点 ${index + 1}`,
            tool: raw.tool,
            params: raw.params || {},
            position: { x: CENTER_X, y: 60 + index * VERTICAL_SPACING },
            execution: { mode: 'sync', timeout: 30, retries: 0 },
            output: { format: 'json', display: 'inline' },
            status: 'pending',
        };

        if (nodeType === 'start') {
            node.triggerConfig = { type: 'manual', manualInput: '' };
        }
        if (nodeType === 'end') {
            node.endConfig = { outputAction: 'notify', notifyMessage: '工作流执行完成' };
        }

        return node;
    });

    const fullEdges: WorkflowEdge[] = aiResult.edges.map((raw) => ({
        id: raw.id,
        source: raw.source,
        target: raw.target,
        edgeType: 'data' as const,
    }));

    return {
        id: `wf-${Date.now()}`,
        name: aiResult.name || 'AI 生成工作流',
        description: aiResult.description || '通过自然语言描述自动生成',
        nodes: fullNodes,
        edges: fullEdges,
        config: {
            defaultModel: 'deepseek-v3',
            maxConcurrency: 3,
            timeout: 300,
            errorHandling: 'continue',
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        version: 1,
    };
}

// ─── 组件 ─────────────────────────────────────────────────────────────

export const NLToWorkflowInput: React.FC = () => {
    const [prompt, setPrompt] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [expanded, setExpanded] = useState(false);
    const [showModelMenu, setShowModelMenu] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const setWorkflow = useOrchestratorStore((s) => s.setWorkflow);
    const nodeCount = useOrchestratorStore((s) => s.workflow.nodes.length);

    // 从全局设置读取可用模型
    const providers = useSettingsStore((s) => s.providers);
    const availableModels = useMemo(() => getAvailableModels(providers), [providers]);

    // 选中的模型 (默认第一个有 tool 能力的,否则第一个)
    const [selectedIdx, setSelectedIdx] = useState(0);
    useEffect(() => {
        if (availableModels.length === 0) return;
        const tcIdx = availableModels.findIndex(m => m.toolCapable);
        setSelectedIdx(tcIdx >= 0 ? tcIdx : 0);
    }, [availableModels]);

    const selectedModel = availableModels[selectedIdx] || null;

    // 关闭模型菜单
    useEffect(() => {
        if (!showModelMenu) return;
        const handleClick = (e: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
                setShowModelMenu(false);
            }
        };
        document.addEventListener('mousedown', handleClick);
        return () => document.removeEventListener('mousedown', handleClick);
    }, [showModelMenu]);

    // 自动调整 textarea 高度
    useEffect(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        ta.style.height = 'auto';
        ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
    }, [prompt]);

    const handleGenerate = useCallback(async () => {
        if (!prompt.trim() || loading) return;

        if (!selectedModel) {
            setError('请先在设置中启用一个大模型服务商并填写 API Key');
            return;
        }

        setLoading(true);
        setError('');

        try {
            const result = await ipcInvoke<AIGeneratedWorkflow>(
                'orchestrator_generate_from_nl',
                {
                    prompt: prompt.trim(),
                    apiKey: selectedModel.apiKey,
                    baseUrl: selectedModel.baseUrl,
                    model: selectedModel.modelId,
                }
            );

            if (!result || !result.nodes || !Array.isArray(result.nodes)) {
                throw new Error('AI 返回的 JSON 中缺少 nodes 数组');
            }
            if (result.nodes.length === 0) {
                throw new Error('AI 返回了空的工作流（没有节点）');
            }

            const fullWorkflow = convertToFullWorkflow(result);
            setWorkflow(fullWorkflow);
            setPrompt('');
            setExpanded(false);

            console.info('[NL→Workflow] 生成成功', {
                nodeCount: fullWorkflow.nodes.length,
                edgeCount: fullWorkflow.edges.length,
                model: selectedModel.modelId,
            });
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error('[NL→Workflow] 生成失败:', msg);
            setError(msg);
        } finally {
            setLoading(false);
        }
    }, [prompt, loading, setWorkflow, selectedModel]);

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleGenerate();
        }
    };

    return (
        <div
            style={{
                position: 'absolute',
                bottom: 16,
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 100,
                width: expanded ? 'min(680px, calc(100% - 48px))' : 'min(560px, calc(100% - 48px))',
                transition: 'width 0.25s ease',
                pointerEvents: 'auto',
            }}
        >
            {/* 错误提示 */}
            {error && (
                <div
                    style={{
                        marginBottom: 8,
                        padding: '8px 14px',
                        borderRadius: 10,
                        background: 'rgba(239, 68, 68, 0.12)',
                        backdropFilter: 'blur(12px)',
                        border: '1px solid rgba(239, 68, 68, 0.25)',
                        color: '#f87171',
                        fontSize: 12,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                    }}
                >
                    <i className="bi bi-exclamation-circle" />
                    <span style={{ flex: 1 }}>{error}</span>
                    <button
                        onClick={() => setError('')}
                        style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 14 }}
                    >
                        <i className="bi bi-x" />
                    </button>
                </div>
            )}

            {/* 模型选择悬浮菜单 */}
            {showModelMenu && (
                <div
                    ref={menuRef}
                    style={{
                        position: 'absolute',
                        bottom: '100%',
                        left: 0,
                        marginBottom: 6,
                        background: 'rgba(24, 24, 32, 0.95)',
                        backdropFilter: 'blur(20px)',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: 12,
                        padding: 6,
                        boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
                        maxHeight: 320,
                        overflowY: 'auto',
                        minWidth: 280,
                        zIndex: 200,
                    }}
                >
                    {availableModels.length === 0 ? (
                        <div style={{ padding: '16px 12px', color: 'rgba(255,255,255,0.4)', fontSize: 13, textAlign: 'center' }}>
                            <i className="bi bi-exclamation-triangle" style={{ marginRight: 6 }} />
                            没有可用模型<br />
                            <span style={{ fontSize: 11 }}>请前往「设置」启用服务商并填写 API Key</span>
                        </div>
                    ) : (
                        availableModels.map((m, idx) => (
                            <button
                                key={`${m.providerId}-${m.modelId}`}
                                onClick={() => { setSelectedIdx(idx); setShowModelMenu(false); }}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    width: '100%',
                                    padding: '8px 10px',
                                    border: 'none',
                                    borderRadius: 8,
                                    background: idx === selectedIdx ? 'rgba(16,185,129,0.15)' : 'transparent',
                                    color: idx === selectedIdx ? '#10b981' : 'rgba(255,255,255,0.8)',
                                    cursor: 'pointer',
                                    fontSize: 13,
                                    textAlign: 'left',
                                    transition: 'background 0.15s',
                                }}
                                onMouseEnter={(e) => { if (idx !== selectedIdx) e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; }}
                                onMouseLeave={(e) => { if (idx !== selectedIdx) e.currentTarget.style.background = 'transparent'; }}
                            >
                                <span style={{ fontSize: 16, flexShrink: 0 }}>{m.providerIcon}</span>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontWeight: 600, fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {m.modelName}
                                    </div>
                                    <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', marginTop: 1 }}>
                                        {m.providerName}
                                    </div>
                                </div>
                                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                                    {m.free && (
                                        <span style={{
                                            fontSize: 9, padding: '1px 5px', borderRadius: 4,
                                            background: 'rgba(16,185,129,0.15)', color: '#10b981',
                                        }}>免费</span>
                                    )}
                                    {m.toolCapable && (
                                        <span style={{
                                            fontSize: 9, padding: '1px 5px', borderRadius: 4,
                                            background: 'rgba(99,102,241,0.15)', color: '#818cf8',
                                        }}>工具</span>
                                    )}
                                    {!m.toolCapable && (
                                        <span style={{
                                            fontSize: 9, padding: '1px 5px', borderRadius: 4,
                                            background: 'rgba(245,158,11,0.15)', color: '#f59e0b',
                                        }}>纯文本</span>
                                    )}
                                </div>
                                {idx === selectedIdx && (
                                    <i className="bi bi-check-lg" style={{ color: '#10b981', fontSize: 14, flexShrink: 0 }} />
                                )}
                            </button>
                        ))
                    )}
                </div>
            )}

            {/* 主输入区 */}
            <div
                style={{
                    display: 'flex',
                    alignItems: 'flex-end',
                    gap: 0,
                    background: 'rgba(24, 24, 32, 0.85)',
                    backdropFilter: 'blur(20px) saturate(180%)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: 16,
                    padding: '6px 6px 6px 10px',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.35), 0 2px 8px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.05)',
                    transition: 'box-shadow 0.2s ease',
                }}
                onFocus={() => setExpanded(true)}
                onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget)) {
                        if (!prompt.trim()) setExpanded(false);
                    }
                }}
            >
                {/* 模型选择按钮 */}
                <button
                    onClick={() => setShowModelMenu(!showModelMenu)}
                    title={selectedModel ? `${selectedModel.providerName} / ${selectedModel.modelName}` : '选择模型'}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '4px 8px',
                        marginBottom: 4,
                        borderRadius: 8,
                        border: '1px solid rgba(255,255,255,0.08)',
                        background: showModelMenu ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.04)',
                        color: selectedModel ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.35)',
                        cursor: 'pointer',
                        fontSize: 11,
                        flexShrink: 0,
                        transition: 'all 0.15s',
                        maxWidth: 140,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                    }}
                >
                    <span style={{ fontSize: 14 }}>{selectedModel?.providerIcon || '🤖'}</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {selectedModel?.modelName || '选择模型'}
                    </span>
                    <i className="bi bi-chevron-up" style={{ fontSize: 9, opacity: 0.5, flexShrink: 0 }} />
                </button>

                {/* 输入框 */}
                <textarea
                    ref={textareaRef}
                    value={prompt}
                    onChange={(e) => { setPrompt(e.target.value); if (error) setError(''); }}
                    onKeyDown={handleKeyDown}
                    onFocus={() => setExpanded(true)}
                    placeholder={nodeCount <= 1
                        ? '描述你想要的研究流程，AI 自动生成完整工作流...'
                        : '描述你想要的修改，AI 重新生成工作流...'
                    }
                    rows={1}
                    disabled={loading}
                    style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        outline: 'none',
                        color: 'rgba(255,255,255,0.9)',
                        fontSize: 14,
                        lineHeight: '1.5',
                        padding: '7px 8px',
                        resize: 'none',
                        fontFamily: 'inherit',
                        maxHeight: 120,
                        minHeight: 22,
                        overflow: 'hidden',
                    }}
                />

                {/* 发送按钮 */}
                <button
                    onClick={handleGenerate}
                    disabled={loading || !prompt.trim()}
                    style={{
                        width: 36,
                        height: 36,
                        flexShrink: 0,
                        borderRadius: 12,
                        border: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: loading || !prompt.trim() ? 'not-allowed' : 'pointer',
                        background: loading || !prompt.trim()
                            ? 'rgba(255,255,255,0.06)'
                            : 'var(--accent-primary)',
                        color: loading || !prompt.trim()
                            ? 'rgba(255,255,255,0.2)'
                            : 'white',
                        transition: 'all 0.2s ease',
                        fontSize: 16,
                    }}
                >
                    {loading ? (
                        <i className="bi bi-arrow-repeat" style={{
                            animation: 'spin 1s linear infinite',
                        }} />
                    ) : (
                        <i className="bi bi-arrow-up" />
                    )}
                </button>
            </div>

            {/* 底部提示 */}
            <div style={{
                textAlign: 'center',
                marginTop: 6,
                fontSize: 10,
                color: 'rgba(255,255,255,0.25)',
                letterSpacing: '0.2px',
            }}>
                {loading ? (
                    <span><i className="bi bi-braces" style={{ marginRight: 4 }} />AI 正在生成工作流节点...</span>
                ) : selectedModel ? (
                    <span>
                        {selectedModel.providerName} · {selectedModel.modelName}
                        {selectedModel.toolCapable && ' · 🔧 支持工具调用'}
                        {' · Enter 发送'}
                    </span>
                ) : (
                    <span style={{ color: '#f59e0b' }}>⚠ 请先选择模型</span>
                )}
            </div>
        </div>
    );
};
