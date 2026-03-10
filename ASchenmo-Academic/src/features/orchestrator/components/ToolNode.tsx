/**
 * ToolNode — Custom React Flow node for the orchestrator canvas.
 *
 * Renders different visual styles for:
 *   START: Rounded green pill with ⚡, source handle only
 *   END:   Rounded red pill with 🏁, target handle only
 *   CONDITION: Diamond shape with ◇, dual output handles (true/false)
 *   TOOL:  Standard card with icon, status, and bidirectional handles
 */

import { memo, useCallback } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeStatus } from '../../../types/orchestrator';
import { useOrchestratorStore } from '../../../stores/useOrchestratorStore';
import { executeSingleNode } from '../../../services/workflowExecutor';

interface ToolNodeData {
    name: string;
    tool: string;
    nodeType: 'start' | 'end' | 'condition' | 'loop' | 'tool';
    icon: string;
    iconBg: string;
    iconColor: string;
    status: NodeStatus;
    duration?: number;
    error?: string;
    resultPreview?: string;
    selected?: boolean;
    triggerType?: string;
}

const statusDisplay: Record<NodeStatus, { icon: string; color: string }> = {
    pending: { icon: 'bi-circle', color: '#64748b' },
    running: { icon: 'bi-arrow-repeat', color: '#3b82f6' },
    success: { icon: 'bi-check-circle-fill', color: '#10b981' },
    error: { icon: 'bi-x-circle-fill', color: '#ef4444' },
    skipped: { icon: 'bi-dash-circle', color: '#94a3b8' },
};

function ToolNodeComponent({ data, id }: { data: ToolNodeData; id: string }) {
    const st = statusDisplay[data.status] || statusDisplay.pending;
    const nodeType = data.nodeType || 'tool';
    const store = useOrchestratorStore();

    const handleRunSingle = useCallback(async (e: React.MouseEvent) => {
        e.stopPropagation();
        const { workflow, setNodeStatus, addExecutionEvent } = store;

        // Cannot execute isolated END easily with this logic
        if (nodeType === 'end') return;

        // Execute via executor
        await executeSingleNode(workflow, id, {
            onNodePending: (nodeId) => setNodeStatus(nodeId, 'pending'),
            onNodeStart: (nodeId) => setNodeStatus(nodeId, 'running'),
            onNodeSuccess: (nodeId, result) => setNodeStatus(nodeId, 'success', result),
            onNodeError: (nodeId, error) => setNodeStatus(nodeId, 'error', undefined, error),
            onComplete: () => { },
            onEvent: (event) => addExecutionEvent(event),
        });
    }, [store, nodeType, id]);

    // ── START Node ──
    if (nodeType === 'start') {
        return (
            <div
                className={`tool-node tool-node--start ${data.selected ? 'selected' : ''} status-${data.status}`}
                style={{
                    background: 'linear-gradient(135deg, #059669, #10b981)',
                    border: data.selected ? '2px solid #34d399' : '2px solid #059669',
                    borderRadius: 24,
                    minWidth: 160,
                    padding: 0,
                }}
            >
                <div className="tool-node-header" style={{ padding: '12px 18px', justifyContent: 'center' }}>
                    <div
                        className="tool-node-icon"
                        style={{ background: '#ffffff30', color: '#fff', borderRadius: '50%', width: 36, height: 36, fontSize: 17 }}
                    >
                        <i className="bi bi-lightning-charge-fill" />
                    </div>
                    <div className="tool-node-info">
                        <div className="tool-node-name" style={{ color: '#fff' }}>{data.name}</div>
                        <div className="tool-node-tool" style={{ color: '#d1fae5', fontSize: 10 }}>
                            {data.triggerType || '手动触发'}
                        </div>
                    </div>
                    <div className="tool-node-status" style={{ color: data.status === 'pending' ? '#d1fae5' : st.color }}>
                        <i className={`bi ${st.icon} ${data.status === 'running' ? 'animate-spin' : ''}`} />
                    </div>
                </div>
                {/* START only has source (right) handle */}
                <Handle type="source" position={Position.Right} style={{ background: '#fff', border: '2px solid #059669' }} />
            </div>
        );
    }

    // ── END Node ──
    if (nodeType === 'end') {
        return (
            <div
                className={`tool-node tool-node--end ${data.selected ? 'selected' : ''} status-${data.status}`}
                style={{
                    background: 'linear-gradient(135deg, #dc2626, #ef4444)',
                    border: data.selected ? '2px solid #f87171' : '2px solid #dc2626',
                    borderRadius: 24,
                    minWidth: 160,
                    padding: 0,
                }}
            >
                {/* END only has target (left) handle */}
                <Handle type="target" position={Position.Left} style={{ background: '#fff', border: '2px solid #dc2626' }} />
                <div className="tool-node-header" style={{ padding: '12px 18px', justifyContent: 'center' }}>
                    <div
                        className="tool-node-icon"
                        style={{ background: '#ffffff30', color: '#fff', borderRadius: '50%', width: 36, height: 36, fontSize: 17 }}
                    >
                        <i className="bi bi-flag-fill" />
                    </div>
                    <div className="tool-node-info">
                        <div className="tool-node-name" style={{ color: '#fff' }}>{data.name}</div>
                        <div className="tool-node-tool" style={{ color: '#fecaca', fontSize: 10 }}>
                            工作流终止
                        </div>
                    </div>
                    <div className="tool-node-status" style={{ color: data.status === 'pending' ? '#fecaca' : st.color }}>
                        <i className={`bi ${st.icon} ${data.status === 'running' ? 'animate-spin' : ''}`} />
                    </div>
                </div>
            </div>
        );
    }

    // ── CONDITION Node (Diamond shape via CSS transform) ──
    if (nodeType === 'condition') {
        return (
            <div
                className={`tool-node tool-node--condition ${data.selected ? 'selected' : ''} status-${data.status}`}
                style={{
                    background: 'linear-gradient(135deg, #d97706, #f59e0b)',
                    border: data.selected ? '2px solid #fbbf24' : '2px solid #d97706',
                    borderRadius: 12,
                    minWidth: 170,
                    padding: 0,
                }}
            >
                <Handle type="target" position={Position.Left} style={{ background: '#fff', border: '2px solid #d97706' }} />
                <div className="tool-node-header" style={{ padding: '10px 14px' }}>
                    <div
                        className="tool-node-icon"
                        style={{ background: '#ffffff30', color: '#fff', borderRadius: 6, width: 32, height: 32, fontSize: 14 }}
                    >
                        <i className="bi bi-diamond-fill" />
                    </div>
                    <div className="tool-node-info">
                        <div className="tool-node-name" style={{ color: '#fff' }}>{data.name}</div>
                        <div className="tool-node-tool" style={{ color: '#fef3c7', fontSize: 10 }}>
                            条件分支
                        </div>
                    </div>
                </div>
                {/* Condition has two output handles: true (left-bottom) and false (right-bottom) */}
                <div style={{
                    display: 'flex', justifyContent: 'space-around', padding: '0 14px 8px',
                    fontSize: 9, color: '#fef3c7', fontWeight: 600,
                }}>
                    <span>✅ True</span>
                    <span>❌ False</span>
                </div>
                <Handle type="source" position={Position.Right} id="true" style={{ top: '30%', background: '#10b981', border: '2px solid #fff' }} />
                <Handle type="source" position={Position.Right} id="false" style={{ top: '70%', background: '#ef4444', border: '2px solid #fff' }} />
            </div>
        );
    }

    // ── Standard TOOL Node ──
    return (
        <div className={`tool-node ${data.selected ? 'selected' : ''} status-${data.status}`}>
            <Handle type="target" position={Position.Left} />

            <div className="tool-node-header">
                <div
                    className="tool-node-icon"
                    style={{ background: data.iconBg || '#6366f115', color: data.iconColor || '#6366f1' }}
                >
                    <i className={`bi ${data.icon || 'bi-gear'}`} />
                </div>
                <div className="tool-node-info" style={{ flex: 1 }}>
                    <div className="tool-node-name">{data.name}</div>
                    <div className="tool-node-tool">{data.tool}</div>
                </div>

                {/* Single Node Execution Button */}
                <button
                    onClick={handleRunSingle}
                    title="单独运行此节点"
                    style={{
                        background: 'transparent', border: 'none', cursor: 'pointer',
                        padding: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: data.status === 'running' ? st.color : 'var(--text-muted)',
                        borderRadius: '4px', marginLeft: 'auto',
                    }}
                    disabled={data.status === 'running'}
                >
                    <i className={`bi ${data.status === 'running' ? st.icon + ' animate-spin' : 'bi-play-fill'}`} style={{ fontSize: 16 }} />
                </button>
            </div>

            {(data.duration || data.error || data.resultPreview) && (
                <div className="tool-node-footer">
                    {data.status === 'error' && data.error
                        ? `❌ ${data.error}`
                        : data.duration
                            ? `✅ ${data.duration}s`
                            : data.resultPreview || ''}
                </div>
            )}

            <Handle type="source" position={Position.Right} />
        </div>
    );
}

export default memo(ToolNodeComponent);
