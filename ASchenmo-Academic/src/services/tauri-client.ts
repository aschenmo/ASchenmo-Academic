/**
 * Tauri IPC Client — Unified frontend-to-backend communication layer.
 * All Rust commands are called through this module. NO direct HTTP requests.
 */

import { invoke } from '@tauri-apps/api/core';
import { listen, type Event, type UnlistenFn } from '@tauri-apps/api/event';

// ═══════════════════════════════════════════════════════
// Base Types
// ═══════════════════════════════════════════════════════

export interface BaseResponse<T> {
    success: boolean;
    data?: T;
    error?: string;
    timestamp: string;
    request_id: string;
}

// ═══════════════════════════════════════════════════════
// Domain Types (mirror Rust structs)
// ═══════════════════════════════════════════════════════

export interface ChatSessionDTO {
    id: string;
    title: string;
    provider: string;
    model: string;
    created_at: string;
    updated_at: string;
}

export interface ChatMessageDTO {
    id: string;
    session_id: string;
    role: string;
    content: string;
    tool_calls: string | null;
    tool_call_id: string | null;
    model_used: string | null;
    tokens_used: number | null;
    created_at: string;
}

export interface KBDocumentDTO {
    id: string;
    title: string;
    file_path: string;
    file_type: string;
    file_size: number;
    page_count: number | null;
    category: string;
    tags: string;
    parsed_md: string | null;
    translated_md: string | null;
    embedding_status: string;
    created_at: string;
}

export interface ChartRecordDTO {
    id: string;
    title: string;
    chart_type: string;
    plotly_json: string;
    config_json: string;
    created_at: string;
}

export interface PlotExecutionResult {
    success: boolean;
    stdout: string;
    stderr: string;
    plot_data: any;
    plot_type: 'plotly' | 'matplotlib' | null;
}

export interface BioDiagramGenerationResult {
    success: boolean;
    source_doc_id: string | null;
    source_doc_title: string | null;
    title: string;
    diagram_json: {
        nodes: Array<{
            id: string;
            label: string;
            type: string;
            icon_path: string | null;
            x: number;
            y: number;
        }>;
        edges: Array<{
            id: string;
            source: string;
            target: string;
            relation: string;
            label: string;
        }>;
    };
    mxgraph_xml: string;
    stats: {
        entity_count: number;
        relation_count: number;
        context_chars: number;
    };
}

// ═══════════════════════════════════════════════════════
// Core IPC invoke + stream
// ═══════════════════════════════════════════════════════

export async function ipcInvoke<T>(
    command: string,
    payload: Record<string, unknown> = {}
): Promise<T> {
    try {
        const res = await invoke<BaseResponse<T>>(command, payload);
        if (!res.success) {
            throw new Error(res.error || `Command '${command}' failed`);
        }
        return res.data as T;
    } catch (err: unknown) {
        console.error(`[IPC Error] ${command}:`, err);
        throw err;
    }
}

export function ipcStream<T>(
    eventName: string,
    onChunk: (data: T) => void
): Promise<UnlistenFn> {
    return listen(eventName, (event: Event<T>) => {
        onChunk(event.payload);
    });
}

// ═══════════════════════════════════════════════════════
// Settings API
// ═══════════════════════════════════════════════════════

export interface ConnectionTestResult {
    ok: boolean;
    model_count: number;
    latency_ms: number;
    error: string | null;
    key_results: { key_prefix: string; ok: boolean; error: string | null }[] | null;
}

export interface RemoteModelInfo {
    id: string;
    owned_by: string | null;
    created: number | null;
}

export const settingsApi = {
    save: (settingsJson: string) =>
        ipcInvoke<void>('save_settings', { settingsJson }),
    load: () =>
        ipcInvoke<string | null>('load_settings'),
    testConnection: (baseUrl: string, apiKey: string) =>
        ipcInvoke<ConnectionTestResult>('test_provider_connection', { baseUrl, apiKey }),
    fetchModels: (baseUrl: string, apiKey: string) =>
        ipcInvoke<RemoteModelInfo[]>('fetch_provider_models', { baseUrl, apiKey }),
};

// ═══════════════════════════════════════════════════════
// Chat API
// ═══════════════════════════════════════════════════════

export const chatApi = {
    createSession: (title: string, provider: string, model: string) =>
        ipcInvoke<ChatSessionDTO>('chat_create_session', { title, provider, model }),
    listSessions: () =>
        ipcInvoke<ChatSessionDTO[]>('chat_list_sessions'),
    updateSession: (sessionId: string, data: { title?: string; provider?: string; model?: string }) =>
        ipcInvoke<ChatSessionDTO>('chat_update_session', {
            sessionId,
            title: data.title,
            providerId: data.provider,
            modelId: data.model,
        }),
    deleteSession: (sessionId: string) =>
        ipcInvoke<void>('chat_delete_session', { sessionId }),
    saveMessage: (
        sessionId: string,
        role: string,
        content: string,
        toolCalls?: string,
        toolCallId?: string,
        modelUsed?: string,
        tokensUsed?: number
    ) =>
        ipcInvoke<ChatMessageDTO>('chat_save_message', {
            sessionId,
            role,
            content,
            tool_calls: toolCalls ?? null,
            tool_call_id: toolCallId ?? null,
            modelUsed: modelUsed ?? null,
            tokensUsed: tokensUsed ?? null,
        }),
    getMessages: (sessionId: string) =>
        ipcInvoke<ChatMessageDTO[]>('chat_get_messages', { sessionId }),
    /** Trigger streaming chat — backend emits 'chat-stream-chunk' events */
    streamRequest: (sessionId: string, content: string, webSearch?: boolean, deepThinking?: boolean) =>
        ipcInvoke<void>('chat_stream_request', {
            sessionId, content,
            webSearch: webSearch ?? false,
            deepThinking: deepThinking ?? false,
        }),
};

// ═══════════════════════════════════════════════════════
// Knowledge Base API
// ═══════════════════════════════════════════════════════

export const kbApi = {
    addDocument: (title: string, filePath: string, fileType: string, fileSize: number, pageCount: number | null, category: string, tags: string) =>
        ipcInvoke<KBDocumentDTO>('kb_add_document', { title, filePath, fileType, fileSize, pageCount, category, tags }),
    listDocuments: () =>
        ipcInvoke<KBDocumentDTO[]>('kb_list_documents'),
    deleteDocument: (docId: string) =>
        ipcInvoke<void>('kb_delete_document', { docId }),
    updateParsedMd: (docId: string, parsedMd: string) =>
        ipcInvoke<void>('kb_update_parsed_md', { docId, parsedMd }),
    updateEmbeddingStatus: (docId: string, embeddingStatus: 'pending' | 'parsing' | 'done' | 'failed') =>
        ipcInvoke<void>('kb_update_embedding_status', { docId, embeddingStatus }),
    readFileBytes: (filePath: string) =>
        ipcInvoke<number[]>('kb_read_file_bytes', { filePath }),
    /** Ingest a file into the knowledge base (validates type, saves to data dir, creates DB record) */
    ingestFile: (fileName: string, fileType: string, fileSize: number, base64Content: string) =>
        ipcInvoke<KBDocumentDTO>('kb_ingest_file', { fileName, fileType, fileSize, base64Content }),
    updateCategory: (docId: string, category: string) =>
        ipcInvoke<void>('kb_update_category', { docId, category }),
    updateTags: (docId: string, tags: string) =>
        ipcInvoke<void>('kb_update_tags', { docId, tags }),
};

// ═══════════════════════════════════════════════════════
// SciPlot API
// ═══════════════════════════════════════════════════════

export const sciplotApi = {
    executePlot: (code: string, prompt?: string) =>
        ipcInvoke<PlotExecutionResult>('sciplot_execute', { code, prompt }),
    saveChart: (title: string, chart_type: string, plotly_json: string, config_json: string) =>
        ipcInvoke<ChartRecordDTO>('sciplot_save_chart', { title, chart_type, plotly_json, config_json }),
    listCharts: () =>
        ipcInvoke<ChartRecordDTO[]>('sciplot_list_charts'),
    deleteChart: (chartId: string) =>
        ipcInvoke<void>('sciplot_delete_chart', { chartId }),
};

// ═══════════════════════════════════════════════════════
// Upscayl API
// ═══════════════════════════════════════════════════════

export const upscaylApi = {
    listModels: () =>
        ipcInvoke<string[]>('upscayl_list_models'),
    process: (inputPath: string, outputPath: string, modelName: string, scale: number) =>
        ipcInvoke<string>('upscayl_process', { inputPath, outputPath, modelName, scale }),
};

// ═══════════════════════════════════════════════════════
// BioDiagram API
// ═══════════════════════════════════════════════════════

export const biodiagramApi = {
    generateFromDoc: (prompt: string, docId?: string, referenceText?: string) =>
        ipcInvoke<BioDiagramGenerationResult>('biodiagram_generate_from_doc', {
            prompt,
            docId: docId ?? null,
            referenceText: referenceText ?? null,
        }),
};

// ═══════════════════════════════════════════════════════
// App Config API
// ═══════════════════════════════════════════════════════

export const appApi = {
    getConfig: () => ipcInvoke<Record<string, unknown>>('get_app_config'),
    getDbStats: () => ipcInvoke<Record<string, unknown>>('get_db_stats'),
};

// ═══════════════════════════════════════════════════════
// AnythingLLM Sidecar API
// ═══════════════════════════════════════════════════════

export interface SidecarStatusDTO {
    state: 'running' | 'stopped' | 'starting' | 'error' | 'unhealthy';
    port: number | null;
    message: string | null;
}

export const sidecarApi = {
    start: () => ipcInvoke<SidecarStatusDTO>('sidecar_start'),
    stop: () => ipcInvoke<SidecarStatusDTO>('sidecar_stop'),
    getStatus: () => ipcInvoke<SidecarStatusDTO>('sidecar_get_status'),
};

// ═══════════════════════════════════════════════════════
// Vector Search API (Zvec)
// ═══════════════════════════════════════════════════════

export interface VectorSearchResultDTO {
    doc_id: string;
    score: number;
    metadata: Record<string, unknown> | null;
}

export const vectorApi = {
    searchSimilar: (queryEmbedding: number[], topK?: number) =>
        ipcInvoke<VectorSearchResultDTO[]>('kb_search_similar', { queryEmbedding, topK }),
    embedDocument: (docId: string) =>
        ipcInvoke<string>('kb_embed_document', { docId }),
};

// ═══════════════════════════════════════════════════════
// Auth API (Stubs — Phase 1.6)
// ═══════════════════════════════════════════════════════

export interface AuthTokenDTO {
    token: string | null;
    expires_at: string | null;
    institution: string | null;
    authenticated: boolean;
}

export const authApi = {
    login: (institutionId?: string) =>
        ipcInvoke<AuthTokenDTO>('auth_login', { institutionId }),
    logout: () => ipcInvoke<AuthTokenDTO>('auth_logout'),
    getToken: () => ipcInvoke<AuthTokenDTO>('auth_get_token'),
};

const _tauriClient = {
    settings: settingsApi,
    chat: chatApi,
    kb: kbApi,
    sciplot: sciplotApi,
    upscayl: upscaylApi,
    app: appApi,
    sidecar: sidecarApi,
    vector: vectorApi,
    auth: authApi,
    biodiagram: biodiagramApi,
    orchestrator: {
        generateFromNL: (prompt: string, apiKey?: string, baseUrl?: string, model?: string) =>
            ipcInvoke<any>('orchestrator_generate_from_nl', { prompt, apiKey, baseUrl, model }),
        execute: (workflowJson: string) => ipcInvoke<any>('orchestrator_execute', { workflowJson }),
        executeSingle: (workflowJson: string, nodeId: string) =>
            ipcInvoke<any>('orchestrator_execute_single', { workflowJson, nodeId }),
    },
};

export const tauriClient = _tauriClient;
