/**
 * NodeEditor — Right-side panel for editing the selected workflow node.
 *
 * Shows different editing panels for:
 *   START: Trigger type selector + trigger-specific config
 *   END:   Output action selector (notify/save/download)
 *   CONDITION: Field/operator/value editor
 *   TOOL:  Dynamic param form from tool schema
 */

import { useMemo, useState, useRef, useCallback, useEffect } from 'react';
import { useOrchestratorStore } from '../../../stores/useOrchestratorStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { getToolById } from '../../../services/toolRegistry';
import type { TriggerType, Workflow, WorkflowNode } from '../../../types/orchestrator';

const ORCHESTRATOR_BACKEND_URL = (
    import.meta.env.VITE_ORCHESTRATOR_BACKEND_URL as string | undefined
) || 'http://127.0.0.1:5000';

const triggerTypeLabels: Record<TriggerType, string> = {
    manual: '手动输入',
    schedule: '定时触发',
    event: '事件触发',
    webhook: 'Webhook',
    module: '模块联动',
};

interface VariableOption {
    label: string;
    expression: string;
    hint: string;
}

function collectUpstreamNodes(workflow: Workflow, targetNodeId: string): WorkflowNode[] {
    const reverseAdj = new Map<string, string[]>();
    for (const edge of workflow.edges) {
        const sources = reverseAdj.get(edge.target) ?? [];
        sources.push(edge.source);
        reverseAdj.set(edge.target, sources);
    }

    const visited = new Set<string>();
    const queue: string[] = [...(reverseAdj.get(targetNodeId) ?? [])];
    while (queue.length > 0) {
        const current = queue.shift();
        if (!current || visited.has(current)) continue;
        visited.add(current);
        for (const prev of reverseAdj.get(current) ?? []) {
            if (!visited.has(prev)) queue.push(prev);
        }
    }

    return workflow.nodes.filter((node) => visited.has(node.id) && node.id !== targetNodeId && node.type !== 'end');
}

function extractOutputPaths(value: unknown, prefix = 'output', depth = 0, maxDepth = 2): string[] {
    if (depth > maxDepth) return [];
    if (value === undefined || value === null) return [prefix];

    if (Array.isArray(value)) {
        const nested = value.length > 0 ? extractOutputPaths(value[0], `${prefix}.0`, depth + 1, maxDepth) : [];
        return [prefix, ...nested];
    }

    if (typeof value !== 'object') return [prefix];

    const paths = [prefix];
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        const childPath = `${prefix}.${key}`;
        paths.push(childPath);
        if (child !== null && typeof child === 'object') {
            paths.push(...extractOutputPaths(child, childPath, depth + 1, maxDepth));
        }
    }
    return paths;
}

function buildVariableOptions(workflow: Workflow, currentNodeId: string): VariableOption[] {
    const upstreamNodes = collectUpstreamNodes(workflow, currentNodeId);
    const options: VariableOption[] = [];
    const seen = new Set<string>();

    const pushOption = (option: VariableOption) => {
        if (seen.has(option.expression)) return;
        seen.add(option.expression);
        options.push(option);
    };

    for (const sourceNode of upstreamNodes) {
        pushOption({
            label: `${sourceNode.name} · 整体输出`,
            expression: `{{${sourceNode.id}.output}}`,
            hint: `节点 ID: ${sourceNode.id}`,
        });
        pushOption({
            label: `${sourceNode.name} · 字段模板`,
            expression: `{{${sourceNode.id}.output.field}}`,
            hint: '将 field 替换为目标字段',
        });

        const alias = sourceNode.outputVariable?.trim();
        if (alias) {
            pushOption({
                label: `${sourceNode.name} · 全局变量 (${alias})`,
                expression: `{{${alias}}}`,
                hint: `直接引用输出`,
            });
            pushOption({
                label: `${sourceNode.name} · 结果内容`,
                expression: `{{${alias}.content}}`,
                hint: `常用字段`,
            });
        }

        if (sourceNode.result !== undefined) {
            const fieldPaths = Array.from(new Set(extractOutputPaths(sourceNode.result))).slice(0, 12);
            for (const fieldPath of fieldPaths) {
                if (fieldPath === 'output') continue;
                pushOption({
                    label: `${sourceNode.name} · ${fieldPath}`,
                    expression: `{{${sourceNode.id}.${fieldPath}}}`,
                    hint: '基于最近一次执行结果自动生成',
                });
            }
        }
    }

    return options;
}

function AiAssistantArea({ node, onUpdate }: { node: WorkflowNode; onUpdate: (params: any) => void }) {
    const [loading, setLoading] = useState(false);
    const [suggestion, setSuggestion] = useState<{ suggested_params: any; reasoning: string } | null>(null);
    const [error, setError] = useState<string | null>(null);

    const handleAssist = async () => {
        setLoading(true);
        setError(null);
        try {
            const resp = await fetch(`${ORCHESTRATOR_BACKEND_URL}/orchestrator/ai-assist`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    node_id: node.id,
                    node_type: node.type,
                    tool_id: node.tool,
                    current_params: node.params,
                    error: node.error,
                }),
            });
            if (!resp.ok) {
                throw new Error(`AI 服务返回 ${resp.status}`);
            }
            const result = await resp.json();
            if (result.success) {
                const data = typeof result.data === 'string' ? JSON.parse(result.data) : result.data;
                setSuggestion(data);
            } else {
                setError(result.error || 'AI 建议生成失败');
            }
        } catch (err) {
            setError(String(err));
            console.error('AI Assist failed:', err);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="node-editor-section" style={{ borderTop: '1px solid var(--border-primary)', marginTop: 20, paddingTop: 16 }}>
            <div className="node-editor-section-title" style={{ color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <i className="bi bi-robot" />
                AI 助理
            </div>

            {error && (
                <div style={{ padding: '8px 10px', marginBottom: 8, borderRadius: 6, fontSize: 11, background: 'rgba(239,68,68,0.08)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.15)' }}>
                    <i className="bi bi-exclamation-circle" style={{ marginRight: 4 }} />{error}
                </div>
            )}

            {!suggestion ? (
                <button
                    onClick={handleAssist}
                    disabled={loading}
                    style={{
                        width: '100%', padding: '10px', borderRadius: 8, background: 'var(--accent-primary)',
                        color: 'white', border: 'none', fontWeight: 600, cursor: 'pointer', opacity: loading ? 0.6 : 1,
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8
                    }}
                >
                    {loading ? <i className="bi bi-arrow-repeat spin" /> : <i className="bi bi-magic" />}
                    {node.error ? '尝试自动修复错误' : '获取配置建议'}
                </button>
            ) : (
                <div style={{ background: 'var(--background-tertiary)', padding: 12, borderRadius: 8, fontSize: 12 }}>
                    <div style={{ fontWeight: 600, marginBottom: 6, color: 'var(--text-primary)' }}>AI 建议：</div>
                    <div style={{ color: 'var(--text-secondary)', marginBottom: 10, lineHeight: 1.5 }}>
                        {suggestion.reasoning}
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                        <button
                            onClick={() => { onUpdate(suggestion.suggested_params); setSuggestion(null); }}
                            style={{
                                flex: 1, padding: '6px', borderRadius: 4, background: 'var(--accent-primary)',
                                color: 'white', border: 'none', cursor: 'pointer', fontSize: 11
                            }}
                        >
                            应用建议
                        </button>
                        <button
                            onClick={() => setSuggestion(null)}
                            style={{
                                padding: '6px 10px', borderRadius: 4, background: 'none',
                                border: '1px solid var(--border-primary)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 11
                            }}
                        >
                            取消
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

function VariableSelector({ onSelect, nodeId }: { onSelect: (v: string) => void; nodeId: string }) {
    const [open, setOpen] = useState(false);
    const [filter, setFilter] = useState('');
    const workflow = useOrchestratorStore((state) => state.workflow);
    const allVars = useMemo(() => buildVariableOptions(workflow, nodeId), [workflow, nodeId]);

    const filtered = useMemo(() => {
        if (!filter.trim()) return allVars;
        const lc = filter.toLowerCase();
        return allVars.filter(v =>
            v.label.toLowerCase().includes(lc) ||
            v.expression.toLowerCase().includes(lc) ||
            v.hint.toLowerCase().includes(lc)
        );
    }, [allVars, filter]);

    const grouped = useMemo(() => {
        const map = new Map<string, VariableOption[]>();
        for (const v of filtered) {
            const dotIdx = v.label.indexOf(' · ');
            const group = dotIdx >= 0 ? v.label.slice(0, dotIdx) : '其他';
            const list = map.get(group) ?? [];
            list.push(v);
            map.set(group, list);
        }
        return map;
    }, [filtered]);

    return (
        <div
            style={{ position: 'relative', display: 'flex', alignItems: 'center' }}
            onMouseLeave={() => setOpen(false)}
        >
            <button
                onClick={(e) => { e.preventDefault(); setOpen(!open); setFilter(''); }}
                style={{
                    background: 'var(--background-secondary)', border: '1px solid var(--border-primary)',
                    borderRadius: 4, padding: '4px 6px', fontSize: 11, cursor: 'pointer', color: 'var(--text-secondary)'
                }}
                title="快捷插入变量"
                type="button"
            >
                <i className="bi bi-braces" /> {open ? <i className="bi bi-chevron-up" /> : <i className="bi bi-plus" />}
            </button>
            {open && (
                <div style={{
                    position: 'absolute', top: '100%', right: 0, marginTop: 4, zIndex: 9999,
                    background: 'var(--background-primary)', border: '1px solid var(--border-primary)',
                    borderRadius: 6, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', minWidth: 220,
                    maxHeight: 280, overflowY: 'auto'
                }}>
                    <div style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-primary)', position: 'sticky', top: 0, background: 'var(--background-primary)', zIndex: 1 }}>
                        <input
                            type="text"
                            value={filter}
                            onChange={e => setFilter(e.target.value)}
                            placeholder="搜索变量..."
                            autoFocus
                            style={{
                                width: '100%', padding: '4px 8px', fontSize: 11, border: '1px solid var(--border-primary)',
                                borderRadius: 4, background: 'var(--background-tertiary)', color: 'var(--text-primary)', outline: 'none'
                            }}
                        />
                    </div>
                    {filtered.length === 0 ? (
                        <div style={{ padding: '8px 12px', fontSize: 11, color: 'var(--text-muted)' }}>
                            {allVars.length === 0 ? '无可用上游变量' : '无匹配结果'}
                        </div>
                    ) : (
                        Array.from(grouped.entries()).map(([group, items]) => (
                            <div key={group}>
                                <div style={{
                                    padding: '4px 10px', fontSize: 10, fontWeight: 700,
                                    background: 'var(--background-tertiary)', color: 'var(--text-muted)',
                                    borderBottom: '1px solid var(--border-primary)'
                                }}>
                                    <i className="bi bi-box-seam" style={{ marginRight: 4 }} />{group}
                                </div>
                                {items.map(v => (
                                    <div
                                        key={v.expression}
                                        onClick={() => { onSelect(v.expression); setOpen(false); }}
                                        style={{
                                            padding: '5px 10px', fontSize: 11, cursor: 'pointer',
                                            borderBottom: '1px solid var(--border-primary)', color: 'var(--text-primary)',
                                            transition: 'background 0.15s',
                                        }}
                                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--background-secondary)')}
                                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                                    >
                                        <div style={{ fontWeight: 600, fontSize: 11 }}>
                                            {v.label.includes(' · ') ? v.label.split(' · ')[1] : v.label}
                                        </div>
                                        <div style={{ color: 'var(--accent-primary)', marginTop: 1, fontFamily: 'monospace', fontSize: 10 }}>
                                            {v.expression}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ))
                    )}
                </div>
            )}
        </div>
    );
}

/**
 * InlineVariableInput — 支持 {{ 触发内联变量补全的输入框。
 *
 * 当用户输入 {{ 时，自动弹出变量选择下拉面板。
 * 选中后将 {{ 替换为完整的 {{node_id.output.field}} 表达式。
 */
function InlineVariableInput({
    value,
    onChange,
    nodeId,
    multiline = false,
    placeholder,
    className,
    style,
}: {
    value: string;
    onChange: (val: string) => void;
    nodeId: string;
    multiline?: boolean;
    placeholder?: string;
    className?: string;
    style?: React.CSSProperties;
}) {
    const [showCompletion, setShowCompletion] = useState(false);
    const [completionFilter, setCompletionFilter] = useState('');
    const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
    const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const workflow = useOrchestratorStore((state) => state.workflow);
    const allVars = useMemo(() => buildVariableOptions(workflow, nodeId), [workflow, nodeId]);

    // 检测 {{ 触发补全
    const handleChange = useCallback((newValue: string) => {
        onChange(newValue);

        const input = inputRef.current;
        if (!input) return;

        const cursorPos = input.selectionStart ?? newValue.length;
        const textBeforeCursor = newValue.slice(0, cursorPos);

        // 查找光标前最近的 {{ 且后面没有 }}
        const lastOpenIdx = textBeforeCursor.lastIndexOf('{{');
        if (lastOpenIdx >= 0) {
            const afterOpen = textBeforeCursor.slice(lastOpenIdx + 2);
            // 如果 {{ 后没有 }}，说明正在输入变量名 → 触发补全
            if (!afterOpen.includes('}}')) {
                setCompletionFilter(afterOpen.toLowerCase());
                setShowCompletion(true);

                // 计算下拉位置（相对容器）
                if (containerRef.current) {
                    const rect = input.getBoundingClientRect();
                    const containerRect = containerRef.current.getBoundingClientRect();
                    setDropdownPos({
                        top: rect.bottom - containerRect.top + 2,
                        left: Math.min(lastOpenIdx * 7, rect.width - 200), // 大致字符宽度估算
                    });
                }
                return;
            }
        }
        setShowCompletion(false);
    }, [onChange]);

    // 选中变量后插入
    const handleSelectVariable = useCallback((expression: string) => {
        const input = inputRef.current;
        if (!input) {
            onChange(value + expression);
            setShowCompletion(false);
            return;
        }

        const cursorPos = input.selectionStart ?? value.length;
        const textBeforeCursor = value.slice(0, cursorPos);
        const textAfterCursor = value.slice(cursorPos);
        const lastOpenIdx = textBeforeCursor.lastIndexOf('{{');

        if (lastOpenIdx >= 0) {
            // 将 {{ 和后面已输入的部分替换为选中的表达式
            const before = value.slice(0, lastOpenIdx);
            const newValue = before + expression + textAfterCursor;
            onChange(newValue);

            // 将光标移到插入表达式之后
            requestAnimationFrame(() => {
                const newPos = before.length + expression.length;
                input.setSelectionRange(newPos, newPos);
                input.focus();
            });
        } else {
            onChange(value + expression);
        }
        setShowCompletion(false);
    }, [value, onChange]);

    // Esc / 点击外部关闭
    useEffect(() => {
        if (!showCompletion) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setShowCompletion(false);
        };
        const handleClick = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setShowCompletion(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('mousedown', handleClick);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('mousedown', handleClick);
        };
    }, [showCompletion]);

    // 过滤变量
    const filteredVars = useMemo(() => {
        if (!completionFilter) return allVars;
        return allVars.filter(v =>
            v.label.toLowerCase().includes(completionFilter) ||
            v.expression.toLowerCase().includes(completionFilter)
        );
    }, [allVars, completionFilter]);

    // 按上游节点分组
    const groupedVars = useMemo(() => {
        const map = new Map<string, VariableOption[]>();
        for (const v of filteredVars) {
            const dotIdx = v.label.indexOf(' · ');
            const group = dotIdx >= 0 ? v.label.slice(0, dotIdx) : '其他';
            const list = map.get(group) ?? [];
            list.push(v);
            map.set(group, list);
        }
        return map;
    }, [filteredVars]);

    const InputTag = multiline ? 'textarea' : 'input';

    return (
        <div ref={containerRef} style={{ position: 'relative', ...(multiline ? {} : { flex: 1 }) }}>
            <InputTag
                ref={inputRef as any}
                className={className || 'node-editor-input'}
                value={value}
                placeholder={placeholder || '支持 {{node-id.output.field}} 变量注入'}
                onChange={(e: any) => handleChange(e.target.value)}
                {...(multiline ? { rows: 4, style: { resize: 'vertical' as const, fontFamily: 'monospace', fontSize: 12, width: '100%', ...style } } : { type: 'text', style: { flex: 1, ...style } })}
            />
            {/* {{ 触发的内联补全下拉 */}
            {showCompletion && filteredVars.length > 0 && (
                <div style={{
                    position: 'absolute',
                    top: dropdownPos.top || '100%',
                    left: 0,
                    marginTop: 2,
                    zIndex: 9999,
                    background: 'var(--background-primary)',
                    border: '1px solid var(--accent-primary)',
                    borderRadius: 8,
                    boxShadow: '0 6px 20px rgba(0,0,0,0.25)',
                    minWidth: 240,
                    maxWidth: 320,
                    maxHeight: 240,
                    overflowY: 'auto',
                }}>
                    <div style={{
                        padding: '6px 10px',
                        borderBottom: '1px solid var(--border-primary)',
                        fontSize: 10,
                        fontWeight: 600,
                        color: 'var(--accent-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                    }}>
                        <i className="bi bi-braces" />
                        变量补全 · {filteredVars.length} 个可用
                    </div>
                    {Array.from(groupedVars.entries()).map(([group, items]) => (
                        <div key={group}>
                            <div style={{
                                padding: '3px 10px',
                                fontSize: 9,
                                fontWeight: 700,
                                background: 'var(--background-tertiary)',
                                color: 'var(--text-muted)',
                                borderBottom: '1px solid var(--border-primary)',
                                textTransform: 'uppercase',
                                letterSpacing: '0.5px',
                            }}>
                                <i className="bi bi-box-seam" style={{ marginRight: 4 }} />{group}
                            </div>
                            {items.map(v => (
                                <div
                                    key={v.expression}
                                    onClick={() => handleSelectVariable(v.expression)}
                                    style={{
                                        padding: '5px 10px',
                                        fontSize: 11,
                                        cursor: 'pointer',
                                        borderBottom: '1px solid var(--border-primary)',
                                        color: 'var(--text-primary)',
                                        transition: 'background 0.1s',
                                    }}
                                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--background-secondary)')}
                                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                                >
                                    <div style={{ fontWeight: 600, fontSize: 11 }}>
                                        {v.label.includes(' · ') ? v.label.split(' · ')[1] : v.label}
                                    </div>
                                    <div style={{ color: 'var(--accent-primary)', marginTop: 1, fontFamily: 'monospace', fontSize: 10 }}>
                                        {v.expression}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export default function NodeEditor() {
    const { workflow, selectedNodeId, updateNode, removeNode, selectNode, setNodeStatus } =
        useOrchestratorStore();
    const providers = useSettingsStore((state) => state.providers);

    const node = workflow.nodes.find((n) => n.id === selectedNodeId);
    if (!node) {
        return (
            <div className="node-editor" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                    <i className="bi bi-cursor-fill" style={{ fontSize: 28, display: 'block', marginBottom: 8, opacity: 0.3 }} />
                    点击节点查看详情
                </div>
            </div>
        );
    }

    const toolDef = node.tool ? getToolById(node.tool) : undefined;
    const isStart = node.type === 'start';
    const isEnd = node.type === 'end';
    const isCondition = node.type === 'condition';
    const isApproval = node.type === 'approval';

    const handleParamChange = (paramName: string, value: unknown) => {
        updateNode(node.id, { params: { ...node.params, [paramName]: value } });
    };

    const handleDelete = () => {
        removeNode(node.id);
        selectNode(null);
    };

    // Header color based on node type
    const headerBg = isStart ? '#05966910' : isEnd ? '#dc262610' : isCondition ? '#d9770610' : isApproval ? '#7c3aed10' : undefined;
    const headerColor = isStart ? '#059669' : isEnd ? '#dc2626' : isCondition ? '#d97706' : isApproval ? '#7c3aed' : 'var(--text-primary)';
    const headerIcon = isStart ? 'bi-lightning-charge-fill' : isEnd ? 'bi-flag-fill' : isCondition ? 'bi-diamond-fill' : isApproval ? 'bi-person-check-fill' : 'bi-gear';

    // P12: key forces re-mount when switching nodes to clear stale form state
    return (
        <div className="node-editor" key={selectedNodeId}>
            {/* Header */}
            <div className="node-editor-header" style={{ background: headerBg }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <i className={`bi ${headerIcon}`} style={{ color: headerColor, fontSize: 18 }} />
                        <div>
                            <div style={{ fontWeight: 700, fontSize: 14, color: headerColor }}>
                                {node.name}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                                {isStart ? (triggerTypeLabels[node.triggerConfig?.type || 'manual']) : node.tool}
                            </div>
                        </div>
                    </div>
                    <button
                        onClick={() => selectNode(null)}
                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 16 }}
                    >
                        <i className="bi bi-x-lg" />
                    </button>
                </div>
            </div>

            {/* ── START Node: Trigger Config ── */}
            {isStart && (
                <div className="node-editor-section">
                    <div className="node-editor-section-title">
                        <i className="bi bi-lightning-charge" style={{ marginRight: 4 }} />
                        触发方式
                    </div>
                    <div className="node-editor-field">
                        <div className="node-editor-label">触发类型</div>
                        <select
                            className="node-editor-select"
                            value={node.triggerConfig?.type || 'manual'}
                            onChange={(e) =>
                                updateNode(node.id, {
                                    triggerConfig: { ...node.triggerConfig!, type: e.target.value as TriggerType },
                                })
                            }
                        >
                            {Object.entries(triggerTypeLabels).map(([key, label]) => (
                                <option key={key} value={key}>{label}</option>
                            ))}
                        </select>
                    </div>

                    {/* Manual input */}
                    {(node.triggerConfig?.type || 'manual') === 'manual' && (
                        <div className="node-editor-field">
                            <div className="node-editor-label">初始输入</div>
                            <textarea
                                className="node-editor-input"
                                rows={3}
                                placeholder="输入研究主题或关键词..."
                                value={node.triggerConfig?.manualInput || ''}
                                onChange={(e) =>
                                    updateNode(node.id, {
                                        triggerConfig: { ...node.triggerConfig!, manualInput: e.target.value },
                                    })
                                }
                                style={{ resize: 'vertical', fontFamily: 'inherit' }}
                            />
                        </div>
                    )}

                    {/* Schedule input */}
                    {node.triggerConfig?.type === 'schedule' && (
                        <>
                            <div className="node-editor-field">
                                <div className="node-editor-label">Cron 表达式</div>
                                <input
                                    className="node-editor-input"
                                    value={node.triggerConfig?.cron || '0 9 * * 1'}
                                    placeholder="0 9 * * 1"
                                    onChange={(e) =>
                                        updateNode(node.id, {
                                            triggerConfig: { ...node.triggerConfig!, cron: e.target.value },
                                        })
                                    }
                                />
                            </div>
                            <div className="node-editor-field">
                                <div className="node-editor-label">描述</div>
                                <input
                                    className="node-editor-input"
                                    value={node.triggerConfig?.cronDescription || ''}
                                    placeholder="每周一 9:00"
                                    onChange={(e) =>
                                        updateNode(node.id, {
                                            triggerConfig: { ...node.triggerConfig!, cronDescription: e.target.value },
                                        })
                                    }
                                />
                            </div>
                        </>
                    )}

                    {/* Event input */}
                    {node.triggerConfig?.type === 'event' && (
                        <div className="node-editor-field">
                            <div className="node-editor-label">事件来源</div>
                            <select
                                className="node-editor-select"
                                value={node.triggerConfig?.eventSource || 'pdf_upload'}
                                onChange={(e) =>
                                    updateNode(node.id, {
                                        triggerConfig: {
                                            ...node.triggerConfig!,
                                            eventSource: e.target.value as 'pdf_upload' | 'knowledge_update' | 'chat_message' | 'custom',
                                        },
                                    })
                                }
                            >
                                <option value="pdf_upload">新 PDF 上传</option>
                                <option value="knowledge_update">知识库更新</option>
                                <option value="chat_message">对话消息</option>
                                <option value="custom">自定义事件</option>
                            </select>
                        </div>
                    )}

                    {/* Webhook input */}
                    {node.triggerConfig?.type === 'webhook' && (
                        <div className="node-editor-field">
                            <div className="node-editor-label">端点路径</div>
                            <input
                                className="node-editor-input"
                                value={node.triggerConfig?.webhookPath || '/workflow/trigger'}
                                onChange={(e) =>
                                    updateNode(node.id, {
                                        triggerConfig: { ...node.triggerConfig!, webhookPath: e.target.value },
                                    })
                                }
                            />
                        </div>
                    )}

                    {/* Module input */}
                    {node.triggerConfig?.type === 'module' && (
                        <div className="node-editor-field">
                            <div className="node-editor-label">来源模块</div>
                            <select
                                className="node-editor-select"
                                value={node.triggerConfig?.moduleSource || 'chat'}
                                onChange={(e) =>
                                    updateNode(node.id, {
                                        triggerConfig: {
                                            ...node.triggerConfig!,
                                            moduleSource: e.target.value as 'chat' | 'pdf_reader' | 'knowledge_base' | 'terminology',
                                        },
                                    })
                                }
                            >
                                <option value="chat">智能对话</option>
                                <option value="pdf_reader">PDF 阅读</option>
                                <option value="knowledge_base">知识库</option>
                                <option value="terminology">术语查询</option>
                            </select>
                        </div>
                    )}
                </div>
            )}

            {/* ── END Node: Output Config ── */}
            {isEnd && (
                <div className="node-editor-section">
                    <div className="node-editor-section-title">
                        <i className="bi bi-flag" style={{ marginRight: 4 }} />
                        完成动作
                    </div>
                    <div className="node-editor-field">
                        <div className="node-editor-label">输出动作</div>
                        <select
                            className="node-editor-select"
                            value={node.endConfig?.outputAction || 'notify'}
                            onChange={(e) =>
                                updateNode(node.id, {
                                    endConfig: {
                                        ...node.endConfig!,
                                        outputAction: e.target.value as 'notify' | 'save_knowledge' | 'download' | 'none',
                                    },
                                })
                            }
                        >
                            <option value="notify">发送通知</option>
                            <option value="save_knowledge">存入知识库</option>
                            <option value="download">下载文件</option>
                            <option value="none">无动作</option>
                        </select>
                    </div>
                    {node.endConfig?.outputAction === 'notify' && (
                        <div className="node-editor-field">
                            <div className="node-editor-label">通知消息</div>
                            <input
                                className="node-editor-input"
                                value={node.endConfig?.notifyMessage || '工作流执行完成'}
                                onChange={(e) =>
                                    updateNode(node.id, {
                                        endConfig: { ...node.endConfig!, notifyMessage: e.target.value },
                                    })
                                }
                            />
                        </div>
                    )}
                    {node.endConfig?.outputAction === 'download' && (
                        <div className="node-editor-field">
                            <div className="node-editor-label">下载格式</div>
                            <select
                                className="node-editor-select"
                                value={node.endConfig?.downloadFormat || 'json'}
                                onChange={(e) =>
                                    updateNode(node.id, {
                                        endConfig: {
                                            ...node.endConfig!,
                                            downloadFormat: e.target.value as 'json' | 'csv' | 'markdown' | 'bibtex',
                                        },
                                    })
                                }
                            >
                                <option value="json">JSON</option>
                                <option value="csv">CSV</option>
                                <option value="markdown">Markdown</option>
                                <option value="bibtex">BibTeX</option>
                            </select>
                        </div>
                    )}
                </div>
            )}

            {/* ── CONDITION Node: Expression Editor ── */}
            {isCondition && (
                <div className="node-editor-section">
                    <div className="node-editor-section-title">
                        <i className="bi bi-diamond" style={{ marginRight: 4 }} />
                        条件表达式
                    </div>
                    <div className="node-editor-field">
                        <div className="node-editor-label">判断字段</div>
                        <input
                            className="node-editor-input"
                            placeholder="例如: results.length"
                            value={node.conditionConfig?.field || ''}
                            onChange={(e) =>
                                updateNode(node.id, {
                                    conditionConfig: { ...node.conditionConfig!, field: e.target.value },
                                })
                            }
                        />
                    </div>
                    <div className="node-editor-field">
                        <div className="node-editor-label">运算符</div>
                        <select
                            className="node-editor-select"
                            value={node.conditionConfig?.operator || 'not_empty'}
                            onChange={(e) =>
                                updateNode(node.id, {
                                    conditionConfig: {
                                        ...node.conditionConfig!,
                                        operator: e.target.value as 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt' | 'is_empty' | 'not_empty',
                                    },
                                })
                            }
                        >
                            <option value="equals">等于</option>
                            <option value="not_equals">不等于</option>
                            <option value="contains">包含</option>
                            <option value="gt">大于</option>
                            <option value="lt">小于</option>
                            <option value="is_empty">为空</option>
                            <option value="not_empty">不为空</option>
                        </select>
                    </div>
                    {!['is_empty', 'not_empty'].includes(node.conditionConfig?.operator || '') && (
                        <div className="node-editor-field">
                            <div className="node-editor-label">比较值</div>
                            <input
                                className="node-editor-input"
                                placeholder="比较值"
                                value={node.conditionConfig?.value || ''}
                                onChange={(e) =>
                                    updateNode(node.id, {
                                        conditionConfig: { ...node.conditionConfig!, value: e.target.value },
                                    })
                                }
                            />
                        </div>
                    )}
                </div>
            )}

            {/* ── APPROVAL Node: Config ── */}
            {isApproval && (
                <div className="node-editor-section">
                    <div className="node-editor-section-title">
                        <i className="bi bi-person-check" style={{ marginRight: 4 }} />
                        审批配置
                    </div>
                    <div className="node-editor-field">
                        <div className="node-editor-label">提示信息</div>
                        <input
                            className="node-editor-input"
                            placeholder="例如: 请确认是否继续执行下一步。"
                            value={node.approvalConfig?.prompt || ''}
                            onChange={(e) =>
                                updateNode(node.id, {
                                    approvalConfig: { ...node.approvalConfig!, prompt: e.target.value },
                                })
                            }
                        />
                    </div>
                    <div className="node-editor-field">
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
                            <input
                                type="checkbox"
                                checked={node.approvalConfig?.requireInput || false}
                                onChange={(e) =>
                                    updateNode(node.id, {
                                        approvalConfig: { ...node.approvalConfig!, requireInput: e.target.checked },
                                    })
                                }
                            />
                            需要用户输入额外信息
                        </label>
                    </div>
                    {node.approvalConfig?.requireInput && (
                        <>
                            <div className="node-editor-field">
                                <div className="node-editor-label">输入标签</div>
                                <input
                                    className="node-editor-input"
                                    placeholder="输入框标题"
                                    value={node.approvalConfig?.inputLabel || ''}
                                    onChange={(e) =>
                                        updateNode(node.id, {
                                            approvalConfig: { ...node.approvalConfig!, inputLabel: e.target.value },
                                        })
                                    }
                                />
                            </div>
                            <div className="node-editor-field">
                                <div className="node-editor-label">提示语 (Placeholder)</div>
                                <input
                                    className="node-editor-input"
                                    placeholder="请输入内容..."
                                    value={node.approvalConfig?.inputPlaceholder || ''}
                                    onChange={(e) =>
                                        updateNode(node.id, {
                                            approvalConfig: { ...node.approvalConfig!, inputPlaceholder: e.target.value },
                                        })
                                    }
                                />
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* ── Standard Tool Parameters ── */}
            {!isStart && !isEnd && !isCondition && toolDef && (
                <div className="node-editor-section">
                    <div className="node-editor-section-title">
                        <i className="bi bi-box-seam" style={{ marginRight: 4 }} />
                        节点输出配置
                    </div>
                    <div className="node-editor-field">
                        <div className="node-editor-label">全局变量名 (可选)</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
                            将此节点的执行结果保存为全局变量，下游可通过 <code>{`{{变量名}}`}</code> 引用
                        </div>
                        <input
                            className="node-editor-input"
                            type="text"
                            value={node.outputVariable || ''}
                            placeholder="例如: search_results"
                            onChange={(e) => updateNode(node.id, { outputVariable: e.target.value })}
                        />
                    </div>
                </div>
            )}

            {!isStart && !isEnd && !isCondition && toolDef && (
                <div className="node-editor-section">
                    <div className="node-editor-section-title">参数配置</div>
                    {toolDef.params.map((param) => {
                        const paramValue = node.params[param.name] as string | number | boolean | undefined;
                        const defaultVal = param.default as string | number | boolean | undefined;

                        let inputElement = null;

                        if (param.type === 'model_select') {
                            const enabledProviders = providers.filter(p => p.enabled);
                            inputElement = (
                                <select
                                    className="node-editor-select"
                                    value={String(paramValue ?? defaultVal ?? '')}
                                    onChange={(e) => handleParamChange(param.name, e.target.value)}
                                >
                                    <option value="">请选择大模型...</option>
                                    {enabledProviders.map(provider => {
                                        const enabledModels = provider.models.filter(m => m.enabled !== false);
                                        if (enabledModels.length === 0) return null;
                                        return (
                                            <optgroup key={provider.id} label={provider.name}>
                                                {enabledModels.map(m => (
                                                    <option key={`${provider.id}/${m.id}`} value={`${provider.id}/${m.id}`}>
                                                        {m.name || m.id}
                                                    </option>
                                                ))}
                                            </optgroup>
                                        );
                                    })}
                                </select>
                            );
                        } else if (param.type === 'select') {
                            inputElement = (
                                <select
                                    className="node-editor-select"
                                    value={String(paramValue ?? defaultVal ?? '')}
                                    onChange={(e) => handleParamChange(param.name, e.target.value)}
                                >
                                    <option value="">选择...</option>
                                    {param.options?.map((opt) => (
                                        <option key={opt} value={opt}>{opt}</option>
                                    ))}
                                </select>
                            );
                        } else if (param.type === 'boolean') {
                            inputElement = (
                                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
                                    <input
                                        type="checkbox"
                                        checked={Boolean(paramValue ?? defaultVal)}
                                        onChange={(e) => handleParamChange(param.name, e.target.checked)}
                                    />
                                    {param.description || param.name}
                                </label>
                            );
                        } else if (param.type === 'number') {
                            inputElement = (
                                <input
                                    className="node-editor-input"
                                    type="number"
                                    value={String(paramValue ?? defaultVal ?? '')}
                                    placeholder={param.description}
                                    onChange={(e) => handleParamChange(param.name, Number(e.target.value) || undefined)}
                                />
                            );
                        } else {
                            const handleInsertVar = (varStr: string) => {
                                const current = String(paramValue ?? '');
                                handleParamChange(param.name, current + varStr);
                            };

                            // Textarea for multi-line support (prompt / system_prompt)
                            if (param.name === 'prompt' || param.name === 'system_prompt') {
                                inputElement = (
                                    <div style={{ position: 'relative' }}>
                                        <InlineVariableInput
                                            value={String(paramValue ?? '')}
                                            onChange={(val) => handleParamChange(param.name, val)}
                                            nodeId={node.id}
                                            multiline
                                            placeholder={param.description || '支持 {{node-id.output.field}} 变量注入'}
                                        />
                                        <div style={{ position: 'absolute', top: 4, right: 4 }}>
                                            <VariableSelector onSelect={handleInsertVar} nodeId={node.id} />
                                        </div>
                                    </div>
                                );
                            } else {
                                inputElement = (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <InlineVariableInput
                                            value={String(paramValue ?? '')}
                                            onChange={(val) => handleParamChange(param.name, val)}
                                            nodeId={node.id}
                                            placeholder={param.description || '支持 {{node-id.output.field}} 注入'}
                                        />
                                        <VariableSelector onSelect={handleInsertVar} nodeId={node.id} />
                                    </div>
                                );
                            }
                        }

                        return (
                            <div key={param.name} className="node-editor-field">
                                <div className="node-editor-label">
                                    {param.name}
                                    {param.required && <span style={{ color: '#ef4444', marginLeft: 2 }}>*</span>}
                                </div>
                                {inputElement}
                            </div>
                        );
                    })}
                </div>
            )}

            {/* ── Execution Config (not for START/END) ── */}
            {!isStart && !isEnd && (
                <div className="node-editor-section">
                    <div className="node-editor-section-title">执行配置</div>
                    <div className="node-editor-field">
                        <div className="node-editor-label">超时时间（秒）</div>
                        <input
                            className="node-editor-input"
                            type="number"
                            value={node.execution.timeout ?? 30}
                            onChange={(e) =>
                                updateNode(node.id, {
                                    execution: { ...node.execution, timeout: Number(e.target.value) || 30 },
                                })
                            }
                        />
                    </div>
                    <div className="node-editor-field">
                        <div className="node-editor-label">重试次数</div>
                        <input
                            className="node-editor-input"
                            type="number"
                            value={node.execution.retries ?? 0}
                            min={0}
                            max={5}
                            onChange={(e) =>
                                updateNode(node.id, {
                                    execution: { ...node.execution, retries: Number(e.target.value) || 0 },
                                })
                            }
                        />
                    </div>
                </div>
            )}

            {/* Output Preview */}
            {!!node.result && (
                <div className="node-editor-section">
                    <div className="node-editor-section-title">执行结果</div>
                    <pre style={{
                        fontSize: 11, color: 'var(--text-secondary)', background: 'var(--background-tertiary)',
                        padding: 10, borderRadius: 8, overflow: 'auto', maxHeight: 200,
                        whiteSpace: 'pre-wrap', wordBreak: 'break-all',
                    }}>
                        {JSON.stringify(node.result, null, 2)}
                    </pre>
                </div>
            )}

            {/* Error Display */}
            {node.error && (
                <div className="node-editor-section">
                    <div style={{ fontSize: 12, color: '#ef4444', padding: 10, background: '#ef444410', borderRadius: 8 }}>
                        <i className="bi bi-exclamation-triangle-fill" style={{ marginRight: 6 }} />
                        {node.error}
                    </div>
                </div>
            )}

            {/* Actions */}
            <div className="node-editor-section" style={{ display: 'flex', gap: 8 }}>
                <button
                    onClick={() => { setNodeStatus(node.id, 'pending'); }}
                    style={{
                        flex: 1, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-primary)',
                        background: 'var(--background-tertiary)', color: 'var(--text-primary)', fontSize: 12,
                        fontWeight: 600, cursor: 'pointer',
                    }}
                >
                    <i className="bi bi-arrow-counterclockwise" style={{ marginRight: 4 }} />
                    重置
                </button>
                {/* Don't allow deleting the default START node */}
                {node.id !== 'start-node' && (
                    <button
                        onClick={handleDelete}
                        style={{
                            padding: '8px 12px', borderRadius: 8, border: '1px solid #ef444430',
                            background: '#ef444410', color: '#ef4444', fontSize: 12,
                            fontWeight: 600, cursor: 'pointer',
                        }}
                    >
                        <i className="bi bi-trash3" />
                    </button>
                )}
            </div>

            {/* AI Assistant */}
            <AiAssistantArea
                node={node}
                onUpdate={(newParams) => updateNode(node.id, { params: { ...node.params, ...newParams }, error: undefined })}
            />
        </div>
    );
}
