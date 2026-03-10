/**
 * useOrchestratorStore — Zustand store for the Academic Orchestrator.
 *
 * Manages:  workflow CRUD, node/edge state, execution lifecycle, validation.
 * Enforces: Every new workflow gets a START node automatically.
 */

import { create } from 'zustand';
import { getToolById, isTriggerTool, isEndTool } from '../services/toolRegistry';
import { safeLoadSavedWorkflows } from '../utils/storageFix';
import type {
    Workflow, WorkflowNode, WorkflowEdge,
    NodeStatus, ExecutionEvent, ValidationError,
} from '../types/orchestrator';

// ─── State ───────────────────────────────────────────────────────────

interface OrchestratorState {
    /** Current workflow being edited */
    workflow: Workflow;
    /** List of all saved workflows */
    savedWorkflows: Workflow[];
    /** Currently selected node id */
    selectedNodeId: string | null;
    /** Multi-selected node ids for batch operations */
    selectedNodeIds: string[];
    /** Whether the workflow is executing */
    isExecuting: boolean;
    /** Execution log events */
    executionLog: ExecutionEvent[];
    /** Show/hide execution monitor panel */
    showExecutionMonitor: boolean;
    /** Workflow validation errors */
    validationErrors: ValidationError[];
    /** Node ID currently waiting for approval */
    pendingApprovalNodeId: string | null;
}

interface OrchestratorActions {
    // ── Workflow ──
    setWorkflow: (wf: Workflow) => void;
    updateWorkflowMeta: (name: string, description: string) => void;
    saveCurrentWorkflow: () => void;
    loadWorkflow: (id: string) => void;
    deleteSavedWorkflow: (id: string) => void;
    updateSavedWorkflowName: (id: string, name: string) => void;
    toggleWorkflowPin: (id: string) => void;

    // ── Nodes ──
    addNode: (node: WorkflowNode) => void;
    appendNodeFromTool: (toolId: string) => void;
    updateNode: (nodeId: string, patch: Partial<WorkflowNode>) => void;
    removeNode: (nodeId: string) => void;
    setNodeStatus: (nodeId: string, status: NodeStatus, result?: unknown, error?: string) => void;
    selectNode: (nodeId: string | null) => void;
    selectNodes: (nodeIds: string[]) => void;
    toggleNodeSelection: (nodeId: string) => void;
    clearSelection: () => void;
    selectAllNodes: () => void;

    // ── Edges ──
    addEdge: (edge: WorkflowEdge) => void;
    removeEdge: (edgeId: string) => void;
    updateEdgeConnection: (edgeId: string, patch: Partial<WorkflowEdge>) => void;

    // ── Execution ──
    startExecution: () => void;
    stopExecution: () => void;
    addExecutionEvent: (event: ExecutionEvent) => void;
    clearExecutionLog: () => void;
    resetAllNodeStatus: () => void;
    toggleExecutionMonitor: () => void;

    // ── Validation ──
    validateWorkflow: () => ValidationError[];

    // ── HITL ──
    setPendingApproval: (nodeId: string | null) => void;
}

// ─── Helper: Create START Node ───────────────────────────────────────

function createStartNode(): WorkflowNode {
    return {
        id: 'start-node',
        type: 'start',
        name: '开始',
        tool: 'trigger_manual',
        params: { input_text: '', input_type: 'text' },
        position: { x: typeof window !== 'undefined' ? window.innerWidth / 2 - 250 : 300, y: 80 },
        execution: { mode: 'sync', timeout: 30, retries: 0 },
        output: { format: 'json', display: 'inline' },
        triggerConfig: { type: 'manual', manualInput: '' },
        status: 'pending',
    };
}

// ─── Default Workflow (with START node) ──────────────────────────────

function createEmptyWorkflow(id?: string): Workflow {
    return {
        id: id || `wf-${Date.now()}`,
        name: '新建工作流',
        description: '从触发器开始，拖拽工具构建研究流程',
        nodes: [createStartNode()],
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
    };
}

// ─── Validation Logic ────────────────────────────────────────────────

function validateWorkflowData(workflow: Workflow): ValidationError[] {
    const errors: ValidationError[] = [];
    const { nodes, edges } = workflow;

    // 1. Must have at least one START node
    const startNodes = nodes.filter(n => n.type === 'start');
    if (startNodes.length === 0) {
        errors.push({
            level: 'error',
            message: '工作流缺少开始节点 (START)。请从「触发器」拖拽一个触发节点到画布。',
        });
    }

    // 2. Must have at least one END node
    const endNodes = nodes.filter(n => n.type === 'end');
    if (endNodes.length === 0) {
        errors.push({
            level: 'error',
            message: '工作流缺少结束节点 (END)。请从「控制流」拖拽一个结束节点到画布。',
        });
    }

    // 3. START must have outgoing edges
    for (const startNode of startNodes) {
        const hasOutgoing = edges.some(e => e.source === startNode.id);
        if (!hasOutgoing) {
            errors.push({
                level: 'warning',
                message: `开始节点「${startNode.name}」没有连接到任何下游节点。`,
                nodeId: startNode.id,
            });
        }
    }

    // 4. END must have incoming edges
    for (const endNode of endNodes) {
        const hasIncoming = edges.some(e => e.target === endNode.id);
        if (!hasIncoming) {
            errors.push({
                level: 'warning',
                message: `结束节点「${endNode.name}」没有连接上游节点。`,
                nodeId: endNode.id,
            });
        }
    }

    // 5. Tool nodes should have required params filled
    for (const node of nodes) {
        if (node.type === 'start' || node.type === 'end') continue;
        // Basic check: node has a tool assigned
        if (!node.tool) {
            errors.push({
                level: 'warning',
                message: `节点「${node.name}」没有指定工具。`,
                nodeId: node.id,
            });
        }
    }

    // 6. No isolated nodes (except if it's the only node)
    if (nodes.length > 1) {
        for (const node of nodes) {
            const connected = edges.some(e => e.source === node.id || e.target === node.id);
            if (!connected) {
                errors.push({
                    level: 'warning',
                    message: `节点「${node.name}」是孤立的，没有连接到工作流。`,
                    nodeId: node.id,
                });
            }
        }
    }

    return errors;
}

// ─── Store ───────────────────────────────────────────────────────────

const loadSavedWorkflows = (): Workflow[] => {
    return safeLoadSavedWorkflows();
};

export const useOrchestratorStore = create<OrchestratorState & OrchestratorActions>((set, get) => ({
    workflow: createEmptyWorkflow('default'),
    savedWorkflows: loadSavedWorkflows(),
    selectedNodeId: null,
    selectedNodeIds: [],
    isExecuting: false,
    executionLog: [],
    showExecutionMonitor: false,
    validationErrors: [],
    pendingApprovalNodeId: null,

    // ── Workflow ──
    setWorkflow: (wf) =>
        set({ workflow: wf, selectedNodeId: null, selectedNodeIds: [], executionLog: [], validationErrors: [] }),
    updateWorkflowMeta: (name, description) =>
        set((s) => ({
            workflow: { ...s.workflow, name, description, updatedAt: new Date().toISOString() },
        })),
    saveCurrentWorkflow: () => {
        const { workflow, savedWorkflows } = get();
        const existingIndex = savedWorkflows.findIndex(w => w.id === workflow.id);
        const updatedWf = { ...workflow, updatedAt: new Date().toISOString() };

        let newSaved = [...savedWorkflows];
        if (existingIndex >= 0) {
            newSaved[existingIndex] = updatedWf;
        } else {
            newSaved.push(updatedWf);
        }
        set({ savedWorkflows: newSaved, workflow: updatedWf });
        localStorage.setItem('orchestrator-storage', JSON.stringify(newSaved));
    },
    loadWorkflow: (id) => {
        const { savedWorkflows } = get();
        const target = savedWorkflows.find(w => w.id === id);
        if (target) {
            set({
                workflow: JSON.parse(JSON.stringify(target)),
                selectedNodeId: null,
                selectedNodeIds: [],
                executionLog: [],
                validationErrors: [],
            });
        }
    },
    deleteSavedWorkflow: (id) => {
        const newSaved = get().savedWorkflows.filter(w => w.id !== id);
        set({ savedWorkflows: newSaved });
        localStorage.setItem('orchestrator-storage', JSON.stringify(newSaved));
    },
    updateSavedWorkflowName: (id, name) => {
        const { savedWorkflows } = get();
        const newSaved = savedWorkflows.map(w =>
            w.id === id ? { ...w, name, updatedAt: new Date().toISOString() } : w
        );
        set({ savedWorkflows: newSaved });
        localStorage.setItem('orchestrator-storage', JSON.stringify(newSaved));

        // If updating current workflow, also update current workflow name
        const currentWorkflow = get().workflow;
        if (currentWorkflow.id === id) {
            set({ workflow: { ...currentWorkflow, name, updatedAt: new Date().toISOString() } });
        }
    },
    toggleWorkflowPin: (id) => {
        const { savedWorkflows } = get();
        const newSaved = savedWorkflows.map(w =>
            w.id === id ? { ...w, isPinned: !w.isPinned, updatedAt: new Date().toISOString() } : w
        );
        // Sort pinned workflows to top
        newSaved.sort((a, b) => {
            if (a.isPinned && !b.isPinned) return -1;
            if (!a.isPinned && b.isPinned) return 1;
            return 0;
        });
        set({ savedWorkflows: newSaved });
        localStorage.setItem('orchestrator-storage', JSON.stringify(newSaved));
    },

    // ── Nodes ──
    addNode: (node) =>
        set((s) => ({
            workflow: {
                ...s.workflow,
                nodes: [...s.workflow.nodes, node],
                updatedAt: new Date().toISOString(),
            },
        })),

    appendNodeFromTool: (toolId) => {
        const store = get();
        const toolDef = getToolById(toolId);
        if (!toolDef) return;

        const nodes = store.workflow.nodes;
        const lastNode = nodes[nodes.length - 1];
        const position = lastNode ? { x: lastNode.position.x, y: lastNode.position.y + 120 } : { x: 300, y: 150 };

        let nodeType: WorkflowNode['type'] = 'tool';
        if (isTriggerTool(toolId)) nodeType = 'start';
        else if (isEndTool(toolId)) nodeType = 'end';
        else if (toolId === 'condition_branch') nodeType = 'condition';
        else if (toolId === 'loop_foreach') nodeType = 'loop';

        const defaultParams: Record<string, unknown> = {};
        for (const p of toolDef.params) {
            if (p.default !== undefined) {
                defaultParams[p.name] = p.default;
            }
        }

        const newNodeId = `node-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const newNode: WorkflowNode = {
            id: newNodeId,
            type: nodeType,
            name: toolDef.name,
            tool: toolId,
            params: defaultParams,
            position,
            execution: { mode: 'sync', timeout: 30, retries: 0 },
            output: { format: 'json', display: 'inline' },
            status: 'pending',
        };

        // For 'end' node, set basic end config
        if (nodeType === 'end') {
            newNode.endConfig = { outputAction: 'notify', notifyMessage: '执行完成' };
        }

        // Append new edge if last node exists and is not end
        let newEdge: WorkflowEdge | null = null;
        if (lastNode && lastNode.type !== 'end') {
            newEdge = {
                id: `e-${lastNode.id}-${newNodeId}`,
                source: lastNode.id,
                target: newNodeId,
                edgeType: 'data',
            };
        }

        set((s) => ({
            workflow: {
                ...s.workflow,
                nodes: [...s.workflow.nodes, newNode],
                edges: newEdge ? [...s.workflow.edges, newEdge] : s.workflow.edges,
                updatedAt: new Date().toISOString(),
            },
        }));
    },

    updateNode: (nodeId, patch) =>
        set((s) => ({
            workflow: {
                ...s.workflow,
                nodes: s.workflow.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
                updatedAt: new Date().toISOString(),
            },
        })),

    removeNode: (nodeId) =>
        set((s) => {
            const nextSelectedIds = s.selectedNodeIds.filter((id) => id !== nodeId);
            const nextPrimary = s.selectedNodeId === nodeId ? (nextSelectedIds[0] ?? null) : s.selectedNodeId;
            return {
                workflow: {
                    ...s.workflow,
                    nodes: s.workflow.nodes.filter((n) => n.id !== nodeId),
                    edges: s.workflow.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
                    updatedAt: new Date().toISOString(),
                },
                selectedNodeId: nextPrimary,
                selectedNodeIds: nextSelectedIds,
            };
        }),

    setNodeStatus: (nodeId, status, result, error) =>
        set((s) => ({
            workflow: {
                ...s.workflow,
                nodes: s.workflow.nodes.map((n) =>
                    n.id === nodeId
                        ? {
                            ...n,
                            status,
                            result: result ?? n.result,
                            error: error ?? (status === 'error' ? n.error : undefined),
                            startTime: status === 'running' ? Date.now() : n.startTime,
                            endTime: status === 'success' || status === 'error' ? Date.now() : n.endTime,
                            duration:
                                (status === 'success' || status === 'error') && n.startTime
                                    ? Math.round((Date.now() - n.startTime) / 1000 * 10) / 10
                                    : n.duration,
                        }
                        : n,
                ),
            },
        })),

    selectNode: (nodeId) =>
        set({
            selectedNodeId: nodeId,
            selectedNodeIds: nodeId ? [nodeId] : [],
        }),

    selectNodes: (nodeIds) => {
        const validIds = new Set(get().workflow.nodes.map((n) => n.id));
        const deduped = Array.from(new Set(nodeIds)).filter((id) => validIds.has(id));
        set({
            selectedNodeId: deduped[0] ?? null,
            selectedNodeIds: deduped,
        });
    },

    toggleNodeSelection: (nodeId) =>
        set((s) => {
            const exists = s.selectedNodeIds.includes(nodeId);
            const nextSelected = exists
                ? s.selectedNodeIds.filter((id) => id !== nodeId)
                : [...s.selectedNodeIds, nodeId];
            const nextPrimary = exists
                ? (s.selectedNodeId === nodeId ? (nextSelected[0] ?? null) : s.selectedNodeId)
                : nodeId;
            return {
                selectedNodeId: nextPrimary,
                selectedNodeIds: nextSelected,
            };
        }),

    clearSelection: () => set({ selectedNodeId: null, selectedNodeIds: [] }),

    selectAllNodes: () => {
        const nodeIds = get().workflow.nodes.map((n) => n.id);
        set({
            selectedNodeId: nodeIds[0] ?? null,
            selectedNodeIds: nodeIds,
        });
    },

    // ── Edges ──
    addEdge: (edge) =>
        set((s) => ({
            workflow: {
                ...s.workflow,
                edges: [...s.workflow.edges, edge],
                updatedAt: new Date().toISOString(),
            },
        })),

    removeEdge: (edgeId) =>
        set((s) => ({
            workflow: {
                ...s.workflow,
                edges: s.workflow.edges.filter((e) => e.id !== edgeId),
                updatedAt: new Date().toISOString(),
            },
        })),
    updateEdgeConnection: (edgeId, patch) =>
        set((s) => ({
            workflow: {
                ...s.workflow,
                edges: s.workflow.edges.map((e) => (e.id === edgeId ? { ...e, ...patch } : e)),
                updatedAt: new Date().toISOString(),
            },
        })),

    // ── Execution ──
    startExecution: () => set({ isExecuting: true, showExecutionMonitor: true }),
    stopExecution: () => set({ isExecuting: false }),
    addExecutionEvent: (event) =>
        set((s) => ({ executionLog: [...s.executionLog, event] })),
    clearExecutionLog: () => set({ executionLog: [] }),
    resetAllNodeStatus: () =>
        set((s) => ({
            workflow: {
                ...s.workflow,
                nodes: s.workflow.nodes.map((n) => ({
                    ...n,
                    status: 'pending' as const,
                    result: undefined,
                    error: undefined,
                    startTime: undefined,
                    endTime: undefined,
                    duration: undefined,
                })),
            },
        })),
    toggleExecutionMonitor: () =>
        set((s) => ({ showExecutionMonitor: !s.showExecutionMonitor })),

    // ── Validation ──
    validateWorkflow: () => {
        const errors = validateWorkflowData(get().workflow);
        set({ validationErrors: errors });
        return errors;
    },

    // ── HITL ──
    setPendingApproval: (nodeId) => set({ pendingApprovalNodeId: nodeId }),
})
);
