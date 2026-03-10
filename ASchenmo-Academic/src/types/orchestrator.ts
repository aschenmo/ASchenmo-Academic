/**
 * Orchestrator type definitions.
 *
 * Follows LangGraph conventions: every workflow must have START → ... → END.
 */

// ─── Node Types ──────────────────────────────────────────────────────

export type NodeType = 'start' | 'end' | 'tool' | 'condition' | 'loop' | 'merge' | 'parallel' | 'llm' | 'approval';
export type NodeStatus = 'pending' | 'running' | 'success' | 'error' | 'skipped';
export type OutputFormat = 'json' | 'text' | 'markdown' | 'table' | 'chart';
export type OutputDisplay = 'inline' | 'panel' | 'modal' | 'download';
export type ExecutionMode = 'sync' | 'async';
export type EdgeConditionType = 'always' | 'success' | 'error' | 'custom';
export type EdgeType = 'data' | 'control';
export type ErrorHandling = 'stop' | 'continue' | 'retry';

// ─── Trigger Configuration ──────────────────────────────────────────

export type TriggerType = 'manual' | 'schedule' | 'event' | 'webhook' | 'module';

export interface TriggerConfig {
    type: TriggerType;
    /** Manual trigger: initial input text or file */
    manualInput?: string;
    /** Schedule trigger: cron expression */
    cron?: string;
    cronDescription?: string;
    /** Event trigger: which event fires this workflow */
    eventSource?: 'pdf_upload' | 'knowledge_update' | 'chat_message' | 'custom';
    eventFilter?: string;
    /** Webhook trigger: endpoint path */
    webhookPath?: string;
    /** Module trigger: which app module triggers this */
    moduleSource?: 'chat' | 'pdf_reader' | 'knowledge_base' | 'terminology';
    moduleAction?: string;
}

// ─── End Node Configuration ─────────────────────────────────────────

export interface EndNodeConfig {
    /** What to do with the final output */
    outputAction: 'notify' | 'save_knowledge' | 'download' | 'none';
    /** Notification message template */
    notifyMessage?: string;
    /** Save to knowledge base collection */
    knowledgeCollection?: string;
    /** Download filename */
    downloadFilename?: string;
    downloadFormat?: 'json' | 'csv' | 'markdown' | 'bibtex';
}

// ─── Condition Node Configuration ───────────────────────────────────

export interface ConditionConfig {
    /** Field path to evaluate from upstream data */
    field: string;
    /** Comparison operator */
    operator: 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt' | 'gte' | 'lte' | 'is_empty' | 'not_empty';
    /** Value to compare against */
    value: string;
    /** Label for the true branch */
    trueBranchLabel?: string;
    /** Label for the false branch */
    falseBranchLabel?: string;
}

export interface ApprovalConfig {
    prompt: string;
    requireInput: boolean;
    inputLabel?: string;
    inputPlaceholder?: string;
}

// ─── Workflow Node ───────────────────────────────────────────────────

export interface NodeExecution {
    mode: ExecutionMode;
    timeout?: number;
    retries?: number;
    model?: string;
    concurrency?: number;
    rateLimit?: {
        requests: number;
        period: number;
    };
}

export interface NodeOutput {
    format: OutputFormat;
    display: OutputDisplay;
    transform?: string;
}

export interface WorkflowNode {
    id: string;
    type: NodeType;
    name: string;
    tool?: string;
    params: Record<string, unknown>;
    position: { x: number; y: number };

    execution: NodeExecution;
    output: NodeOutput;

    /** START node trigger configuration */
    triggerConfig?: TriggerConfig;
    /** END node output configuration */
    endConfig?: EndNodeConfig;
    /** Condition node configuration */
    conditionConfig?: ConditionConfig;
    /** Approval node configuration */
    approvalConfig?: ApprovalConfig;
    /** Global variable name to store this node's output */
    outputVariable?: string;

    status: NodeStatus;
    result?: unknown;
    error?: string;
    startTime?: number;
    endTime?: number;
    duration?: number;
}

// ─── Workflow Edge ───────────────────────────────────────────────────

export interface EdgeCondition {
    type: EdgeConditionType;
    expression?: string;
}

export interface WorkflowEdge {
    id: string;
    source: string;
    target: string;
    sourceHandle?: string;
    targetHandle?: string;
    condition?: EdgeCondition;
    dataMapping?: Record<string, string>;
    edgeType: EdgeType;
    label?: string;
}

// ─── Workflow ────────────────────────────────────────────────────────

export interface WorkflowConfig {
    defaultModel: string;
    maxConcurrency: number;
    timeout: number;
    errorHandling: ErrorHandling;
}

export interface Workflow {
    id: string;
    name: string;
    description: string;
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
    config: WorkflowConfig;
    createdAt: string;
    updatedAt: string;
    version: number;
    isPinned?: boolean;
}

// ─── Workflow Validation ─────────────────────────────────────────────

export interface ValidationError {
    level: 'error' | 'warning';
    message: string;
    nodeId?: string;
}

// ─── Tool Definitions ────────────────────────────────────────────────

export interface ToolParam {
    name: string;
    type: 'string' | 'number' | 'boolean' | 'select' | 'model_select';
    required?: boolean;
    default?: unknown;
    options?: string[];
    description?: string;
}

export interface Tool {
    id: string;
    name: string;
    description: string;
    category: string;
    icon: string;
    params: ToolParam[];
    returns: string;
    examples: string[];
}

export interface ToolCategory {
    id: string;
    name: string;
    icon: string;
    tools: Tool[];
}

// ─── Execution Events ───────────────────────────────────────────────

export type ExecutionEventType = 'node-start' | 'node-success' | 'node-error' | 'node-pending' | 'workflow-complete' | 'validation-error';

export interface ExecutionEvent {
    type: ExecutionEventType;
    nodeId: string;
    timestamp: number;
    data?: unknown;
    error?: string;
}
