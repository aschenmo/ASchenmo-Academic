/**
 * Workflow Executor — Runs a workflow by topologically sorting its nodes
 * and executing them sequentially / in parallel via existing Tauri IPC tools.
 */

import type { Workflow, WorkflowNode, ExecutionEvent, WorkflowEdge } from '../types/orchestrator';
import { getToolById } from './toolRegistry';
import {
    translateTerminology, getTerminologyDefinition,
    searchTerminology,
} from './terminologyService';
import { searchWeb, searchAcademic } from './searchService';
import { useSettingsStore } from '../stores/useSettingsStore';
import { getLlmService } from './llmService';

// ─── Types ───────────────────────────────────────────────────────────

export interface ExecutionCallbacks {
    onNodeStart: (nodeId: string) => void;
    onNodeSuccess: (nodeId: string, result: unknown) => void;
    onNodeError: (nodeId: string, error: string) => void;
    onNodePending: (nodeId: string, data?: unknown) => void;
    onComplete: () => void;
    onEvent: (event: ExecutionEvent) => void;
}

interface BackendStreamEvent {
    type: ExecutionEvent['type'];
    nodeId: string;
    timestamp: number;
    data?: unknown;
    error?: string;
}

const ORCHESTRATOR_BACKEND_URL = (
    import.meta.env.VITE_ORCHESTRATOR_BACKEND_URL as string | undefined
)?.trim() || 'http://127.0.0.1:8765';

const ALLOW_LOCAL_FALLBACK =
    import.meta.env.DEV || String(import.meta.env.VITE_ORCHESTRATOR_ALLOW_LOCAL_FALLBACK || 'false') === 'true';

async function consumeSseStream(
    stream: ReadableStream<Uint8Array>,
    onData: (raw: string) => void,
): Promise<void> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const flushBuffer = () => {
        while (true) {
            const separatorIndex = buffer.indexOf('\n\n');
            if (separatorIndex < 0) break;

            const chunk = buffer.slice(0, separatorIndex);
            buffer = buffer.slice(separatorIndex + 2);

            const dataLines = chunk
                .split('\n')
                .filter((line) => line.startsWith('data:'))
                .map((line) => line.slice(5).trimStart());

            if (dataLines.length > 0) {
                onData(dataLines.join('\n'));
            }
        }
    };

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        flushBuffer();
    }

    // P14: Flush any residual data in buffer after stream ends
    if (buffer.trim()) {
        const dataLines = buffer
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart());
        if (dataLines.length > 0) {
            onData(dataLines.join('\n'));
        }
    }
}

function notifyBackendEvent(event: BackendStreamEvent, callbacks: ExecutionCallbacks): boolean {
    callbacks.onEvent({
        type: event.type,
        nodeId: event.nodeId,
        timestamp: event.timestamp,
        data: event.data,
        error: event.error,
    });

    if (event.type === 'node-start') callbacks.onNodeStart(event.nodeId);
    if (event.type === 'node-success') {
        const data =
            event.data && typeof event.data === 'object' && 'result' in (event.data as Record<string, unknown>)
                ? (event.data as Record<string, unknown>).result
                : event.data;
        callbacks.onNodeSuccess(event.nodeId, data);
    }
    if (event.type === 'node-error') callbacks.onNodeError(event.nodeId, event.error || '节点执行失败');
    if (event.type === 'node-pending') callbacks.onNodePending(event.nodeId, event.data);
    if (event.type === 'validation-error') callbacks.onNodeError(event.nodeId || '', event.error || '工作流校验失败');

    return event.type === 'workflow-complete';
}

async function executeStreamViaBackend(
    endpoint: string,
    payload: Record<string, unknown>,
    callbacks: ExecutionCallbacks,
): Promise<void> {
    // Inject API credentials from settings
    const state = useSettingsStore.getState();
    const defaultChatModelId = state.defaultModels.chat;
    
    let apiKey: string | undefined;
    let baseUrl: string | undefined;
    let model: string | undefined;

    for (const provider of state.providers) {
        const foundModel = provider.models.find(m => m.id === defaultChatModelId && (m.enabled !== false));
        if (foundModel) {
            apiKey = provider.apiKey;
            baseUrl = provider.baseUrl;
            model = foundModel.id;
            break;
        }
    }

    const finalPayload = {
        ...payload,
        api_key: apiKey,
        base_url: baseUrl,
        model: model
    };

    const response = await fetch(`${ORCHESTRATOR_BACKEND_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(finalPayload),
    });

    if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw new Error(`后端执行失败 (${response.status}): ${bodyText || response.statusText}`);
    }

    if (!response.body) {
        throw new Error('后端未返回可读取的事件流。');
    }

    let completed = false;
    await consumeSseStream(response.body, (raw) => {
        let event: BackendStreamEvent;
        try {
            event = JSON.parse(raw) as BackendStreamEvent;
        } catch (err) {
            console.warn('[WorkflowExecutor] Invalid SSE payload:', raw, err);
            return;
        }

        if (notifyBackendEvent(event, callbacks)) {
            completed = true;
            callbacks.onComplete();
        }
    });

    if (!completed) {
        callbacks.onComplete();
    }
}

function injectNodeCredentials(workflow: Workflow): Workflow {
    const state = useSettingsStore.getState();
    const workflowCopy = JSON.parse(JSON.stringify(workflow)) as Workflow;
    for (const node of workflowCopy.nodes) {
        // AI 处理器节点：提取用户在节点单独设置的模型 ID，注入对应的凭证
        if (node.tool === 'agent_processor') {
            const modelIdCombo = String(node.params.model_id || '');
            const parts = modelIdCombo.split('/');
            if (parts.length >= 2) {
                const providerId = parts[0];
                const modelId = parts.slice(1).join('/');
                const provider = state.providers.find(p => p.id === providerId);
                if (provider && provider.enabled && provider.apiKey) {
                    node.params._api_key = provider.apiKey;
                    node.params._base_url = provider.baseUrl;
                    node.params._actual_model = modelId;
                }
            }
        }
    }
    return workflowCopy;
}

async function executeWorkflowViaBackend(
    workflow: Workflow,
    callbacks: ExecutionCallbacks,
): Promise<void> {
    const enrichedWorkflow = injectNodeCredentials(workflow);
    await executeStreamViaBackend('/orchestrator/execute/stream', { workflow: enrichedWorkflow }, callbacks);
}

/**
 * Resumes a workflow that was interrupted at a pending node (approval).
 */
export async function resumeWorkflowAtNode(
    workflow: Workflow,
    nodeId: string,
    action: 'approve' | 'reject',
    userInput: string,
    callbacks: ExecutionCallbacks,
): Promise<void> {
    await executeStreamViaBackend('/orchestrator/resume-approval/stream', {
        workflow,
        nodeId,
        action,
        userInput,
    }, callbacks);
}

function collectCompletedResultsPayload(workflow: Workflow): Record<string, unknown> {
    const completedResults: Record<string, unknown> = {};
    for (const node of workflow.nodes) {
        if (node.result !== undefined) {
            completedResults[node.id] = node.result;
        }
    }
    return completedResults;
}

async function executeSingleNodeViaBackend(
    workflow: Workflow,
    nodeId: string,
    callbacks: ExecutionCallbacks,
): Promise<void> {
    const enrichedWorkflow = injectNodeCredentials(workflow);
    await executeStreamViaBackend(
        '/orchestrator/execute-single/stream',
        {
            workflow: enrichedWorkflow,
            nodeId,
            completedResults: collectCompletedResultsPayload(enrichedWorkflow),
        },
        callbacks,
    );
}

// ─── Topological Sort ────────────────────────────────────────────────

/**
 * Returns a 2D array of node IDs grouped by execution level.
 * Handles normal paths and ignores skipped branches from conditions.
 * P13: Warns if a cycle is detected (visited count < total nodes).
 */
function topologicalSort(workflow: Workflow, activeEdges: WorkflowEdge[]): string[][] {
    const { nodes } = workflow;
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();

    for (const n of nodes) {
        inDegree.set(n.id, 0);
        adj.set(n.id, []);
    }

    // Only consider active edges for degree calculation
    for (const e of activeEdges) {
        const cur = inDegree.get(e.target) ?? 0;
        inDegree.set(e.target, cur + 1);
        adj.get(e.source)?.push(e.target);
    }

    const levels: string[][] = [];
    let queue = nodes.filter(n => (inDegree.get(n.id) ?? 0) === 0).map(n => n.id);
    let visitedCount = 0;

    while (queue.length > 0) {
        levels.push([...queue]);
        visitedCount += queue.length;
        const nextQueue: string[] = [];
        for (const nodeId of queue) {
            for (const child of (adj.get(nodeId) ?? [])) {
                const deg = (inDegree.get(child) ?? 1) - 1;
                inDegree.set(child, deg);
                if (deg === 0) nextQueue.push(child);
            }
        }
        queue = nextQueue;
    }

    // P13: Detect cycles — nodes in a cycle never reach in-degree 0
    if (visitedCount < nodes.length) {
        const unvisited = nodes.filter(n => {
            const visited = levels.flat();
            return !visited.includes(n.id);
        }).map(n => n.name || n.id);
        console.error(`[WorkflowExecutor] 检测到循环依赖! 以下节点无法执行: ${unvisited.join(', ')}`);
    }

    return levels;
}

// ─── Condition Evaluation ───────────────────────────────────────────

function evaluateCondition(
    node: WorkflowNode,
    resolvedParams: Record<string, unknown>
): boolean {
    const config = node.conditionConfig;
    if (!config || !config.field) return false;

    // Use resolved param or empty string if undefined
    const actualValue = resolvedParams[config.field] !== undefined
        ? resolvedParams[config.field]
        : '';
    const targetValue = config.value;

    switch (config.operator) {
        case 'equals': return String(actualValue) === String(targetValue);
        case 'not_equals': return String(actualValue) !== String(targetValue);
        case 'contains': return String(actualValue).includes(String(targetValue));
        case 'gt': return Number(actualValue) > Number(targetValue);
        case 'lt': return Number(actualValue) < Number(targetValue);
        case 'is_empty': return actualValue === undefined || actualValue === null || actualValue === '' || (Array.isArray(actualValue) && actualValue.length === 0);
        case 'not_empty': return actualValue !== undefined && actualValue !== null && actualValue !== '' && !(Array.isArray(actualValue) && actualValue.length === 0);
        default: return false;
    }
}

// ─── Data Mapping ────────────────────────────────────────────────────

function readPathValue(source: unknown, pathSegments: string[]): unknown {
    let value: unknown = source;
    for (const segment of pathSegments) {
        if (value !== null && typeof value === 'object' && segment in (value as Record<string, unknown>)) {
            value = (value as Record<string, unknown>)[segment];
            continue;
        }
        return undefined;
    }
    return value;
}

function resolveOutputPathFromExpression(
    sourceValue: unknown,
    pathSegments: string[],
    sourceNodeId?: string,
    sourceAlias?: string,
): unknown {
    if (pathSegments.length === 0) return sourceValue;

    let normalizedSegments = [...pathSegments];
    if (sourceNodeId && normalizedSegments[0] === sourceNodeId) {
        normalizedSegments = normalizedSegments.slice(1);
    } else if (sourceAlias && normalizedSegments[0] === sourceAlias) {
        normalizedSegments = normalizedSegments.slice(1);
    }

    if (normalizedSegments[0] === 'output' || normalizedSegments[0] === 'result') {
        normalizedSegments = normalizedSegments.slice(1);
    }

    if (normalizedSegments.length === 0) return sourceValue;
    return readPathValue(sourceValue, normalizedSegments);
}

export function resolveDataMapping(
    workflow: Workflow,
    node: WorkflowNode,
    completedResults: Map<string, unknown>,
): Record<string, unknown> {
    const params = { ...node.params };

    // Inject manual input for START nodes if applicable
    if (node.type === 'start' && node.triggerConfig?.type === 'manual') {
        params['input_text'] = node.triggerConfig.manualInput || '';
    }

    // 1. Explicit Edge Data Mapping (Legacy / Direct wiring)
    // Find incoming edges with data mappings
    for (const edge of workflow.edges) {
        if (edge.target !== node.id || !edge.dataMapping) continue;

        if (!completedResults.has(edge.source)) continue;
        const sourceResult = completedResults.get(edge.source);
        const sourceNode = workflow.nodes.find((n) => n.id === edge.source);
        const sourceAlias = sourceNode?.outputVariable?.trim();

        for (const [targetField, sourceExpr] of Object.entries(edge.dataMapping)) {
            const templateMatch = sourceExpr.match(/^\{\{(.+)\}\}$/);
            if (templateMatch) {
                const path = templateMatch[1].split('.').filter(Boolean);
                const value = resolveOutputPathFromExpression(sourceResult, path, edge.source, sourceAlias);
                if (value !== undefined) params[targetField] = value;
            } else {
                params[targetField] = sourceExpr;
            }
        }
    }

    // 2. Global Variable Injection via Regex replacing `{{var.path}}` inside strings
    const resolveVariablePath = (pathStr: string): unknown => {
        const path = pathStr.split('.').filter(Boolean);
        if (path.length === 0) return undefined;
        const varName = path[0];

        // Find the node that exported this variable
        const sourceNode = workflow.nodes.find((n) => n.outputVariable?.trim() === varName || n.id === varName);
        if (!sourceNode) return undefined;

        if (!completedResults.has(sourceNode.id)) return undefined;
        const value = completedResults.get(sourceNode.id);
        return resolveOutputPathFromExpression(value, path, sourceNode.id, sourceNode.outputVariable?.trim());
    };

    for (const [key, val] of Object.entries(params)) {
        if (typeof val === 'string') {
            // First check if the entire string is just one variable e.g. "{{paper_list}}"
            // This is crucial for passing arrays or objects unmodified
            const exactMatch = val.match(/^\{\{([A-Za-z0-9_.-]+)\}\}$/);
            if (exactMatch) {
                const resolved = resolveVariablePath(exactMatch[1]);
                if (resolved !== undefined) {
                    params[key] = resolved;
                    continue; // Replaced entirely, keep true object/array type
                }
            }

            // Otherwise, replace inline inside a string template config
            const replacedStr = val.replace(/\{\{([A-Za-z0-9_.-]+)\}\}/g, (match, path) => {
                const resolvedVal = resolveVariablePath(path);
                if (resolvedVal === undefined) return match; // Leave alone if not found
                return typeof resolvedVal === 'object' ? JSON.stringify(resolvedVal) : String(resolvedVal);
            });
            params[key] = replacedStr;
        }
    }

    return params;
}

// ─── Timeout Utility ─────────────────────────────────────────────────

/** P1: Properly cleans up setTimeout to prevent timer leaks. */
function withTimeout<T>(promise: Promise<T>, ms: number, msg: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(msg)), ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer!));
}

// ─── Concurrency Limiter ─────────────────────────────────────────────

/** P5: Limits concurrent async operations to avoid API rate limits. */
async function runWithConcurrency<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
    const results: T[] = new Array(tasks.length);
    let nextIndex = 0;

    async function worker() {
        while (nextIndex < tasks.length) {
            const idx = nextIndex++;
            results[idx] = await tasks[idx]();
        }
    }

    const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => worker());
    await Promise.all(workers);
    return results;
}

// ─── Tool Dispatch ───────────────────────────────────────────────────

async function executeTool(
    node: WorkflowNode,
    params: Record<string, unknown>,
    callbacks: ExecutionCallbacks
): Promise<unknown> {
    const toolId = node.tool;

    // Control Flow Node Logic
    if (node.type === 'start') {
        return { message: '工作流开始', trigger: node.triggerConfig, initialParams: params };
    }

    if (node.type === 'end') {
        callbacks.onEvent({
            type: 'node-success', nodeId: node.id, timestamp: Date.now(),
            data: { action: node.endConfig?.outputAction, message: node.endConfig?.notifyMessage }
        });
        return { message: '工作流结束', action: node.endConfig?.outputAction, endConfig: node.endConfig, finalParams: params };
    }

    if (node.type === 'condition') {
        const result = evaluateCondition(node, params);
        return { condition_met: result, field: node.conditionConfig?.field, evaluated_value: params[node.conditionConfig?.field || ''] };
    }

    if (node.type === 'loop') {
        return { message: '[Placeholder] 循环节点执行', loopItems: params.items };
    }

    switch (toolId) {
        case 'web_search': {
            const results = await searchWeb(
                String(params.query || ''),
                String(params.provider || 'tavily'),
                { maxResults: Number(params.max_results || 5) },
            );
            return results;
        }
        case 'academic_search': {
            const papers = await searchAcademic(
                String(params.query || ''),
                String(params.provider || 'openalex'),
                {
                    maxResults: Number(params.max_results || 20),
                    yearFrom: params.year_from ? Number(params.year_from) : undefined,
                    yearTo: params.year_to ? Number(params.year_to) : undefined,
                    oaOnly: Boolean(params.oa_only),
                },
            );
            return papers;
        }
        case 'translate_terminology': {
            const result = await translateTerminology({
                term: String(params.term || ''),
                sourceLang: String(params.source_lang || 'zh') as 'zh' | 'en',
                targetLang: String(params.target_lang || 'en') as 'zh' | 'en',
            });
            return result;
        }
        case 'get_definition': {
            const result = await getTerminologyDefinition({
                term: String(params.term || ''),
                language: String(params.language || 'zh') as 'zh' | 'en',
            });
            return result;
        }
        case 'search_terminology': {
            const result = await searchTerminology({
                query: String(params.query || ''),
                language: String(params.language || 'zh') as 'zh' | 'en' | 'both',
                maxResults: Number(params.limit || 10),
            });
            return result;
        }
        case 'context_knowledge': {
            // Placeholder: Call actual RAG endpoint
            const query = String(params.query || '');
            return `### 知识库检索结果\n检索词: *${query}*\n目前尚未接入完整的 RAG 向量后端，此处为占位符数据。量子计算(Quantum Computing)是一种遵循量子力学规律调控量子信息单元进行计算的新型计算模式。`;
        }
        case 'context_pdf': {
            // Placeholder: Extract from uploaded PDF
            return `### PDF 提取: ${params.pdf_id}\n此 PDF 文件包含有关大型语言模型的基础架构讨论，主要分为 Transformer、MOE 和注意力机制。`;
        }
        case 'context_chat': {
            return `### 最近对话上下文\n用户询问了如何将文献综述连接到知识库以供下次分析。模型回答了建议使用 Workflow Automator 等等。`;
        }
        case 'agent_processor': {
            const modelIdCombo = String(params.model_id || '');
            const [providerId, modelId] = modelIdCombo.split('/');
            if (!providerId || !modelId) throw new Error('未选择提供商或模型');

            const providers = useSettingsStore.getState().providers;
            const provider = providers.find(p => p.id === providerId);
            if (!provider || !provider.enabled || !provider.apiKey) {
                throw new Error(`提供商 ${providerId} 未启用或无 API Key`);
            }

            const llmService = getLlmService(provider);
            const mode = String(params.processing_mode || 'sync_single');
            const systemPrompt = String(params.system_prompt || '');
            const promptTemplate = String(params.prompt || '');

            if (mode === 'sync_single') {
                const response = await llmService.chat(modelId, [{ role: 'system', content: systemPrompt }, { role: 'user', content: promptTemplate }]);
                return { text: response.text, usage: response.usage };
            }
            else if (mode === 'reduce') {
                // Here, since the values are already resolved as large strings/arrays from the `resolveDataMapping`
                // we just pass it to the model. Realistically 'reduce' just means the user gave us a big array via variable.
                const response = await llmService.chat(modelId, [{ role: 'system', content: systemPrompt }, { role: 'user', content: promptTemplate }]);
                return { text: response.text, usage: response.usage };
            }
            else if (mode === 'async_batch') {
                const arrayVarName = String(params.iterator_array || '');
                const rawArray = params[arrayVarName];

                if (!Array.isArray(rawArray)) {
                    throw new Error(`批量处理失败: 变量 ${arrayVarName} 并非数组形式，当前为 ${typeof rawArray}`);
                }

                // P5: Use concurrency limiter to avoid API rate limits (429)
                const concurrency = node.execution?.concurrency || 3;
                const batchTasks = rawArray.map((item: unknown, idx: number) => {
                    return async () => {
                        const itemPrompt = promptTemplate.replace(/\{\{item\}\}/g, typeof item === 'object' ? JSON.stringify(item) : String(item));
                        const response = await llmService.chat(modelId, [{ role: 'system', content: systemPrompt }, { role: 'user', content: itemPrompt }]);
                        return { index: idx, source: item, response: response.text };
                    };
                });

                const results = await runWithConcurrency(batchTasks, concurrency);
                return results;
            }
            throw new Error(`不支持的处理模式: ${mode}`);
        }
        case 'kreuzberg_extract': {
            const filePath = String(params.file_path || '');
            if (!filePath) throw new Error('请提供文件路径 (file_path)');
            const ocr = params.ocr !== false;
            const outputFormat = String(params.output_format || 'markdown');

            const resp = await fetch(`${ORCHESTRATOR_BACKEND_URL}/orchestrator/extract-file`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ file_path: filePath, ocr, output_format: outputFormat }),
            });
            if (!resp.ok) {
                const body = await resp.text().catch(() => '');
                throw new Error(`Kreuzberg 解析失败 (${resp.status}): ${body || resp.statusText}`);
            }
            const result = await resp.json();
            return result.data ?? result;
        }
        case 'data_merge':
        case 'data_filter':
        case 'data_export':
            // Placeholder for data tools
            return { text: `[Placeholder] 数据工具 "${toolId}" 结果。` };
        default:
            throw new Error(`未知工具: ${toolId}`);
    }
}

// ─── Main Executor ───────────────────────────────────────────────────

async function executeWorkflowLocal(
    workflow: Workflow,
    callbacks: ExecutionCallbacks,
): Promise<void> {

    const completedResults = new Map<string, unknown>();
    let activeEdges = [...workflow.edges]; // Update dynamic edges based on conditionals
    const skippedNodes = new Set<string>();

    // Initial topological sort based on all edges
    let levels = topologicalSort(workflow, activeEdges);

    let levelIndex = 0;
    while (levelIndex < levels.length) {
        const level = levels[levelIndex];

        // Ensure we handle only nodes that haven't been skipped
        const tasks = level.map(async (nodeId) => {
            if (skippedNodes.has(nodeId)) return;

            const node = workflow.nodes.find(n => n.id === nodeId);
            if (!node) return;

            const toolDef = node.tool ? getToolById(node.tool) : undefined;
            if (!node.tool || !toolDef) {
                callbacks.onNodeError(nodeId, `工具 "${node.tool}" 未找到`);
                callbacks.onEvent({ type: 'node-error', nodeId, timestamp: Date.now(), error: `工具 "${node.tool}" 未找到` });
                return;
            }

            callbacks.onNodeStart(nodeId);
            callbacks.onEvent({ type: 'node-start', nodeId, timestamp: Date.now() });

            try {
                // Resolve data mappings from upstream nodes
                const resolvedParams = resolveDataMapping(workflow, node, completedResults);

                // P1: Execute with properly cleaned-up timeout
                const timeout = (node.execution?.timeout || workflow.config.timeout || 300) * 1000;
                const result = await withTimeout(
                    executeTool(node, resolvedParams, callbacks),
                    timeout,
                    `节点执行超时 (${timeout / 1000}s)`,
                );

                completedResults.set(nodeId, result);

                // Handle conditional branching
                if (node.type === 'condition') {
                    const isTrue = (result as any).condition_met === true;
                    const dropHandle = isTrue ? 'false' : 'true';

                    // Find and remove the dropped branch edges
                    const droppedEdges = activeEdges.filter(e => e.source === nodeId && e.sourceHandle === dropHandle);
                    activeEdges = activeEdges.filter(e => !(e.source === nodeId && e.sourceHandle === dropHandle));

                    // Recompute topological sort to drop the inactive branch
                    if (droppedEdges.length > 0) {
                        levels = topologicalSort(workflow, activeEdges);
                        // P4: Only skip nodes exclusively reachable from the dropped branch
                        const markSkipped = (nid: string) => {
                            // Check if this node has other active incoming edges (not from dropped branch)
                            const otherIncoming = activeEdges.filter(e => e.target === nid);
                            if (otherIncoming.length > 0) return; // Reachable via another active path

                            skippedNodes.add(nid);
                            const nextEdges = activeEdges.filter(e => e.source === nid);
                            for (const e of nextEdges) markSkipped(e.target);
                        };
                        for (const edge of droppedEdges) markSkipped(edge.target);
                    }
                }

                callbacks.onNodeSuccess(nodeId, result);
                callbacks.onEvent({ type: 'node-success', nodeId, timestamp: Date.now(), data: result });
            } catch (err) {
                const errMsg = err instanceof Error ? err.message : String(err);

                // P11: Retry logic with exponential backoff and timeout protection
                const retries = node.execution?.retries || 0;
                const timeout = (node.execution?.timeout || workflow.config.timeout || 300) * 1000;
                let succeeded = false;
                for (let attempt = 1; attempt <= retries; attempt++) {
                    try {
                        const backoffMs = Math.min(1000 * Math.pow(2, attempt - 1), 30000);
                        console.warn('[WorkflowExecutor] Retrying node %s (attempt %d/%d, backoff %dms)', nodeId, attempt, retries, backoffMs);
                        await new Promise(r => setTimeout(r, backoffMs));

                        const resolvedParams = resolveDataMapping(workflow, node, completedResults);
                        const result = await withTimeout(
                            executeTool(node, resolvedParams, callbacks),
                            timeout,
                            `节点重试超时 (${timeout / 1000}s)`,
                        );
                        completedResults.set(nodeId, result);
                        callbacks.onNodeSuccess(nodeId, result);
                        callbacks.onEvent({ type: 'node-success', nodeId, timestamp: Date.now(), data: result });
                        succeeded = true;
                        break;
                    } catch {
                        // continue retrying
                    }
                }

                if (!succeeded) {
                    callbacks.onNodeError(nodeId, errMsg);
                    callbacks.onEvent({ type: 'node-error', nodeId, timestamp: Date.now(), error: errMsg });

                    if (workflow.config.errorHandling === 'stop') {
                        throw new Error(`执行在节点 ${node.name} 中断: ${errMsg}`); // Abort loop
                    }
                }
            }
        });

        try {
            await Promise.all(tasks);
        } catch (e) {
            console.error(e);
            break; // Stop execution on unhandled error with stop strategy
        }
        levelIndex++;
    }

    callbacks.onComplete();
    callbacks.onEvent({ type: 'workflow-complete', nodeId: '', timestamp: Date.now() });
}

export async function executeWorkflow(
    workflow: Workflow,
    callbacks: ExecutionCallbacks,
): Promise<void> {
    try {
        await executeWorkflowViaBackend(workflow, callbacks);
    } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        console.error('[WorkflowExecutor] Backend execution failed:', reason);

        if (!ALLOW_LOCAL_FALLBACK) {
            throw err;
        }

        callbacks.onEvent({
            type: 'validation-error',
            nodeId: '',
            timestamp: Date.now(),
            error: `后端编排器不可用，已降级为本地执行: ${reason}`,
        });
        await executeWorkflowLocal(workflow, callbacks);
    }
}

async function executeSingleNodeLocal(
    workflow: Workflow,
    nodeId: string,
    callbacks: ExecutionCallbacks,
): Promise<void> {
    const node = workflow.nodes.find(n => n.id === nodeId);
    if (!node) {
        callbacks.onNodeError(nodeId, `Node ${nodeId} not found`);
        return;
    }

    const toolDef = node.tool ? getToolById(node.tool) : undefined;
    if (node.type !== 'start' && (!node.tool || !toolDef)) {
        callbacks.onNodeError(nodeId, `工具 "${node.tool}" 未找到`);
        callbacks.onEvent({ type: 'node-error', nodeId, timestamp: Date.now(), error: `工具 "${node.tool}" 未找到` });
        return;
    }

    callbacks.onNodeStart(nodeId);
    callbacks.onEvent({ type: 'node-start', nodeId, timestamp: Date.now() });

    try {
        // Collect all previous execution results from the current workflow state
        const completedResults = new Map<string, unknown>();
        for (const n of workflow.nodes) {
            if (n.result !== undefined) {
                completedResults.set(n.id, n.result);
            }
        }

        const resolvedParams = resolveDataMapping(workflow, node, completedResults);
        const timeout = (node.execution?.timeout || workflow.config.timeout || 300) * 1000;

        // P1: Use withTimeout to properly clean up timer
        const result = await withTimeout(
            executeTool(node, resolvedParams, callbacks),
            timeout,
            `节点执行超时 (${timeout / 1000}s)`,
        );

        callbacks.onNodeSuccess(nodeId, result);
        callbacks.onEvent({ type: 'node-success', nodeId, timestamp: Date.now(), data: result });
    } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        callbacks.onNodeError(nodeId, errMsg);
        callbacks.onEvent({ type: 'node-error', nodeId, timestamp: Date.now(), error: errMsg });
    }
}

export async function executeSingleNode(
    workflow: Workflow,
    nodeId: string,
    callbacks: ExecutionCallbacks,
): Promise<void> {
    try {
        await executeSingleNodeViaBackend(workflow, nodeId, callbacks);
    } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        console.error('[WorkflowExecutor] Backend single-node execution failed:', reason);

        if (!ALLOW_LOCAL_FALLBACK) {
            throw err;
        }

        callbacks.onEvent({
            type: 'validation-error',
            nodeId,
            timestamp: Date.now(),
            error: `后端单节点执行不可用，已降级为本地执行: ${reason}`,
        });
        await executeSingleNodeLocal(workflow, nodeId, callbacks);
    }
}
