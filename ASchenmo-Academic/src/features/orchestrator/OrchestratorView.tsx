/**
 * OrchestratorView — Academic Orchestrator powered by LangGraph.
 *
 * Three-column layout with validation enforcement:
 *   Left:    ToolPalette (draggable tools, triggers first)
 *   Center:  WorkflowCanvas (React Flow with START → ... → END)
 *   Right:   NodeEditor (selected node params)
 *   Bottom:  ExecutionMonitor (log & progress)
 */

import { useEffect, useRef, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import ToolPalette from './components/ToolPalette';
import WorkflowCanvas from './components/WorkflowCanvas';
import NodeEditor from './components/NodeEditor';
import ExecutionMonitor from './components/ExecutionMonitor';
import { useOrchestratorStore } from '../../stores/useOrchestratorStore';

import { executeWorkflow } from '../../services/workflowExecutor';
import type { ValidationError } from '../../types/orchestrator';
import './orchestrator.css';

export default function OrchestratorView() {
    const store = useOrchestratorStore();
    const { workflow, isExecuting, selectedNodeId, validationErrors, savedWorkflows } = store;
    // Ensure savedWorkflows is always an array
    const safeSavedWorkflows = Array.isArray(savedWorkflows) ? savedWorkflows : [];
    const [showValidation, setShowValidation] = useState(false);
    const [showPresets, setShowPresets] = useState(false);
    const workflowMenuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!showPresets) return;

        const handlePointerDown = (event: MouseEvent) => {
            const target = event.target as Node | null;
            if (!target || workflowMenuRef.current?.contains(target)) return;

            if (import.meta.env.DEV) {
                console.debug('[Orchestrator] Closing workflow menu due to outside click');
            }
            setShowPresets(false);
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;

            if (import.meta.env.DEV) {
                console.debug('[Orchestrator] Closing workflow menu via Escape key');
            }
            setShowPresets(false);
        };

        window.addEventListener('pointerdown', handlePointerDown);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('pointerdown', handlePointerDown);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [showPresets]);

    const toggleWorkflowMenu = () => {
        setShowPresets((prev) => {
            const next = !prev;
            if (import.meta.env.DEV) {
                console.debug('[Orchestrator] Workflow menu toggled', {
                    prev,
                    next,
                    savedCount: safeSavedWorkflows.length,
                });
            }
            return next;
        });
    };

    const handleRun = async () => {
        if (workflow.nodes.length === 0) return;

        // Validate before executing
        const errors = store.validateWorkflow();
        const hasBlocking = errors.some((e: ValidationError) => e.level === 'error');
        if (hasBlocking) {
            setShowValidation(true);
            return;
        }
        setShowValidation(false);

        store.resetAllNodeStatus();
        store.clearExecutionLog();
        store.startExecution();

        try {
            await executeWorkflow(workflow, {
                onNodeStart: (nodeId) => store.setNodeStatus(nodeId, 'running'),
                onNodeSuccess: (nodeId, result) => store.setNodeStatus(nodeId, 'success', result),
                onNodeError: (nodeId, error) => store.setNodeStatus(nodeId, 'error', undefined, error),
                onNodePending: (nodeId) => store.setPendingApproval(nodeId),
                onComplete: () => {
                    store.stopExecution();
                    store.setPendingApproval(null);
                },
                onEvent: (event) => store.addExecutionEvent(event),
            });
        } catch (err) {
            console.error('[Orchestrator] Execution failed:', err);
            store.stopExecution();
            store.setPendingApproval(null);
        }
    };

    const handleResume = async (action: 'approve' | 'reject', userInput: string) => {
        const nodeId = store.pendingApprovalNodeId;
        if (!nodeId) return;

        store.startExecution(); // Resume execution state
        store.setPendingApproval(null); // Clear pending state

        try {
            const { resumeWorkflowAtNode } = await import('../../services/workflowExecutor');
            await resumeWorkflowAtNode(workflow, nodeId, action, userInput, {
                onNodeStart: (nodeId) => store.setNodeStatus(nodeId, 'running'),
                onNodeSuccess: (nodeId, result) => store.setNodeStatus(nodeId, 'success', result),
                onNodeError: (nodeId, error) => store.setNodeStatus(nodeId, 'error', undefined, error),
                onNodePending: (nodeId) => store.setPendingApproval(nodeId),
                onComplete: () => {
                    store.stopExecution();
                    store.setPendingApproval(null);
                },
                onEvent: (event) => store.addExecutionEvent(event),
            });
        } catch (err) {
            console.error('[Orchestrator] Resume failed:', err);
            store.stopExecution();
            store.setPendingApproval(null);
        }
    };

    const handleNewWorkflow = () => {
        // Store automatically creates a START node
        store.setWorkflow({
            id: `wf-${Date.now()}`,
            name: '新建工作流',
            description: '从触发器开始，拖拽工具构建研究流程',
            nodes: [{
                id: 'start-node',
                type: 'start',
                name: '开始',
                tool: 'trigger_manual',
                params: { input_text: '', input_type: 'text' },
                position: { x: 300, y: 60 },
                execution: { mode: 'sync', timeout: 30, retries: 0 },
                output: { format: 'json', display: 'inline' },
                triggerConfig: { type: 'manual', manualInput: '' },
                status: 'pending',
            }],
            edges: [],
            config: {
                defaultModel: 'deepseek-v3',
                maxConcurrency: 3,
                timeout: 300,
                errorHandling: 'continue',
            },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            version: 1,
        });
        setShowValidation(false);
    };

    // Node counts
    const hasStart = workflow.nodes.some(n => n.type === 'start');
    const hasEnd = workflow.nodes.some(n => n.type === 'end');
    const completedCount = workflow.nodes.filter((n) => n.status === 'success').length;
    const totalCount = workflow.nodes.length;

    return (
        <ReactFlowProvider>
            <div className="orchestrator-layout">
                {/* ── Header ── */}
                <header className="orchestrator-header">
                    <h2 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-primary)', margin: 0 }}>
                        <i className="bi bi-boxes" style={{ color: '#e11d48' }} />
                        学术编排器
                        <span style={{
                            fontSize: 10, padding: '2px 8px', borderRadius: 999,
                            background: '#e11d4820', color: '#e11d48', fontWeight: 500,
                        }}>
                            LangGraph
                        </span>

                        {/* Validation status badges */}
                        {hasStart && (
                            <span style={{
                                fontSize: 9, padding: '2px 7px', borderRadius: 999,
                                background: '#10b98120', color: '#10b981', fontWeight: 600,
                            }}>
                                ⚡ START
                            </span>
                        )}
                        {hasEnd && (
                            <span style={{
                                fontSize: 9, padding: '2px 7px', borderRadius: 999,
                                background: '#dc262620', color: '#dc2626', fontWeight: 600,
                            }}>
                                🏁 END
                            </span>
                        )}

                        {totalCount > 0 && (
                            <span style={{
                                fontSize: 11, color: 'var(--text-muted)', fontWeight: 400,
                                marginLeft: 4,
                            }}>
                                {workflow.name} · {totalCount} 节点
                                {isExecuting && ` · 执行中 ${completedCount}/${totalCount}`}
                            </span>
                        )}
                    </h2>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <button
                            onClick={handleNewWorkflow}
                            style={{
                                padding: '7px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                                background: 'var(--background-tertiary)', color: 'var(--text-secondary)',
                                border: '1px solid var(--border-primary)', cursor: 'pointer',
                            }}
                        >
                            <i className="bi bi-plus-lg" style={{ marginRight: 4 }} />
                            新建
                        </button>

                        <button
                            onClick={() => {
                                store.saveCurrentWorkflow();
                                // Optional visual feedback
                                const btn = document.getElementById('save-wf-btn');
                                if (btn) {
                                    btn.innerHTML = '<i class="bi bi-check2"></i> 已保存';
                                    btn.style.color = '#10b981';
                                    setTimeout(() => {
                                        btn.innerHTML = '<i class="bi bi-floppy" style="margin-right: 4px;"></i>保存';
                                        btn.style.color = 'var(--text-secondary)';
                                    }, 2000);
                                }
                            }}
                            id="save-wf-btn"
                            style={{
                                padding: '7px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                                background: 'var(--background-tertiary)', color: 'var(--text-secondary)',
                                border: '1px solid var(--border-primary)', cursor: 'pointer',
                                transition: 'all 0.2s',
                            }}
                        >
                            <i className="bi bi-floppy" style={{ marginRight: 4 }} />
                            保存
                        </button>

                        <div ref={workflowMenuRef} style={{ position: 'relative', zIndex: 1100 }}>
                            <button
                                onClick={toggleWorkflowMenu}
                                style={{
                                    padding: '7px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                                    background: 'var(--background-tertiary)', color: 'var(--text-secondary)',
                                    border: '1px solid var(--border-primary)', cursor: 'pointer',
                                }}
                            >
                                <i className="bi bi-folder2-open" style={{ marginRight: 4 }} />
                                我的工作流
                            </button>
                            {showPresets && (
                                <div style={{
                                    position: 'absolute', top: '100%', right: 0, marginTop: 6, zIndex: 1200,
                                    background: 'var(--background-primary)', border: '1px solid var(--border-primary)',
                                    borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', minWidth: 260,
                                    maxHeight: 300, overflowY: 'auto',
                                }}>
                                    <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-primary)', fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                                        已保存的工作流 ({safeSavedWorkflows.length})
                                    </div>
                                    {safeSavedWorkflows.length === 0 ? (
                                        <div style={{ padding: '20px', textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>暂无记录，请先点击保存</div>
                                    ) : (
                                        safeSavedWorkflows.map(w => (
                                            <div key={w.id} style={{
                                                padding: '8px 12px', borderBottom: '1px solid var(--border-primary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                background: w.id === workflow.id ? 'var(--background-secondary)' : 'transparent',
                                            }}>
                                                <div
                                                    style={{ flex: 1, cursor: 'pointer' }}
                                                    onClick={() => { store.loadWorkflow(w.id); setShowPresets(false); }}
                                                >
                                                    <div style={{ fontSize: 13, fontWeight: Math.max(500, w.id === workflow.id ? 700 : 400), color: 'var(--text-primary)' }}>
                                                        {w.name} {w.id === workflow.id && <span style={{ fontSize: 10, color: '#10b981', marginLeft: 4 }}>(当前)</span>}
                                                    </div>
                                                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{new Date(w.updatedAt).toLocaleString()}</div>
                                                </div>
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); store.deleteSavedWorkflow(w.id); }}
                                                    style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 6, borderRadius: 4 }}
                                                    title="删除"
                                                >
                                                    <i className="bi bi-trash3" />
                                                </button>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}
                        </div>

                        <div style={{ width: 1, height: 20, background: 'var(--border-primary)', margin: '0 4px' }} />

                        <button
                            onClick={() => store.toggleExecutionMonitor()}
                            style={{
                                padding: '7px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                                background: 'var(--background-tertiary)', color: 'var(--text-secondary)',
                                border: '1px solid var(--border-primary)', cursor: 'pointer',
                            }}
                        >
                            <i className="bi bi-terminal" style={{ marginRight: 4 }} />
                            日志
                        </button>

                        <button
                            onClick={handleRun}
                            disabled={isExecuting || totalCount === 0}
                            style={{
                                padding: '7px 18px', borderRadius: 8, fontSize: 12, fontWeight: 700,
                                background: isExecuting ? '#6b7280' : totalCount === 0 ? '#6b728050' : '#e11d48',
                                color: '#fff', border: 'none', cursor: isExecuting || totalCount === 0 ? 'not-allowed' : 'pointer',
                                transition: 'all 0.15s',
                            }}
                        >
                            {isExecuting ? (
                                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <span style={{
                                        width: 14, height: 14, border: '2px solid #ffffff40',
                                        borderTop: '2px solid #fff', borderRadius: '50%',
                                        display: 'inline-block', animation: 'spin 1s linear infinite',
                                    }} />
                                    运行中
                                </span>
                            ) : (
                                <span>
                                    <i className="bi bi-play-fill" style={{ marginRight: 4 }} />
                                    执行工作流
                                </span>
                            )}
                        </button>
                    </div>
                </header>

                {/* ── Validation Errors Banner ── */}
                {showValidation && validationErrors.length > 0 && (
                    <div style={{
                        padding: '10px 20px',
                        background: validationErrors.some(e => e.level === 'error') ? '#ef444415' : '#f59e0b15',
                        borderBottom: '1px solid var(--border-primary)',
                        display: 'flex', flexDirection: 'column', gap: 4,
                    }}>
                        {validationErrors.map((err, i) => (
                            <div key={i} style={{
                                fontSize: 12, display: 'flex', alignItems: 'center', gap: 8,
                                color: err.level === 'error' ? '#ef4444' : '#f59e0b',
                            }}>
                                <i className={`bi ${err.level === 'error' ? 'bi-x-circle-fill' : 'bi-exclamation-triangle-fill'}`} />
                                {err.message}
                            </div>
                        ))}
                        <button
                            onClick={() => setShowValidation(false)}
                            style={{
                                alignSelf: 'flex-end', padding: '4px 10px', borderRadius: 6,
                                border: 'none', background: 'var(--background-tertiary)',
                                color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer',
                            }}
                        >
                            关闭
                        </button>
                    </div>
                )}

                {/* ── Body ── */}
                <div className="orchestrator-body">
                    {/* ━━━ Left Column: Tool Palette ━━━━━━━━ */}
                    <div className="orchestrator-sidebar left-sidebar flex flex-col">
                        <div className="flex-1 overflow-y-auto">
                            <ToolPalette />
                        </div>
                    </div>
                    <WorkflowCanvas />
                    {selectedNodeId && <NodeEditor />}
                </div>

                {/* ── Execution Monitor ── */}
                <ExecutionMonitor onResume={handleResume} />
            </div>
        </ReactFlowProvider>
    );
}
