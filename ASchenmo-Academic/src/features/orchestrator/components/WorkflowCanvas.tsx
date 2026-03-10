/**
 * WorkflowCanvas — React Flow canvas for building and visualizing workflows.
 *
 * Supports drag-and-drop from ToolPalette, node connections, and live status updates.
 * Enforces LangGraph conventions: START → tools → END.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
    ReactFlow,
    Background,
    Controls,
    MiniMap,
    addEdge,
    reconnectEdge,
    useNodesState,
    useEdgesState,
    type Node,
    type Edge,
    type Connection,
    type OnConnect,
    type OnReconnect,
    type NodeTypes,
    type EdgeTypes,
    type ReactFlowInstance,
    BackgroundVariant,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import ToolNodeComponent from './ToolNode';
import MobiusEdge from './MobiusEdge';
import { NLToWorkflowInput } from './NLToWorkflowInput';
import { useOrchestratorStore } from '../../../stores/useOrchestratorStore';
import { getToolById, isTriggerTool, isEndTool } from '../../../services/toolRegistry';
import type { WorkflowNode, WorkflowEdge } from '../../../types/orchestrator';

// ─── Category Colors ─────────────────────────────────────────────────

const categoryColors: Record<string, { bg: string; color: string }> = {
    trigger: { bg: '#10b98120', color: '#10b981' },
    control: { bg: '#f59e0b20', color: '#f59e0b' },
    search: { bg: '#3b82f620', color: '#3b82f6' },
    terminology: { bg: '#8b5cf620', color: '#8b5cf6' },
    llm: { bg: '#f59e0b20', color: '#f59e0b' },
    data: { bg: '#10b98120', color: '#10b981' },
};

const triggerLabels: Record<string, string> = {
    trigger_manual: '手动触发',
    trigger_schedule: '定时触发',
    trigger_event: '事件触发',
    trigger_webhook: 'Webhook',
    trigger_module: '模块联动',
};

// ─── Custom Node Types Registration ──────────────────────────────────

const nodeTypes: NodeTypes = {
    toolNode: ToolNodeComponent,
};

const edgeTypes: EdgeTypes = {
    mobius: MobiusEdge,
};

// ─── Converter: WorkflowNode → React Flow Node ──────────────────────

function getNodeType(wn: WorkflowNode): 'start' | 'end' | 'condition' | 'loop' | 'tool' {
    if (wn.type === 'start') return 'start';
    if (wn.type === 'end') return 'end';
    if (wn.type === 'condition') return 'condition';
    if (wn.type === 'loop') return 'loop';
    return 'tool';
}

function toRFNode(wn: WorkflowNode, selectedIds: Set<string>): Node {
    const toolDef = wn.tool ? getToolById(wn.tool) : undefined;
    const colors = categoryColors[toolDef?.category || ''] || { bg: '#64748b15', color: '#64748b' };

    return {
        id: wn.id,
        type: 'toolNode',
        position: wn.position,
        selected: selectedIds.has(wn.id),
        data: {
            name: wn.name,
            tool: wn.tool || '',
            nodeType: getNodeType(wn),
            icon: toolDef?.icon || 'bi-gear',
            iconBg: colors.bg,
            iconColor: colors.color,
            status: wn.status,
            duration: wn.duration,
            error: wn.error,
            resultPreview: wn.result
                ? JSON.stringify(wn.result).slice(0, 60) + '...'
                : undefined,
            selected: selectedIds.has(wn.id),
            triggerType: wn.tool ? (triggerLabels[wn.tool] || wn.tool) : undefined,
        },
    };
}

function toRFEdge(we: WorkflowEdge): Edge {
    return {
        id: we.id,
        source: we.source,
        target: we.target,
        sourceHandle: we.sourceHandle,
        targetHandle: we.targetHandle,
        label: we.label,
        type: 'mobius',
        animated: false,
        style: { strokeWidth: 2 },
    };
}

// ─── Component ───────────────────────────────────────────────────────

let nodeCounter = 0;

export default function WorkflowCanvas() {
    const store = useOrchestratorStore();
    const rfInstance = useRef<ReactFlowInstance | null>(null);
    const selectedNodeSet = useMemo(() => {
        const fromMulti = store.selectedNodeIds?.length ? store.selectedNodeIds : [];
        if (fromMulti.length > 0) return new Set(fromMulti);
        return store.selectedNodeId ? new Set([store.selectedNodeId]) : new Set<string>();
    }, [store.selectedNodeIds, store.selectedNodeId]);

    // Convert store data to React Flow nodes/edges
    const rfNodes = useMemo(
        () => store.workflow.nodes.map((n) => toRFNode(n, selectedNodeSet)),
        [store.workflow.nodes, selectedNodeSet],
    );
    const rfEdges = useMemo(
        () => store.workflow.edges.map(toRFEdge),
        [store.workflow.edges],
    );

    const [nodes, setNodes, onNodesChange] = useNodesState(rfNodes);
    const [edges, setEdges, onEdgesChange] = useEdgesState(rfEdges);

    // Sync React Flow state back when store changes
    useEffect(() => { setNodes(rfNodes); }, [rfNodes, setNodes]);
    useEffect(() => { setEdges(rfEdges); }, [rfEdges, setEdges]);

    // ── Handle React Flow Node/Edge Deletion ──
    const onNodesDelete = useCallback((deleted: Node[]) => {
        deleted.forEach(node => store.removeNode(node.id));
    }, [store]);

    const onEdgesDelete = useCallback((deleted: Edge[]) => {
        deleted.forEach(edge => store.removeEdge(edge.id));
    }, [store]);

    const onReconnect: OnReconnect = useCallback((oldEdge, newConnection) => {
        if (!oldEdge.id || !newConnection.source || !newConnection.target) return;

        setEdges((eds) => reconnectEdge(oldEdge, newConnection, eds));
        store.updateEdgeConnection(oldEdge.id, {
            source: newConnection.source,
            target: newConnection.target,
            sourceHandle: newConnection.sourceHandle ?? undefined,
            targetHandle: newConnection.targetHandle ?? undefined,
            label: newConnection.sourceHandle === 'true' ? 'True'
                : newConnection.sourceHandle === 'false' ? 'False'
                    : undefined,
        });
    }, [setEdges, store]);

    // ── Connection handler ──
    const onConnect: OnConnect = useCallback(
        (connection: Connection) => {
            if (!connection.source || !connection.target) return;

            const edgeId = `e-${connection.source}-${connection.target}`;
            const newEdge: WorkflowEdge = {
                id: edgeId,
                source: connection.source,
                target: connection.target,
                sourceHandle: connection.sourceHandle ?? undefined,
                targetHandle: connection.targetHandle ?? undefined,
                edgeType: 'data',
                // Label condition branches
                label: connection.sourceHandle === 'true' ? 'True'
                    : connection.sourceHandle === 'false' ? 'False'
                        : undefined,
            };
            store.addEdge(newEdge);

            setEdges((eds) => addEdge({
                ...connection,
                id: edgeId,
                type: 'mobius',
                animated: false,
                style: { strokeWidth: 2 },
                label: newEdge.label,
            }, eds));
        },
        [store, setEdges],
    );

    // ── Node click → select ──
    const onNodeClick = useCallback(
        (event: React.MouseEvent, node: Node) => {
            if (event.shiftKey) {
                store.toggleNodeSelection(node.id);
                return;
            }
            store.selectNode(node.id);
        },
        [store],
    );

    // ── Pane click → deselect ──
    const onPaneClick = useCallback(() => {
        store.clearSelection();
    }, [store]);

    // ── Node drag stop → update position ──
    const onNodeDragStop = useCallback(
        (_: React.MouseEvent, node: Node) => {
            store.updateNode(node.id, { position: { x: node.position.x, y: node.position.y } });
        },
        [store],
    );

    // ── Drop handler (drag from ToolPalette) ──
    const onDrop = useCallback(
        (event: React.DragEvent) => {
            event.preventDefault();
            const toolId = event.dataTransfer.getData('application/orchestrator-tool');
            if (!toolId) return;

            const toolDef = getToolById(toolId);
            if (!toolDef) return;

            // Calculate position on the canvas
            const bounds = (event.target as HTMLElement).closest('.react-flow')?.getBoundingClientRect();
            if (!bounds) return;

            const position = rfInstance.current?.screenToFlowPosition({
                x: event.clientX - bounds.left,
                y: event.clientY - bounds.top,
            }) || { x: event.clientX - bounds.left, y: event.clientY - bounds.top };

            nodeCounter++;

            // Determine node type based on tool category
            let nodeType: WorkflowNode['type'] = 'tool';
            if (isTriggerTool(toolId)) nodeType = 'start';
            else if (isEndTool(toolId)) nodeType = 'end';
            else if (toolId === 'condition_branch') nodeType = 'condition';
            else if (toolId === 'loop_foreach') nodeType = 'loop';

            const newNode: WorkflowNode = {
                id: `node-${Date.now()}-${nodeCounter}`,
                type: nodeType,
                name: toolDef.name,
                tool: toolDef.id,
                params: Object.fromEntries(
                    toolDef.params
                        .filter((p) => p.default !== undefined)
                        .map((p) => [p.name, p.default]),
                ),
                position: { x: position.x, y: position.y },
                execution: { mode: 'sync', timeout: 30, retries: 0 },
                output: { format: 'json', display: 'inline' },
                // Add trigger config for START nodes
                ...(nodeType === 'start' ? {
                    triggerConfig: {
                        type: toolId === 'trigger_manual' ? 'manual' as const
                            : toolId === 'trigger_schedule' ? 'schedule' as const
                                : toolId === 'trigger_event' ? 'event' as const
                                    : toolId === 'trigger_webhook' ? 'webhook' as const
                                        : 'module' as const,
                    },
                } : {}),
                // Add end config for END nodes
                ...(nodeType === 'end' ? {
                    endConfig: { outputAction: 'notify' as const, notifyMessage: '工作流执行完成' },
                } : {}),
                // Add condition config for CONDITION nodes
                ...(nodeType === 'condition' ? {
                    conditionConfig: { field: '', operator: 'not_empty' as const, value: '' },
                } : {}),
                status: 'pending',
            };

            store.addNode(newNode);
        },
        [store],
    );

    const onDragOver = useCallback((event: React.DragEvent) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    }, []);

    useEffect(() => {
        const handleGlobalKeyDown = (event: KeyboardEvent) => {
            const activeEl = document.activeElement as HTMLElement | null;
            const isTypingTarget = !!activeEl && (
                activeEl.tagName === 'INPUT' ||
                activeEl.tagName === 'TEXTAREA' ||
                activeEl.isContentEditable
            );
            if (isTypingTarget) return;

            const key = event.key.toLowerCase();
            if ((event.ctrlKey || event.metaKey) && key === 'a') {
                event.preventDefault();
                store.selectAllNodes();
                return;
            }

            if (event.key === 'Escape') {
                store.clearSelection();
            }
        };

        window.addEventListener('keydown', handleGlobalKeyDown);
        return () => window.removeEventListener('keydown', handleGlobalKeyDown);
    }, [store]);

    // Check if we have END node
    const hasEnd = store.workflow.nodes.some(n => n.type === 'end');
    const hasToolNodes = store.workflow.nodes.some(n => n.type !== 'start' && n.type !== 'end');

    return (
        <div className="canvas-area" style={{ position: 'relative' }}>
            <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodesDelete={onNodesDelete}
                onEdgesDelete={onEdgesDelete}
                onReconnect={onReconnect}
                onConnect={onConnect}
                onNodeClick={onNodeClick}
                onPaneClick={onPaneClick}
                onNodeDragStop={onNodeDragStop}
                onDrop={onDrop}
                onDragOver={onDragOver}
                onInit={(instance) => { rfInstance.current = instance; }}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                proOptions={{ hideAttribution: true }}
                deleteKeyCode={['Backspace', 'Delete']}
                panOnDrag={true}
                selectionOnDrag={false}
                zoomOnScroll={true}
                panOnScroll={false}
                preventScrolling={true}
                edgesReconnectable={true}
            >
                <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--border-primary)" />
                <Controls
                    showInteractive={false}
                    style={{ background: 'var(--background-secondary)', borderRadius: 8, border: '1px solid var(--border-primary)' }}
                />
                <MiniMap
                    nodeStrokeWidth={3}
                    style={{ background: 'var(--background-secondary)', border: '1px solid var(--border-primary)' }}
                />
            </ReactFlow>

            {/* ━━━ AI Chat Bar (浮动在画布底部) ━━━ */}
            <NLToWorkflowInput />

            {hasToolNodes && !hasEnd && (
                <div className="canvas-empty" style={{ top: 'auto', bottom: 20, justifyContent: 'flex-end' }}>
                    <div style={{
                        padding: '8px 16px', borderRadius: 8,
                        background: '#ef444420', border: '1px solid #ef444440',
                        color: '#ef4444', fontSize: 12, fontWeight: 600,
                        pointerEvents: 'auto',
                    }}>
                        <i className="bi bi-exclamation-triangle" style={{ marginRight: 6 }} />
                        请添加结束节点 (END) 来完成工作流
                    </div>
                </div>
            )}
        </div>
    );
}
