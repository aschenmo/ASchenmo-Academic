/**
 * ChatView — Full chat interface with Tauri IPC persistence.
 * Sessions & messages are stored in SQLite via Rust backend.
 * AI responses will be streamed via LiteLLM proxy sidecar.
 */
import { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useChatStore } from '../../stores/useChatStore';
import { useSettingsStore, type McpServer } from '../../stores/useSettingsStore';
import { useAppStore } from '../../stores/useAppStore';
import { tauriClient, chatApi, kbApi, ipcStream, type KBDocumentDTO } from '../../services/tauri-client';
import MarkdownRenderer from '../../components/MarkdownRenderer';
import SearchResultCard from './components/SearchResultCard';
import AcademicPaperCard from './components/AcademicPaperCard';
import { searchAcademic } from '../../services/searchService';
import type { SearchResult, AcademicPaper } from '../../types/search';
import { autoCallTools, buildToolContext } from '../../services/autoToolCaller';


/** Attachment ready to be sent with the next message */
interface ChatAttachment {
    id: string;
    name: string;
    type: 'image' | 'text';
    /** base64 data for images, text content for text files */
    data: string;
    /** MIME type for images */
    mimeType?: string;
    /** Parsing status: parsing (spinner), ready (green), failed (red X) */
    status?: 'parsing' | 'ready' | 'failed';
}

export interface LlmFunctionTool {
    type: 'function';
    function: {
        name: string;
        description: string;
        parameters: Record<string, unknown>;
    };
}

/** Heuristic: does this model ID likely support vision/multimodal? */
const VISION_MODEL_RE = /qwen.*vl|gpt-4o|gpt-4-turbo|glm.*v|gemini|claude-3|pixtral|internvl|minicpm.*v|yi-vision|cogvlm|llava|mimo.*v/i;
function supportsVision(modelId: string): boolean {
    return VISION_MODEL_RE.test(modelId);
}

/** Text file extensions we can read directly */
const TEXT_EXTS = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'html', 'htm', 'rtf', 'log', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'sh', 'py', 'js', 'ts', 'jsx', 'tsx', 'css', 'sql', 'r', 'c', 'cpp', 'h', 'java', 'rs', 'go', 'tex', 'bib']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif']);
const STRUCTURED_DOC_EXTS = new Set(['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'ods', 'odp', 'epub']);
const KB_INGEST_SUPPORTED_EXTS = new Set(['pdf', 'doc', 'docx', 'txt', 'md', 'markdown', 'rtf', 'odt', 'csv', 'tsv', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp', 'json', 'xml', 'html', 'htm', 'epub']);

const ORCHESTRATOR_BACKEND_URL = (
    import.meta.env.VITE_ORCHESTRATOR_BACKEND_URL as string | undefined
)?.trim() || 'http://127.0.0.1:8765';

const MCP_SELECTION_STORAGE_KEY = 'aa_chat_selected_mcp_server_ids';

/** Detect if text is primarily Chinese */
function isChinese(text: string): boolean {
    const chineseChars = text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g);
    return (chineseChars?.length || 0) / Math.max(text.length, 1) > 0.15;
}

/** Deep Thinking system prompt */
const DEEP_THINKING_PROMPT = `你正在使用**深度思考模式** — 一个用于严谨、多步骤推理的高级分析框架。

核心要求：
1. 将问题分解为子问题
2. 从多个角度分析每个子问题（科学、实践、反向思考）
3. 评估证据质量 — 区分事实与假设
4. 跨学科交叉引用信息
5. 综合形成全面、结构化的答案

格式要求（非常重要）：
- 将你的所有内部推理、草稿和思考过程包裹在 <think>...</think> 标签内
- 在 </think> 标签之后，写出最终的精炼答案
- 最终答案必须使用正确的 Markdown 格式（标题、列表、加粗、代码块等）
- 尽可能详尽、精确，并引用来源
- 如果不确定，明确说明置信度

<think> 标签内应包含的内容示例：
- 分解问题的步骤
- 列出可能的方法
- 评估优缺点
- 发现推理中的潜在错误
- 起草和修改答案

示例格式：
<think>
1. 问题分析：用户想要...
2. 可能的方案：
   - 方案A：优点...缺点...
   - 方案B：优点...缺点...
3. 最佳选择：基于...考虑，选择方案A
4. 潜在问题：需要注意...
</think>

[这里是最终答案，使用 Markdown 格式]

始终展示完整的推理链。深度优先于速度。`;

export default function ChatView() {
    const {
        sessions, messages, activeSessionId, isStreaming, streamingContent,
        webSearchEnabled, deepThinkingEnabled, academicSearchEnabled,
        searchResults, academicPapers, knowledgeBases, selectedKnowledgeBaseIds,
        setActiveSession, addSession, addMessage,
        deleteSession, togglePinSession, renameSession, updateSessionMeta,
        toggleWebSearch, toggleDeepThinking, toggleAcademicSearch,
        setStreaming, setStreamingContent, setSearchResults, setAcademicPapers, clearSearchResults,
        loadSessions, loadMessages, loadKnowledgeBases,
        toggleKnowledgeBaseSelection, setKnowledgeBaseSelection, clearKnowledgeBaseSelection,
    } = useChatStore();

    const { providers, setDefaultModel } = useSettingsStore();
    const { addNotification } = useAppStore();
    const [inputText, setInputText] = useState('');
    const [selectedProviderId, setSelectedProviderId] = useState('');
    const [selectedModelId, setSelectedModelId] = useState('');
    const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
    const [renamingTitle, setRenamingTitle] = useState('');
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
    const abortControllerRef = useRef<AbortController | null>(null);
    const [searchingWeb, setSearchingWeb] = useState(false);
    const [searchingAcademic, setSearchingAcademic] = useState(false);
    const [searchingAuto, setSearchingAuto] = useState(false);
    const [inputTranslating, setInputTranslating] = useState(false);
    const [showKnowledgeBasePicker, setShowKnowledgeBasePicker] = useState(false);
    const [showMcpPicker, setShowMcpPicker] = useState(false);
    const [userDisplayName, setUserDisplayName] = useState(() =>
        localStorage.getItem('aschenmo-user-display-name') || 'ASchenmo'
    );
    const [userAvatar, setUserAvatar] = useState(() =>
        localStorage.getItem('aschenmo-user-avatar') || 'bi-person'
    );
    const [showAvatarPicker, setShowAvatarPicker] = useState(false);
    const avatarFileRef = useRef<HTMLInputElement>(null);
    const knowledgePickerRef = useRef<HTMLDivElement>(null);
    const mcpPickerRef = useRef<HTMLDivElement>(null);
    const { searchEngines, searchResultCount, academicEngines, academicResultCount, mcpServers } = useSettingsStore();
    const [selectedMcpServerIds, setSelectedMcpServerIds] = useState<string[]>(() => {
        try {
            const raw = localStorage.getItem(MCP_SELECTION_STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
        } catch {
            return [];
        }
    });

    // Load sessions from DB on mount
    useEffect(() => { loadSessions(); }, [loadSessions]);
    useEffect(() => { void loadKnowledgeBases(); }, [loadKnowledgeBases]);

    const currentSession = sessions.find((s) => s.id === activeSessionId);
    const sessionMessages = messages.filter((m) => m.sessionId === activeSessionId);
    const chatProviders = useMemo(
        () => providers
            .filter((p) => p.enabled)
            .map((p) => ({
                ...p,
                models: p.models.filter((m) => (m.enabled ?? true) && (m.type === 'chat' || m.type === 'code')),
            }))
            .filter((p) => p.models.length > 0),
        [providers]
    );

    const selectedProvider = chatProviders.find((p) => p.id === selectedProviderId) || null;
    const selectedModels = selectedProvider?.models || [];
    const orderedSessions = sessions;
    const selectedKnowledgeBases = useMemo(
        () => knowledgeBases.filter((doc) => selectedKnowledgeBaseIds.includes(doc.id)),
        [knowledgeBases, selectedKnowledgeBaseIds],
    );
    const enabledMcpServers = useMemo(
        () => mcpServers.filter((s) => s.enabled),
        [mcpServers],
    );
    const selectedMcpServers = useMemo(
        () => enabledMcpServers.filter((s) => selectedMcpServerIds.includes(s.id)),
        [enabledMcpServers, selectedMcpServerIds],
    );

    // Auto-scroll
    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [sessionMessages.length, streamingContent]);

    // Auto-resize textarea
    useEffect(() => {
        const el = inputRef.current;
        if (el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 400) + 'px'; }
    }, [inputText]);

    useEffect(() => {
        const handler = (evt: MouseEvent) => {
            const target = evt.target as Node;
            if (knowledgePickerRef.current && !knowledgePickerRef.current.contains(target)) {
                setShowKnowledgeBasePicker(false);
            }
            if (mcpPickerRef.current && !mcpPickerRef.current.contains(target)) {
                setShowMcpPicker(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    useEffect(() => {
        const enabledServerIds = new Set(mcpServers.filter((s) => s.enabled).map((s) => s.id));
        const filtered = selectedMcpServerIds.filter((id) => enabledServerIds.has(id));
        if (filtered.length !== selectedMcpServerIds.length) {
            setSelectedMcpServerIds(filtered);
            localStorage.setItem(MCP_SELECTION_STORAGE_KEY, JSON.stringify(filtered));
        }
    }, [mcpServers, selectedMcpServerIds]);

    useEffect(() => {
        if (chatProviders.length === 0) return;
        if (!activeSessionId || !currentSession) {
            if (!selectedProviderId || !chatProviders.some((p) => p.id === selectedProviderId)) {
                setSelectedProviderId(chatProviders[0].id);
                setSelectedModelId(chatProviders[0].models[0]?.id || '');
            }
            return;
        }

        const matchedProvider = chatProviders.find((p) => p.id === currentSession.provider)
            || chatProviders.find((p) => p.name === currentSession.provider)
            || chatProviders.find((p) => p.models.some((m) => m.id === currentSession.model));
        if (!matchedProvider) return;

        if (selectedProviderId !== matchedProvider.id) {
            setSelectedProviderId(matchedProvider.id);
        }
        const matchedModel = matchedProvider.models.find(
            (m) => m.id === currentSession.model || m.name === currentSession.model
        );
        const nextModelId = (matchedModel || matchedProvider.models[0])?.id || '';
        if (nextModelId && selectedModelId !== nextModelId) {
            setSelectedModelId(nextModelId);
        }
        // Session model no longer exists under provider: auto-fix to provider's first model.
        if (!matchedModel && activeSessionId && nextModelId) {
            addNotification({
                type: 'warning',
                title: '模型已自动切换',
                message: `原模型 "${currentSession.model}" 不可用，已回退至 "${nextModelId}"`,
            });
            void updateSessionMeta(activeSessionId, matchedProvider.id, nextModelId);
        }
    }, [chatProviders, activeSessionId, currentSession, selectedProviderId, selectedModelId, updateSessionMeta]);

    useEffect(() => {
        if (!selectedModelId) return;
        setDefaultModel('chat', selectedModelId);
    }, [selectedModelId, setDefaultModel]);

    const handleNewSession = async () => {
        const provider = selectedProvider?.id || chatProviders[0]?.id || 'modelscope';
        const model = selectedModelId || selectedProvider?.models[0]?.id || chatProviders[0]?.models[0]?.id || 'DeepSeek-V3';
        await addSession(`对话 ${sessions.length + 1}`, provider, model);
    };

    const toggleMcpServerSelection = useCallback((serverId: string) => {
        setSelectedMcpServerIds((prev) => {
            const set = new Set(prev);
            if (set.has(serverId)) set.delete(serverId);
            else set.add(serverId);
            const next = Array.from(set);
            localStorage.setItem(MCP_SELECTION_STORAGE_KEY, JSON.stringify(next));
            return next;
        });
    }, []);

    const buildKnowledgeBaseSystemContext = useCallback((): string | null => {
        if (selectedKnowledgeBases.length === 0) return null;

        const snippets = selectedKnowledgeBases.map((doc, idx) => {
            const parsedText = (doc.parsed_md || '').trim();
            const excerpt = parsedText.length > 0
                ? parsedText.slice(0, 2000)
                : `[该文档尚未完成文本解析，可基于标题和文件类型进行保守引用]\n标题: ${doc.title}\n文件类型: ${doc.file_type}\n入库时间: ${doc.created_at}`;
            return `[KB-${idx + 1}] id=${doc.id}\n标题: ${doc.title}\n${excerpt}`;
        });

        return `【知识库上下文】以下是用户勾选的本地知识库文档片段。你应优先基于这些内容回答，并在引用时标注 [KB-1] [KB-2] 等编号。\n\n${snippets.join('\n\n')}`;
    }, [selectedKnowledgeBases]);

    const buildMcpToolDefinitions = useCallback((servers: McpServer[]): LlmFunctionTool[] => {
        return servers.map((server) => {
            const safeId = server.id.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32) || 'server';
            return {
                type: 'function',
                function: {
                    name: `mcp_${safeId}_invoke`,
                    description: `Call MCP server "${server.name}" (${server.type.toUpperCase()}) at ${server.url || 'N/A'}`,
                    parameters: {
                        type: 'object',
                        properties: {
                            action: { type: 'string', description: 'Target MCP tool/action name to invoke' },
                            input: { type: 'string', description: 'Natural language input for the MCP tool' },
                            arguments: { type: 'object', description: 'Structured arguments passed to the MCP tool' },
                        },
                        required: ['action'],
                    },
                },
            };
        });
    }, []);

    const executeMcpTool = useCallback(async (_toolCallId: string, functionName: string, args: any): Promise<any> => {
        // Extract server ID from function name (e.g., mcp_brave_search_invoke -> brave_search)
        const match = functionName.match(/^mcp_(.+)_invoke$/);
        const serverSafeId = match ? match[1] : null;

        const server = mcpServers.find(s => s.id.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32) === serverSafeId);
        if (!server) {
            return { error: `MCP Server not found for: ${functionName}` };
        }

        try {
            console.info('[MCP] Invoking tool: %s on server: %s', args.action, server.name);
            const response = await fetch(`${ORCHESTRATOR_BACKEND_URL}/mcp/invoke`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    server_id: server.id,
                    action: args.action,
                    input: args.input || '',
                    arguments: args.arguments || {}
                }),
            });

            if (!response.ok) {
                const errText = await response.text();
                throw new Error(`MCP Backend Error: ${errText}`);
            }

            const result = await response.json();
            return result.output || result;
        } catch (err) {
            console.error('[MCP] Execution failed:', err);
            return { error: String(err) };
        }
    }, [mcpServers]);

    const fileToBase64 = useCallback(async (file: File): Promise<string> => {
        const arrayBuf = await file.arrayBuffer();
        const uint8 = new Uint8Array(arrayBuf);
        let binary = '';
        for (let i = 0; i < uint8.length; i++) {
            binary += String.fromCharCode(uint8[i]);
        }
        return btoa(binary);
    }, []);

    const tryExtractDocumentViaBackend = useCallback(async (file: File): Promise<string | null> => {
        try {
            const base64 = await fileToBase64(file);
            const ext = file.name.split('.').pop()?.toLowerCase() || '';
            const response = await fetch(`${ORCHESTRATOR_BACKEND_URL}/documents/extract`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    filename: file.name,
                    filetype: ext,
                    base64_content: base64,
                    engine: 'local',
                }),
            });
            if (!response.ok) return null;
            const data = await response.json();
            if (!data || data.ok !== true) return null;
            return typeof data.markdown === 'string' ? data.markdown : null;
        } catch {
            return null;
        }
    }, [fileToBase64]);

    const isBackendAvailable = useCallback(async (): Promise<boolean> => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1500);
        try {
            const res = await fetch(`${ORCHESTRATOR_BACKEND_URL}/health`, { signal: ctrl.signal });
            return res.ok;
        } catch {
            return false;
        } finally {
            clearTimeout(timer);
        }
    }, []);

    const triggerVectorIngest = useCallback(async (docId: string, filePath: string): Promise<boolean> => {
        try {
            const resp = await fetch(`${ORCHESTRATOR_BACKEND_URL}/documents/ingest?doc_id=${docId}&file_path=${encodeURIComponent(filePath)}`, {
                method: 'POST',
            });
            if (!resp.ok) return false;
            const data = await resp.json().catch(() => null) as { ok?: boolean } | null;
            return Boolean(data?.ok);
        } catch {
            return false;
        }
    }, []);

    /** Perform web search via Tavily (or other configured search engine) */
    /** Extract structured search terms from user's raw question */
    const extractSearchQuery = useCallback((rawInput: string): string => {
        // Remove common filler words/phrases to make a better search query
        let q = rawInput
            .replace(/^(请问|请|帮我|麻烦|我想知道|告诉我|能不能|可以|查一下|搜索一下|搜一下|查找|了解|介绍)[，、：:]?\s*/g, '')
            .replace(/[？?！!。.]+$/g, '')
            .trim();
        // If the question is very long, truncate for search
        if (q.length > 120) q = q.slice(0, 120);
        // If the extraction left something too short, fallback to raw
        if (q.length < 3) q = rawInput.slice(0, 120);
        return q;
    }, []);

    /** Call a specific search engine API */
    const callSearchEngine = useCallback(async (engine: { id: string; name: string; apiKey: string; baseUrl: string }, query: string, maxResults: number): Promise<{ title: string; url: string; content: string }[]> => {
        // ── Tavily ──
        if (engine.id === 'tavily' || engine.baseUrl.includes('tavily')) {
            const url = (engine.baseUrl || 'https://api.tavily.com').replace(/\/+$/, '') + '/search';
            console.info('[WebSearch] Calling Tavily: %s q=%s', url, query);
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${engine.apiKey}` },
                body: JSON.stringify({ query, max_results: maxResults, search_depth: 'basic', include_answer: false }),
            });
            if (!res.ok) {
                const errBody = await res.text().catch(() => '');
                throw new Error(`Tavily ${res.status}: ${errBody.slice(0, 300)}`);
            }
            const data = await res.json();
            console.info('[WebSearch] Tavily returned %d results', data.results?.length || 0);
            return (data.results || []).map((r: { title: string; url: string; content: string }) => ({
                title: r.title, url: r.url, content: r.content,
            }));
        }

        // ── Brave ──
        if (engine.id === 'brave' || engine.baseUrl.includes('brave')) {
            const url = (engine.baseUrl || 'https://api.search.brave.com/res/v1/web/search').replace(/\/+$/, '');
            console.info('[WebSearch] Calling Brave: %s q=%s', url, query);
            const res = await fetch(`${url}?q=${encodeURIComponent(query)}&count=${maxResults}`, {
                method: 'GET',
                headers: { 'X-Subscription-Token': engine.apiKey, 'Accept': 'application/json' },
            });
            if (!res.ok) {
                const errBody = await res.text().catch(() => '');
                throw new Error(`Brave ${res.status}: ${errBody.slice(0, 300)}`);
            }
            const data = await res.json();
            const results = (data.web?.results || []).slice(0, maxResults);
            console.info('[WebSearch] Brave returned %d results', results.length);
            return results.map((r: { title: string; url: string; description: string }) => ({
                title: r.title, url: r.url, content: r.description,
            }));
        }

        // ── Perplexity ──
        if (engine.id === 'perplexity' || engine.baseUrl.includes('perplexity')) {
            const url = (engine.baseUrl || 'https://api.perplexity.ai').replace(/\/+$/, '') + '/chat/completions';
            console.info('[WebSearch] Calling Perplexity: %s q=%s', url, query);
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${engine.apiKey}` },
                body: JSON.stringify({
                    model: 'sonar',
                    messages: [
                        { role: 'system', content: 'Be precise and concise. Return a factual summary with sources.' },
                        { role: 'user', content: query },
                    ],
                }),
            });
            if (!res.ok) {
                const errBody = await res.text().catch(() => '');
                throw new Error(`Perplexity ${res.status}: ${errBody.slice(0, 300)}`);
            }
            const data = await res.json();
            const answer = data.choices?.[0]?.message?.content || '';
            const citations: string[] = data.citations || [];
            console.info('[WebSearch] Perplexity returned answer (%d chars), %d citations', answer.length, citations.length);
            return citations.length > 0
                ? citations.map((citUrl: string, i: number) => ({
                    title: `来源 ${i + 1}`, url: citUrl, content: i === 0 ? answer : '',
                }))
                : [{ title: 'Perplexity AI', url: 'https://perplexity.ai', content: answer }];
        }

        throw new Error(`不支持的搜索引擎: ${engine.name}`);
    }, []);

    /** Web search with query optimization + multi-engine failover */
    const performWebSearch = useCallback(async (rawQuery: string): Promise<SearchResult[]> => {
        // Get all enabled API engines with keys
        const enabledEngines = searchEngines.filter(e => e.type === 'api' && e.enabled && e.apiKey);
        if (enabledEngines.length === 0) {
            addNotification({ type: 'warning', title: '搜索未配置', message: '请在设置 → 联网检索中启用并配置至少一个搜索引擎 API Key' });
            return [];
        }

        // Extract optimized search keywords from user's question
        const searchQuery = extractSearchQuery(rawQuery);
        console.info('[WebSearch] Raw: "%s" → Optimized: "%s"', rawQuery, searchQuery);
        console.info('[WebSearch] Available engines: %s', enabledEngines.map(e => e.name).join(', '));

        const maxResults = searchResultCount || 5;

        // Try each enabled engine in order, failover on error (rate limit, network, etc.)
        for (const engine of enabledEngines) {
            try {
                const results = await callSearchEngine(engine, searchQuery, maxResults);
                if (results.length > 0) {
                    console.info('[WebSearch] ✅ %s returned %d results', engine.name, results.length);
                    // Convert to SearchResult[] with source property
                    return results.map(r => ({
                        title: r.title,
                        url: r.url,
                        content: r.content,
                        source: engine.name,
                    }));
                }
                console.warn('[WebSearch] %s returned 0 results, trying next engine...', engine.name);
            } catch (err) {
                console.warn('[WebSearch] %s failed: %s, trying next engine...', engine.name, String(err));
            }
        }

        // All engines failed
        addNotification({ type: 'error', title: '搜索失败', message: `所有搜索引擎均无法获取结果。请检查 API Key 和网络连接。` });
        return [];
    }, [searchEngines, searchResultCount, addNotification, extractSearchQuery, callSearchEngine]);

    /** Academic search with multi-engine failover */
    const performAcademicSearch = useCallback(async (rawQuery: string): Promise<AcademicPaper[]> => {
        // Get all enabled academic engines with keys
        const enabledEngines = academicEngines.filter(e => e.enabled && e.apiKey);
        if (enabledEngines.length === 0) {
            addNotification({ type: 'warning', title: '学术检索未配置', message: '请在设置 → 学术检索中启用并配置至少一个学术数据库 API Key' });
            return [];
        }

        const searchQuery = extractSearchQuery(rawQuery);
        console.info('[AcademicSearch] Query: "%s"', searchQuery);
        console.info('[AcademicSearch] Available engines: %s', enabledEngines.map(e => e.name).join(', '));

        const maxResults = academicResultCount || 10;

        // Try each enabled engine in order
        for (const engine of enabledEngines) {
            try {
                console.info('[AcademicSearch] Trying %s...', engine.name);
                const papers = await searchAcademic(searchQuery, engine.id, { maxResults });

                if (papers.length > 0) {
                    console.info('[AcademicSearch] ✅ %s returned %d papers', engine.name, papers.length);
                    return papers;
                }
                console.warn('[AcademicSearch] %s returned 0 results, trying next engine...', engine.name);
            } catch (err) {
                console.warn('[AcademicSearch] %s failed: %s, trying next engine...', engine.name, String(err));
            }
        }

        // All engines failed
        addNotification({ type: 'error', title: '学术检索失败', message: `所有学术数据库均无法获取结果。请检查 API Key 和网络连接。` });
        return [];
    }, [academicEngines, academicResultCount, addNotification, extractSearchQuery]);

    /** Build multimodal message content for OpenAI API format */
    const buildMultimodalContent = (text: string, imageAttachments: ChatAttachment[]) => {
        const parts: Array<{ type: string; text?: string; image_url?: { url: string } }> = [];
        parts.push({ type: 'text', text });
        for (const att of imageAttachments) {
            parts.push({
                type: 'image_url',
                image_url: { url: `data:${att.mimeType || 'image/png'};base64,${att.data}` },
            });
        }
        return parts;
    };


    /** Stream an LLM response directly from the frontend and handle multi-step tool loops */
    const streamFrontendLLM = useCallback(async (
        sessionId: string,
        initialMessages: Array<{ role: string; content: unknown }>,
        modelForSend: string,
        tools: LlmFunctionTool[] = [],
    ) => {
        const activeProvider = selectedProvider || providers.find(p => p.enabled && p.apiKey);
        if (!activeProvider || !activeProvider.apiKey) {
            addNotification({ type: 'error', title: '发送失败', message: '未配置可用的 AI 服务商' });
            setStreaming(false);
            return;
        }

        const baseUrl = (activeProvider.baseUrl || '').replace(/\/+$/, '');
        const currentMessages = [...initialMessages];
        let iteration = 0;
        const maxIterations = 5;

        try {
            while (iteration < maxIterations) {
                iteration++;
                let fullResponse = '';
                let toolCalls: any[] = [];

                console.info(`[FrontendLLM] Step ${iteration} started...`);

                // Create AbortController for cancellation support
                const controller = new AbortController();
                abortControllerRef.current = controller;

                const res = await fetch(`${baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${activeProvider.apiKey}`,
                    },
                    body: JSON.stringify({
                        model: modelForSend,
                        messages: currentMessages,
                        stream: true,
                        tools: tools.length > 0 ? tools : undefined,
                        tool_choice: tools.length > 0 ? 'auto' : undefined,
                    }),
                    signal: controller.signal,
                });

                if (!res.ok) {
                    const errorBody = await res.text();
                    throw new Error(`HTTP ${res.status}: ${errorBody.slice(0, 500)}`);
                }

                const reader = res.body?.getReader();
                const decoder = new TextDecoder();
                if (!reader) throw new Error('ReadableStream not supported');

                let buffer = '';
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';

                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed) continue;

                        // Extract JSON data from various SSE formats
                        let jsonStr = '';
                        if (trimmed.startsWith('data: ')) {
                            jsonStr = trimmed.slice(6).trim();
                        } else if (trimmed.startsWith('{')) {
                            // Non-standard format: bare JSON (e.g. LongCat)
                            jsonStr = trimmed;
                        } else {
                            continue;
                        }
                        if (jsonStr === '[DONE]') continue;

                        try {
                            const parsed = JSON.parse(jsonStr);
                            const choice = parsed.choices?.[0];
                            const delta = choice?.delta;

                            if (delta?.content) {
                                fullResponse += delta.content;
                                setStreamingContent(fullResponse);
                            }

                            if (delta?.tool_calls) {
                                for (const tc of delta.tool_calls) {
                                    if (tc.index === undefined) continue;
                                    const existing = toolCalls.find(e => e.index === tc.index);
                                    if (existing) {
                                        if (tc.id) existing.id = tc.id;
                                        if (tc.function?.name) existing.function.name += tc.function.name;
                                        if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
                                    } else {
                                        toolCalls.push({ ...tc });
                                    }
                                }
                            }
                        } catch { /* skip non-JSON lines */ }
                    }
                }

                // If no tool calls, we're done
                if (toolCalls.length === 0) {
                    if (fullResponse) {
                        await addMessage(sessionId, 'assistant', fullResponse, undefined, undefined, modelForSend);
                    }
                    break;
                }

                // Process tool calls
                console.info('[FrontendLLM] Handling %d tool calls...', toolCalls.length);
                const assistantMsg = {
                    role: 'assistant' as const,
                    content: fullResponse || '',
                    tool_calls: toolCalls.map(tc => ({
                        id: tc.id,
                        type: 'function',
                        function: tc.function
                    }))
                };

                // Save assistant tool_calls to DB
                await addMessage(
                    sessionId,
                    'assistant',
                    assistantMsg.content,
                    assistantMsg.tool_calls,
                    undefined,
                    modelForSend
                );

                currentMessages.push(assistantMsg);

                for (const tc of toolCalls) {
                    const funcName = tc.function.name;
                    let args = {};
                    try {
                        args = JSON.parse(tc.function.arguments);
                    } catch (e) {
                        console.error('[FrontendLLM] Failed to parse tool arguments:', tc.function.arguments);
                    }

                    const result = await executeMcpTool(tc.id, funcName, args);
                    const resultStr = typeof result === 'string' ? result : JSON.stringify(result);

                    // Save tool result to DB
                    await addMessage(
                        sessionId,
                        'tool',
                        resultStr,
                        undefined,
                        tc.id,
                        modelForSend
                    );

                    currentMessages.push({
                        role: 'tool',
                        tool_call_id: tc.id,
                        name: funcName,
                        content: resultStr,
                    } as any);
                }

                // Clear streaming content to indicate processing next step
                setStreamingContent(fullResponse + '\n\n*(正在调用工具...)*\n');
            }
        } catch (err) {
            // Don't show error for user-initiated abort
            if (err instanceof DOMException && err.name === 'AbortError') {
                console.info('[FrontendLLM] Stream aborted by user');
            } else {
                addNotification({ type: 'error', title: '执行出错', message: String(err) });
            }
        } finally {
            abortControllerRef.current = null;
            setStreaming(false);
            setStreamingContent('');
        }
    }, [selectedProvider, providers, addNotification, setStreaming, setStreamingContent, addMessage, executeMcpTool]);

    /** Stop the current streaming response */
    const handleStopStreaming = useCallback(async () => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
            abortControllerRef.current = null;
        }
        // Save partial content if any
        const partialContent = streamingContent;
        if (partialContent && activeSessionId) {
            const modelForSave = selectedModelId || selectedProvider?.models[0]?.id || '';
            await addMessage(activeSessionId, 'assistant', partialContent + '\n\n*(已停止生成)*', undefined, undefined, modelForSave);
        }
        setStreaming(false);
        setStreamingContent('');
    }, [streamingContent, activeSessionId, selectedModelId, selectedProvider, addMessage, setStreaming, setStreamingContent]);

    const handleSend = async () => {
        if (!inputText.trim() && attachments.length === 0) return;
        if (isStreaming) return;

        // Validate image attachments against model capability
        const imageAtts = attachments.filter(a => a.type === 'image');
        const textAtts = attachments.filter(a => a.type === 'text');
        const currentModelId = selectedModelId || selectedProvider?.models[0]?.id || '';

        if (imageAtts.length > 0 && !supportsVision(currentModelId)) {
            addNotification({
                type: 'warning',
                title: '当前模型不支持图片',
                message: `模型 "${currentModelId.split('/').pop()}" 不支持多模态。请切换到支持视觉的模型（如 Qwen-VL、GPT-4o、GLM-4V 等）`,
            });
            return;
        }

        let sessionId = activeSessionId;
        if (!sessionId) {
            const provider = selectedProvider?.id || chatProviders[0]?.id || 'modelscope';
            const model = currentModelId || chatProviders[0]?.models[0]?.id || 'DeepSeek-V3';
            const s = await addSession(inputText.slice(0, 30) || '新对话', provider, model);
            sessionId = s.id;
        }
        const boundSession = sessions.find((s) => s.id === sessionId);
        const modelForSend = boundSession?.model || currentModelId;

        // Build the user message text (with text attachments prepended)
        let userMessageText = inputText;
        if (textAtts.length > 0) {
            const attachmentBlock = textAtts.map(a =>
                `<doc name="${a.name}">\n${a.data.slice(0, 50000)}\n</doc>`
            ).join('\n\n');
            userMessageText = attachmentBlock + '\n\n' + inputText;
        }

        // Save user message to DB (text only, without base64 images)
        const displayContent = imageAtts.length > 0
            ? `${userMessageText}\n\n[📷 已附加 ${imageAtts.length} 张图片]`
            : userMessageText;
        await addMessage(sessionId!, 'user', displayContent, undefined, undefined, modelForSend);
        const savedInput = userMessageText;
        setInputText('');
        const savedAttachments = [...attachments];
        setAttachments([]);

        setStreaming(true);
        setStreamingContent('');

        // ── Auto Intent Recognition ─────────────────────────────────
        // When neither manual switch is on, auto-detect intent and call tools.
        let autoToolMessages: Array<{ role: 'system'; content: string }> = [];
        const manualSearchActive = webSearchEnabled || academicSearchEnabled;

        if (!manualSearchActive) {
            setSearchingAuto(true);
            try {
                const toolResult = await autoCallTools(savedInput, {
                    performWebSearch,
                    academicProvider: academicEngines.find(e => e.enabled && e.apiKey)?.id || 'openalex',
                    academicMaxResults: academicResultCount || 10,
                });

                if (toolResult.anyToolCalled) {
                    autoToolMessages = buildToolContext(toolResult);
                    console.info('[AutoAgent] Intent: %o, %d context messages generated in %dms',
                        toolResult.intent, autoToolMessages.length, toolResult.durationMs);

                    // Update UI state for search result cards
                    if (toolResult.webSearch && toolResult.webSearch.length > 0) {
                        setSearchResults(toolResult.webSearch);
                    }
                    if (toolResult.academicPapers && toolResult.academicPapers.length > 0) {
                        setAcademicPapers(toolResult.academicPapers);
                    }
                }
            } catch (err) {
                console.error('[AutoAgent] Auto tool calling failed:', err);
            }
            setSearchingAuto(false);
        }

        // Determine if we need frontend-direct streaming
        const selectedKbContext = buildKnowledgeBaseSystemContext();
        const selectedMcpTools = buildMcpToolDefinitions(selectedMcpServers);
        const needsFrontendStream = imageAtts.length > 0 || textAtts.length > 0
            || webSearchEnabled || deepThinkingEnabled
            || autoToolMessages.length > 0
            || !!selectedKbContext
            || selectedMcpTools.length > 0;

        if (needsFrontendStream) {
            // Build messages array for the LLM
            const llmMessages: Array<{ role: string; content: unknown }> = [];

            // System prompt
            if (deepThinkingEnabled) {
                llmMessages.push({ role: 'system', content: DEEP_THINKING_PROMPT });
            } else {
                llmMessages.push({ role: 'system', content: '你是 ASchenmo Academic 的学术研究助手。你擅长帮助用户进行文献综述、数据分析、论文写作和学术问答。请用简洁准确的语言回答，必要时使用 Markdown 格式。' });
            }

            // ── Knowledge Base RAG Injection ──
            if (selectedKnowledgeBaseIds.length > 0) {
                setSearchingAuto(true); // Reuse auto search state for KB too
                try {
                    const kbRes = await fetch(`${ORCHESTRATOR_BACKEND_URL}/documents/search`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            query: savedInput,
                            doc_ids: selectedKnowledgeBaseIds,
                            limit: 8
                        })
                    });
                    if (kbRes.ok) {
                        const data = await kbRes.json();
                        if (data.results && data.results.length > 0) {
                            const kbContext = data.results.map((r: any, i: number) =>
                                `[知识库片段-${i + 1}] (文档ID: ${r.doc_id})\n内容: ${r.content}`
                            ).join('\n\n');
                            llmMessages.push({
                                role: 'system',
                                content: `【本地知识库检索】以下是针对你问题的语义检索结果。你必须优先基于这些本地文献片段进行回答。引用时使用 [知识库片段-1] 等编号。\n\n${kbContext}`,
                            });
                            console.info('[KB-RAG] Injected %d chunks into context', data.results.length);
                        }
                    }
                } catch (err) {
                    console.error('[KB-RAG] Search failed:', err);
                }
                setSearchingAuto(false);
            }
            if (selectedMcpServers.length > 0) {
                const mcpContext = selectedMcpServers.map((server, idx) =>
                    `[MCP-${idx + 1}] ${server.name}\n协议: ${server.type}\n地址: ${server.url || '未配置'}`
                ).join('\n\n');
                llmMessages.push({
                    role: 'system',
                    content: `【MCP 工具集】用户已启用以下 MCP 工具能力。请在需要外部数据、文档抽取、OCR 或结构化处理时优先调用 tools，并在最终回答说明用到的 MCP 能力。\n\n${mcpContext}`,
                });
            }

            // ── Auto tool context injection (when no manual switch is on) ──
            if (autoToolMessages.length > 0) {
                for (const msg of autoToolMessages) {
                    llmMessages.push(msg);
                }
            }

            // Web search context injection (manual switch)
            if (webSearchEnabled) {
                setSearchingWeb(true);
                try {
                    const results = await performWebSearch(savedInput);
                    if (results.length > 0) {
                        const searchContext = results.map((r, i) =>
                            `[${i + 1}] ${r.title} (${r.url})\n${r.content}`
                        ).join('\n\n');
                        llmMessages.push({
                            role: 'system',
                            content: `【联网搜索结果】以下是针对用户问题的实时网络搜索结果。你必须基于这些搜索结果来回答用户的问题，确保答案准确、时效性强。引用来源时使用 [1]、[2] 等编号标注。\n\n${searchContext}\n\n请基于以上搜索结果回答用户问题，不要声称无法联网。`,
                        });
                        console.info('[WebSearch] Injected %d results into LLM context', results.length);
                        setSearchResults(results);
                    } else {
                        console.warn('[WebSearch] No results returned, LLM will answer from knowledge');
                    }
                } catch (err) {
                    console.error('[WebSearch] Error in search pipeline:', err);
                    addNotification({ type: 'error', title: '联网搜索出错', message: String(err) });
                }
                setSearchingWeb(false);
            }

            // Academic search context injection (manual switch)
            if (academicSearchEnabled) {
                setSearchingAcademic(true);
                try {
                    const papers = await performAcademicSearch(savedInput);
                    if (papers.length > 0) {
                        const academicContext = papers.map((p, i) =>
                            `[论文${i + 1}] ${p.title}\n作者: ${p.authors.join(', ')}\n期刊: ${p.journal || '未知'} (${p.year})\n${p.doi ? `DOI: ${p.doi}\n` : ''}${p.abstractText ? `摘要: ${p.abstractText.slice(0, 300)}...\n` : ''}引用数: ${p.citationCount || 0} · OA: ${p.isOA ? '是' : '否'}`
                        ).join('\n\n');
                        llmMessages.push({
                            role: 'system',
                            content: `【学术检索结果】以下是针对用户问题的学术论文检索结果。你必须基于这些学术文献来回答问题，确保答案具有学术权威性。引用论文时使用 [论文1]、[论文2] 等编号标注。\n\n${academicContext}\n\n请基于以上学术文献回答用户问题，提供准确的学术引用。`,
                        });
                        console.info('[AcademicSearch] Injected %d papers into LLM context', papers.length);
                        setAcademicPapers(papers);
                    } else {
                        console.warn('[AcademicSearch] No papers returned, LLM will answer from knowledge');
                    }
                } catch (err) {
                    console.error('[AcademicSearch] Error in search pipeline:', err);
                    addNotification({ type: 'error', title: '学术检索出错', message: String(err) });
                }
                setSearchingAcademic(false);
            }

            // Conversation history (last N messages)
            const historyMsgs = messages.filter(m => m.sessionId === sessionId).slice(-20);
            for (const hm of historyMsgs) {
                // Skip the message we just added
                if (hm.content === displayContent && hm.role === 'user') continue;
                llmMessages.push({ role: hm.role, content: hm.content });
            }

            // Current user message (with multimodal support)
            if (imageAtts.length > 0) {
                const savedImageAtts = savedAttachments.filter(a => a.type === 'image');
                llmMessages.push({
                    role: 'user',
                    content: buildMultimodalContent(savedInput, savedImageAtts),
                });
            } else {
                llmMessages.push({ role: 'user', content: savedInput });
            }

            await streamFrontendLLM(sessionId!, llmMessages, modelForSend, selectedMcpTools);
        } else {
            // Standard flow via Rust backend
            try {
                let fullResponse = '';
                const unlisten = await ipcStream<{ content: string; done: boolean }>(
                    'chat-stream-chunk',
                    (chunk) => {
                        fullResponse += chunk.content;
                        setStreamingContent(fullResponse);
                        if (chunk.done) {
                            setStreaming(false);
                            setStreamingContent('');
                            unlisten();
                            loadMessages(sessionId!);
                        }
                    }
                );
                console.info('[Chat] stream request: session=%s model=%s', sessionId, modelForSend);
                chatApi.streamRequest(
                    sessionId!, savedInput,
                    false, false,
                ).catch((err: unknown) => {
                    console.warn('[Chat] stream request failed, using simulation:', err);
                    unlisten();
                    simulateResponse(sessionId!, modelForSend, fullResponse);
                });
            } catch {
                simulateResponse(sessionId!, modelForSend);
            }
        }
    };

    const simulateResponse = (sessionId: string, modelUsed: string, _partial = '') => {
        const fakeResponse = '这是一个模拟的 AI 回复。在实际生产中，此消息将通过 LiteLLM Proxy 侧车流式返回。\n\n**已连接 Tauri IPC：**\n- ✅ 会话已持久化到 SQLite\n- ✅ 消息已保存到数据库\n- ⏳ LiteLLM Proxy 侧车待启动';
        let i = 0;
        const timer = setInterval(() => {
            if (i < fakeResponse.length) {
                setStreamingContent(fakeResponse.slice(0, i + 2));
                i += 2;
            } else {
                clearInterval(timer);
                void addMessage(sessionId, 'assistant', fakeResponse, undefined, undefined, modelUsed);
                setStreaming(false);
                setStreamingContent('');
            }
        }, 20);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
    };

    const handleProviderChange = (providerId: string) => {
        setSelectedProviderId(providerId);
        const provider = chatProviders.find((p) => p.id === providerId);
        const currentModel = selectedModelId || currentSession?.model || '';
        const modelExistsInProvider = !!provider?.models.some((m) => m.id === currentModel);
        const nextModelId = modelExistsInProvider ? currentModel : (provider?.models[0]?.id || '');
        setSelectedModelId(nextModelId);
        if (activeSessionId && provider && nextModelId) {
            void updateSessionMeta(activeSessionId, provider.id, nextModelId);
        }
    };

    const handleModelChange = (modelId: string) => {
        setSelectedModelId(modelId);
        if (activeSessionId && selectedProvider) {
            void updateSessionMeta(activeSessionId, selectedProvider.id, modelId);
        }
    };

    const handlePickFiles = () => {
        fileInputRef.current?.click();
    };

    const handlePickImages = () => {
        imageInputRef.current?.click();
    };

    /** Translate input text in-place (replaces content with translation) */
    const handleInputTranslate = useCallback(async () => {
        if (inputTranslating || !inputText.trim()) return;

        const targetLang = isChinese(inputText) ? '英文 (English)' : '简体中文';
        const prompt = `Translate the following text into ${targetLang}. Return ONLY the direct translation, without any conversational filler, explanations, or enclosing markdown blocks. Strictly preserve all original formatting, headers, lists, code blocks, and emojis.\n\nText to translate:\n\n${inputText}`;

        const activeProvider = selectedProvider || providers.find(p => p.enabled && p.apiKey);
        if (!activeProvider || !activeProvider.apiKey) {
            addNotification({ type: 'error', title: '翻译失败', message: '未配置可用的 AI 服务商' });
            return;
        }
        const candidateModels = activeProvider.models
            .filter(m => m.enabled !== false && (m.type === 'chat' || m.type === 'code'))
            .map(m => m.id);
        const preferredModel = candidateModels[0] || '';
        const modelsToTry = [preferredModel, ...candidateModels.filter(id => id !== preferredModel)];

        if (!preferredModel) {
            addNotification({ type: 'error', title: '翻译失败', message: '未找到可用模型' });
            return;
        }

        setInputTranslating(true);

        try {
            const baseUrl = (activeProvider.baseUrl || '').replace(/\/+$/, '');
            let result = '';
            let lastError = null;

            for (const currentModel of modelsToTry) {
                try {
                    const res = await fetch(`${baseUrl}/chat/completions`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${activeProvider.apiKey}`,
                        },
                        body: JSON.stringify({ model: currentModel, messages: [{ role: 'user', content: prompt }], stream: true }),
                    });

                    if (!res.ok) {
                        if (res.status === 429 && modelsToTry.length > 1) {
                            lastError = new Error(`HTTP 429 Too Many Requests: ${currentModel}`);
                            addNotification({ type: 'warning', title: '限流自动切换', message: `翻译模型 ${currentModel} 请求受限 (429)，自动切换至其他模型...` });
                            continue; // try next model
                        }
                        throw new Error(`HTTP ${res.status}`);
                    }

                    const reader = res.body?.getReader();
                    const decoder = new TextDecoder();
                    result = '';

                    if (reader) {
                        let buffer = '';
                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) break;
                            buffer += decoder.decode(value, { stream: true });
                            const lines = buffer.split('\n');
                            buffer = lines.pop() || '';
                            for (const line of lines) {
                                const trimmed = line.trim();
                                if (!trimmed) continue;

                                if (trimmed.startsWith('data: ')) {
                                    const data = trimmed.slice(6).trim();
                                    if (data === '[DONE]') continue;
                                    try {
                                        const parsed = JSON.parse(data);
                                        const delta = parsed.choices?.[0]?.delta?.content || '';
                                        result += delta;
                                        setInputText(result);
                                    } catch { /* skip */ }
                                } else if (trimmed.startsWith('{')) {
                                    try {
                                        const parsed = JSON.parse(trimmed);
                                        const delta = parsed.choices?.[0]?.delta?.content || '';
                                        result += delta;
                                        setInputText(result);
                                    } catch { /* skip */ }
                                }
                            }
                        }
                    }

                    // Success
                    lastError = null;
                    break;
                } catch (err) {
                    throw err;
                }
            }

            if (lastError) throw lastError;
        } catch (err) {
            addNotification({ type: 'error', title: '翻译失败', message: String(err) });
        } finally {
            setInputTranslating(false);
        }
    }, [inputText, inputTranslating, selectedProvider, providers, addNotification, setInputText]);

    /** Process selected files as chat context attachments (async-first, Grok-style) */
    const processFileAttach = useCallback(async (files: File[]) => {
        const backendAvailable = await isBackendAvailable();

        if (!backendAvailable) {
            addNotification({
                type: 'warning',
                title: '解析服务未连接',
                message: `127.0.0.1:8765 不可用，当前仅能完成文件入库，解析/向量化流程会失败。`,
            });
        }

        for (const file of files) {
            const ext = file.name.split('.').pop()?.toLowerCase() || '';

            if (IMAGE_EXTS.has(ext)) {
                try {
                    const base64 = await fileToBase64(file);
                    setAttachments(prev => [...prev, {
                        id: crypto.randomUUID(),
                        name: file.name,
                        type: 'image',
                        data: base64,
                        mimeType: file.type || `image/${ext === 'jpg' ? 'jpeg' : ext}`,
                        status: 'ready',
                    }]);
                } catch (err) {
                    addNotification({ type: 'error', title: '读取图片失败', message: `${file.name}: ${err}` });
                }
            } else {
                // Create a placeholder attachment immediately with 'parsing' status
                const attId = crypto.randomUUID();
                setAttachments(prev => [...prev, {
                    id: attId,
                    name: file.name,
                    type: 'text',
                    data: '',
                    status: 'parsing',
                }]);

                // Parse asynchronously
                (async () => {
                    try {
                        let parsedText: string | null = null;
                        if (TEXT_EXTS.has(ext)) {
                            parsedText = await file.text();
                        } else if (STRUCTURED_DOC_EXTS.has(ext) && backendAvailable) {
                            parsedText = await tryExtractDocumentViaBackend(file);
                        } else if (!STRUCTURED_DOC_EXTS.has(ext) && !TEXT_EXTS.has(ext)) {
                            setAttachments(prev => prev.map(a => a.id === attId ? { ...a, status: 'failed' as const, data: `不支持 .${ext} 格式` } : a));
                            return;
                        }

                        let ingestedDoc: KBDocumentDTO | null = null;
                        let ingestedDocId: string | null = null;
                        if (KB_INGEST_SUPPORTED_EXTS.has(ext)) {
                            const base64 = await fileToBase64(file);
                            ingestedDoc = await kbApi.ingestFile(file.name, ext, file.size, base64);
                            ingestedDocId = ingestedDoc.id;
                            const nextKbIds = Array.from(new Set([...selectedKnowledgeBaseIds, ingestedDoc.id]));
                            setKnowledgeBaseSelection(nextKbIds);
                        }

                        if (parsedText && parsedText.trim()) {
                            if (ingestedDocId && ingestedDoc) {
                                await kbApi.updateParsedMd(ingestedDocId, parsedText);
                                if (backendAvailable) {
                                    const ingestOk = await triggerVectorIngest(ingestedDocId, ingestedDoc.file_path);
                                    await kbApi.updateEmbeddingStatus(ingestedDocId, ingestOk ? 'done' : 'failed');
                                }
                            }
                            // Update attachment to 'ready' with parsed content
                            setAttachments(prev => prev.map(a => a.id === attId ? { ...a, status: 'ready' as const, data: parsedText! } : a));
                        } else {
                            if (ingestedDocId && STRUCTURED_DOC_EXTS.has(ext)) {
                                await kbApi.updateEmbeddingStatus(ingestedDocId, 'failed');
                            }
                            setAttachments(prev => prev.map(a => a.id === attId ? { ...a, status: 'failed' as const, data: `解析失败: ${file.name}` } : a));
                        }
                        await loadKnowledgeBases();
                    } catch (err) {
                        setAttachments(prev => prev.map(a => a.id === attId ? { ...a, status: 'failed' as const, data: `错误: ${err}` } : a));
                    }
                })();
            }
        }
    }, [
        addNotification,
        fileToBase64,
        tryExtractDocumentViaBackend,
        isBackendAvailable,
        triggerVectorIngest,
        selectedKnowledgeBaseIds,
        setKnowledgeBaseSelection,
        loadKnowledgeBases,
    ]);

    const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;
        void processFileAttach(files);
        e.target.value = '';
    };

    const handleImageInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;
        void processFileAttach(files);
        e.target.value = '';
    };

    const removeAttachment = (id: string) => {
        setAttachments(prev => prev.filter(a => a.id !== id));
    };

    const handleStartRename = (sessionId: string, currentTitle: string) => {
        setRenamingSessionId(sessionId);
        setRenamingTitle(currentTitle);
    };

    const handleSubmitRename = async (sessionId: string) => {
        const nextTitle = renamingTitle.trim();
        if (!nextTitle) {
            setRenamingSessionId(null);
            setRenamingTitle('');
            return;
        }
        const current = sessions.find((s) => s.id === sessionId);
        if (current && current.title !== nextTitle) {
            await renameSession(sessionId, nextTitle);
        }
        setRenamingSessionId(null);
        setRenamingTitle('');
    };

    // quickSend will be used when quick-action cards call handleSend after setting text

    return (
        <div className="flex h-full" style={{ background: 'var(--background-primary)' }}>
            {/* Ambient glow */}
            <div className="ambient-glow glow-1"></div>
            <div className="ambient-glow glow-2"></div>

            {/* Chat Session Sidebar (compact) */}
            <div className="w-60 shrink-0 flex flex-col" style={{ borderRight: '1px solid var(--border-primary)', background: 'var(--glass-bg)' }}>
                <div className="p-4">
                    <button onClick={handleNewSession}
                        className="w-full py-2.5 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 transition-all cursor-pointer"
                        style={{ background: 'var(--primary-500)' }}>
                        <i className="bi bi-plus-lg"></i> 新对话
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto px-3 space-y-1">
                    {orderedSessions.map((s) => (
                        <div key={s.id}
                            className={`w-full px-3 py-2 rounded-lg transition-all ${activeSessionId === s.id ? 'glass-panel' : ''}`}
                            style={{ color: activeSessionId === s.id ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                            {renamingSessionId === s.id ? (
                                <input
                                    value={renamingTitle}
                                    onChange={(e) => setRenamingTitle(e.target.value)}
                                    onBlur={() => { void handleSubmitRename(s.id); }}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            void handleSubmitRename(s.id);
                                        }
                                        if (e.key === 'Escape') {
                                            setRenamingSessionId(null);
                                            setRenamingTitle('');
                                        }
                                    }}
                                    autoFocus
                                    className="w-full text-xs bg-transparent rounded px-1 py-0.5 focus:outline-none"
                                    style={{ border: '1px solid var(--border-primary)', color: 'inherit' }}
                                />
                            ) : (
                                <button onClick={() => setActiveSession(s.id)}
                                    className="w-full text-left text-xs truncate cursor-pointer"
                                    style={{ color: 'inherit' }}>
                                    {s.title}
                                </button>
                            )}
                            <div className="flex items-center justify-end gap-1 mt-1">
                                <button
                                    onClick={(e) => { e.stopPropagation(); handleStartRename(s.id, s.title); }}
                                    title="重命名会话"
                                    className="w-5 h-5 rounded-md flex items-center justify-center cursor-pointer"
                                    style={{ color: 'var(--text-tertiary)' }}>
                                    <i className="bi bi-pencil-square" />
                                </button>
                                <button
                                    onClick={(e) => { e.stopPropagation(); togglePinSession(s.id); }}
                                    title={s.pinned ? '取消固定' : '固定到顶部'}
                                    className="w-5 h-5 rounded-md flex items-center justify-center cursor-pointer"
                                    style={{ color: s.pinned ? 'var(--primary-500)' : 'var(--text-tertiary)' }}>
                                    <i className={`bi ${s.pinned ? 'bi-pin-angle-fill' : 'bi-pin-angle'}`} />
                                </button>
                                <button
                                    onClick={(e) => { e.stopPropagation(); void deleteSession(s.id); }}
                                    title="删除会话"
                                    className="w-5 h-5 rounded-md flex items-center justify-center cursor-pointer"
                                    style={{ color: 'var(--text-tertiary)' }}>
                                    <i className="bi bi-trash3" />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Main Chat Area */}
            <div className="flex-1 flex flex-col min-w-0 relative z-10">
                <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={handleFileInputChange}
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.json,.xml,.html,.rtf,.epub,.tex,.bib"
                />
                <input
                    ref={imageInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={handleImageInputChange}
                    accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.tiff,.tif,.svg,.heic,.heif,.avif"
                />
                {/* Header */}
                <header className="h-14 flex items-center justify-between px-6 shrink-0"
                    style={{ borderBottom: '1px solid var(--glass-border)', background: 'var(--glass-bg)', backdropFilter: 'blur(12px)' }}>
                    <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs" style={{ background: 'var(--glass-bg-secondary)' }}>
                            <i className="bi bi-cloud-check" style={{ color: 'var(--primary-500)' }}></i>
                            <select
                                value={selectedProviderId}
                                onChange={(e) => handleProviderChange(e.target.value)}
                                className="bg-transparent text-xs focus:outline-none"
                                style={{ color: 'var(--text-secondary)' }}>
                                {chatProviders.map((p) => (
                                    <option key={p.id} value={p.id}>{p.name}</option>
                                ))}
                            </select>
                        </div>
                        <div className="h-4 w-[1px]" style={{ background: 'var(--border-primary)' }}></div>
                        <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs" style={{ background: 'var(--glass-bg-secondary)' }}>
                            <i className="bi bi-cpu" style={{ color: 'var(--accent-500)' }}></i>
                            <select
                                value={selectedModelId}
                                onChange={(e) => handleModelChange(e.target.value)}
                                className="bg-transparent text-xs focus:outline-none max-w-[260px]"
                                style={{ color: 'var(--text-secondary)' }}>
                                {selectedModels.map((m) => (
                                    <option key={m.id} value={m.id}>{m.name || m.id}</option>
                                ))}
                            </select>
                        </div>
                        {isStreaming && (
                            <span className="aa-status aa-answering text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--primary-500)' }}>
                                回答中
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-3">
                        <button onClick={handleNewSession}
                            className="px-4 py-1.5 rounded-lg text-xs font-bold text-white flex items-center gap-1.5 transition-all cursor-pointer"
                            style={{ background: 'var(--primary-500)' }}>
                            <i className="bi bi-plus-lg"></i>新对话
                        </button>
                        <div className="h-4 w-[1px]" style={{ background: 'var(--border-primary)' }}></div>
                        <h2 className="text-sm font-semibold truncate max-w-[200px]" style={{ color: 'var(--text-secondary)' }}>
                            {currentSession?.title || '—'}
                        </h2>
                    </div>
                </header>

                {/* Hidden avatar file input */}
                <input
                    ref={avatarFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                            const dataUrl = reader.result as string;
                            setUserAvatar(dataUrl);
                            localStorage.setItem('aschenmo-user-avatar', dataUrl);
                            setShowAvatarPicker(false);
                        };
                        reader.readAsDataURL(file);
                        e.target.value = '';
                    }}
                />

                {/* Avatar Picker Popup */}
                {showAvatarPicker && (
                    <div className="avatar-picker-overlay" onClick={() => setShowAvatarPicker(false)}>
                        <div className="avatar-picker" onClick={(e) => e.stopPropagation()}>
                            <div className="avatar-picker-title">选择头像</div>
                            <div className="avatar-picker-grid">
                                {[
                                    '/avatars/avatar_01.png', '/avatars/avatar_02.png', '/avatars/avatar_03.png', '/avatars/avatar_04.png',
                                    '/avatars/avatar_05.png', '/avatars/avatar_06.png', '/avatars/avatar_07.png', '/avatars/avatar_08.png',
                                    '/avatars/avatar_09.png', '/avatars/avatar_10.png', '/avatars/avatar_11.png', '/avatars/avatar_12.png',
                                    '/avatars/face_1.png', '/avatars/face_2.png', '/avatars/face_3.png', '/avatars/gemini_sparkle.png',
                                ].map((src) => (
                                    <button
                                        key={src}
                                        className={`avatar-picker-item ${userAvatar === src ? 'active' : ''}`}
                                        onClick={() => {
                                            setUserAvatar(src);
                                            localStorage.setItem('aschenmo-user-avatar', src);
                                            setShowAvatarPicker(false);
                                        }}
                                    >
                                        <img src={src} alt="" />
                                    </button>
                                ))}
                            </div>
                            <button
                                className="avatar-picker-upload"
                                onClick={() => avatarFileRef.current?.click()}
                            >
                                <i className="bi bi-upload" /> 上传自定义头像
                            </button>
                        </div>
                    </div>
                )}

                {/* Message List */}
                <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-8 space-y-8 scroll-smooth">
                    {!activeSessionId || sessionMessages.length === 0 ? (
                        /* Welcome Screen */
                        <div className="h-full flex flex-col items-center justify-center text-center max-w-2xl mx-auto space-y-6">
                            <div className="w-20 h-20 rounded-3xl flex items-center justify-center shadow-2xl"
                                style={{ background: 'rgba(59,73,146,0.1)', border: '1px solid rgba(59,73,146,0.2)' }}>
                                <i className="bi bi-stars text-4xl" style={{ color: 'var(--primary-500)' }}></i>
                            </div>
                            <div>
                                <h3 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>为您突破学术边际</h3>
                                <p className="text-sm mt-3 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                                    基于深度检索增强（RAG）与多模态感知，为您提供精准、权威的学术思考支持。
                                </p>
                            </div>
                            <div className="grid grid-cols-2 gap-4 w-full pt-4">
                                {[
                                    { icon: 'bi-lightning-charge', color: '#f59e0b', title: '科学趋势', desc: '室温超导研究方向分析...', prompt: '请分析未来5年室温超导领域的研究方向' },
                                    { icon: 'bi-code-square', color: 'var(--primary-500)', title: '架构代码', desc: 'Transformer PyTorch 实现...', prompt: '帮我写一个基于 PyTorch 的 Transformer 编码器层' },
                                ].map((q, i) => (
                                    <button key={i} onClick={() => { setInputText(q.prompt); }}
                                        className="p-4 rounded-2xl glass-panel text-left transition-all group cursor-pointer">
                                        <i className={`bi ${q.icon} block mb-2`} style={{ color: q.color }}></i>
                                        <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{q.title}</div>
                                        <div className="text-[11px] mt-1" style={{ color: 'var(--text-tertiary)' }}>{q.desc}</div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        /* Messages */
                        <div className="max-w-5xl mx-auto w-full space-y-8">
                            <AnimatePresence initial={false}>
                                {sessionMessages.map((msg) => {
                                    const aiLabel = msg.role === 'assistant'
                                        ? (msg.modelUsed || selectedProvider?.name || 'AI 助手')
                                        : null;
                                    return (
                                        <motion.div
                                            key={msg.id}
                                            initial={{ opacity: 0, y: 20 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ duration: 0.4, ease: [0.23, 1, 0.32, 1] }}
                                            className="w-full"
                                        >
                                            <div className={`msg-row ${msg.role === 'user' ? 'msg-user' : 'msg-assistant'}`}>
                                                {/* Header: Avatar + Label */}
                                                <div className="msg-header">
                                                    <div
                                                        className={`avatar-ring ${msg.role === 'user' ? 'avatar-ring-user' : 'avatar-ring-ai'}`}
                                                        onClick={() => msg.role === 'user' && setShowAvatarPicker(!showAvatarPicker)}
                                                        title={msg.role === 'user' ? '点击更换头像' : undefined}
                                                    >
                                                        <div className="avatar-inner">
                                                            {msg.role === 'user' && !userAvatar.startsWith('bi-') ? (
                                                                <img src={userAvatar} alt="avatar" />
                                                            ) : (
                                                                <i className={`bi ${msg.role === 'user' ? (userAvatar.startsWith('bi-') ? userAvatar : 'bi-person') : 'bi-stars'} text-sm`} />
                                                            )}
                                                        </div>
                                                    </div>
                                                    {msg.role === 'user' ? (
                                                        <span
                                                            className="msg-role-label msg-role-editable"
                                                            onClick={() => {
                                                                const newName = prompt('修改显示名称：', userDisplayName);
                                                                if (newName && newName.trim()) {
                                                                    setUserDisplayName(newName.trim());
                                                                    localStorage.setItem('aschenmo-user-display-name', newName.trim());
                                                                }
                                                            }}
                                                            title="点击修改名称"
                                                        >
                                                            {userDisplayName} <i className="bi bi-pencil-fill" style={{ fontSize: '0.55rem', opacity: 0.4 }} />
                                                        </span>
                                                    ) : (
                                                        <span className="msg-role-label">{aiLabel}</span>
                                                    )}
                                                </div>
                                                {/* Content */}
                                                <div className={`msg-content-body ${msg.role === 'assistant' ? 'glass-panel premium-glow p-4 rounded-2xl' : ''}`}>
                                                    <MarkdownRenderer content={msg.content} />
                                                </div>
                                            </div>
                                            {/* Action bar for assistant messages */}
                                            {msg.role === 'assistant' && (
                                                <MessageActions content={msg.content} sessionMessages={sessionMessages} msg={msg} setInputText={setInputText} addNotification={addNotification} />
                                            )}
                                        </motion.div>
                                    );
                                })}

                                {/* Streaming content */}
                                {isStreaming && (
                                    <motion.div
                                        key="streaming"
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="w-full"
                                    >
                                        <div className="msg-row msg-assistant">
                                            <div className="msg-header">
                                                <div className="avatar-ring avatar-ring-ai avatar-ring-active">
                                                    <div className="avatar-inner">
                                                        <i className="bi bi-stars text-sm" />
                                                    </div>
                                                </div>
                                                <span className="msg-role-label">{selectedProvider?.name || 'AI 助手'} · {selectedModels.find(m => m.id === selectedModelId)?.name || ''}</span>
                                            </div>
                                            <div className="msg-content-body">
                                                {streamingContent ? (
                                                    <>
                                                        <MarkdownRenderer content={streamingContent} />
                                                        <span className="inline-block w-2 h-4 ml-1 animate-pulse" style={{ background: 'var(--primary-500)' }} />
                                                    </>
                                                ) : (
                                                    <div className="flex items-center gap-2" style={{ color: 'var(--text-tertiary)' }}>
                                                        <i className="bi bi-three-dots animate-pulse" />
                                                        <span className="text-sm">正在思考...</span>
                                                    </div>
                                                )}
                                            </div>
                                            {/* Stop button */}
                                            <div className="mt-2 flex justify-center">
                                                <button
                                                    onClick={handleStopStreaming}
                                                    className="px-4 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer"
                                                    style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.2)' }}
                                                >
                                                    <i className="bi bi-stop-fill" /> 停止生成
                                                </button>
                                            </div>
                                        </div>
                                    </motion.div>
                                )}

                                {/* Web Search Results */}
                                {searchResults.length > 0 && (
                                    <motion.div
                                        key="search-results"
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        className="max-w-5xl mx-auto space-y-3 overflow-hidden"
                                    >
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                                <i className="bi bi-globe2" style={{ color: '#06b6d4' }} />
                                                联网搜索结果 ({searchResults.length} 条)
                                            </h3>
                                            <button onClick={clearSearchResults}
                                                className="text-[11px] px-2 py-1 rounded-lg transition-all"
                                                style={{ background: 'rgba(100,116,139,0.1)', color: 'var(--text-secondary)' }}>
                                                <i className="bi bi-x-lg" /> 清除
                                            </button>
                                        </div>
                                        <div className="space-y-2">
                                            {searchResults.map((result, idx) => (
                                                <SearchResultCard
                                                    key={idx}
                                                    result={result}
                                                    index={idx + 1}
                                                    onCite={() => {
                                                        addNotification({ type: 'success', title: '已添加引用', message: result.title });
                                                    }}
                                                />
                                            ))}
                                        </div>
                                    </motion.div>
                                )}

                                {/* Academic Papers */}
                                {academicPapers.length > 0 && (
                                    <motion.div
                                        key="academic-papers"
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        className="max-w-5xl mx-auto space-y-3 overflow-hidden"
                                    >
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                                <i className="bi bi-book" style={{ color: '#8b5cf6' }} />
                                                学术检索结果 ({academicPapers.length} 篇)
                                            </h3>
                                            <button onClick={clearSearchResults}
                                                className="text-[11px] px-2 py-1 rounded-lg transition-all"
                                                style={{ background: 'rgba(100,116,139,0.1)', color: 'var(--text-secondary)' }}>
                                                <i className="bi bi-x-lg" /> 清除
                                            </button>
                                        </div>
                                        <div className="space-y-2">
                                            {academicPapers.map((paper, idx) => (
                                                <AcademicPaperCard
                                                    key={paper.id || idx}
                                                    paper={paper}
                                                    onDownload={() => {
                                                        if (paper.pdfUrl) {
                                                            window.open(paper.pdfUrl, '_blank');
                                                            addNotification({ type: 'success', title: '正在下载', message: paper.title });
                                                        }
                                                    }}
                                                    onCite={(format) => {
                                                        addNotification({ type: 'success', title: `已复制 ${format.toUpperCase()} 引用`, message: paper.title });
                                                        // TODO: Generate citation in specified format
                                                    }}
                                                />
                                            ))}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    )}
                </div>

                {/* Attachment Chips — Grok-style doc icons */}
                {attachments.length > 0 && (
                    <div className="px-6 pt-2 flex flex-wrap gap-2">
                        {attachments.map((att) => {
                            const isParsing = att.status === 'parsing';
                            const isFailed = att.status === 'failed';
                            return (
                                <span key={att.id} className="chat-att-chip" style={{
                                    border: isParsing ? '1.5px solid rgba(59,130,246,0.4)' : isFailed ? '1.5px solid rgba(239,68,68,0.4)' : '1.5px solid rgba(16,185,129,0.5)',
                                    background: isParsing ? 'rgba(59,130,246,0.06)' : isFailed ? 'rgba(239,68,68,0.06)' : 'rgba(16,185,129,0.06)',
                                }}>
                                    {/* Icon area */}
                                    <span className="chat-att-icon" style={{
                                        color: isParsing ? '#3b82f6' : isFailed ? '#ef4444' : '#10b981',
                                    }}>
                                        {isParsing ? (
                                            <svg className="chat-att-spinner" width="16" height="16" viewBox="0 0 16 16">
                                                <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="28" strokeDashoffset="8" strokeLinecap="round" />
                                            </svg>
                                        ) : isFailed ? (
                                            <i className="bi bi-x-lg" style={{ fontSize: 11 }} />
                                        ) : att.type === 'image' ? (
                                            <i className="bi bi-image" style={{ fontSize: 13 }} />
                                        ) : (
                                            <i className="bi bi-file-earmark-check" style={{ fontSize: 13 }} />
                                        )}
                                    </span>
                                    {/* Filename */}
                                    <span className="chat-att-name">{att.name}</span>
                                    {/* Delete button */}
                                    <button onClick={() => removeAttachment(att.id)}
                                        className="chat-att-delete"
                                        title="移除">
                                        <i className="bi bi-x" />
                                    </button>
                                </span>
                            );
                        })}
                    </div>
                )}

                {/* Web Search Indicator */}
                {searchingWeb && (
                    <div className="px-6 pt-2 flex items-center gap-2 text-[11px] font-medium" style={{ color: '#06b6d4' }}>
                        <i className="bi bi-globe2 bi-spin" /> 正在联网搜索...
                    </div>
                )}

                {/* Academic Search Indicator */}
                {searchingAcademic && (
                    <div className="px-6 pt-2 flex items-center gap-2 text-[11px] font-medium" style={{ color: '#8b5cf6' }}>
                        <i className="bi bi-book bi-spin" /> 正在学术检索...
                    </div>
                )}

                {/* Auto Agent Indicator */}
                {searchingAuto && (
                    <div className="px-6 pt-2 flex items-center gap-2 text-[11px] font-medium" style={{ color: '#f59e0b' }}>
                        <i className="bi bi-lightning-charge bi-spin" /> 正在智能分析意图...
                    </div>
                )}

                {/* Input Zone */}
                <div className="p-6" style={{ borderTop: '1px solid var(--glass-border)' }}>
                    <div className="max-w-4xl mx-auto relative">
                        <div className="glass-panel p-2 rounded-2xl transition-all shadow-2xl">
                            <textarea ref={inputRef} rows={1} value={inputText}
                                onChange={(e) => setInputText(e.target.value)}
                                onKeyDown={handleKeyDown}
                                className="w-full bg-transparent p-4 text-sm resize-none min-h-[60px] max-h-[400px] focus:outline-none"
                                style={{ color: 'var(--text-primary)' }}
                                placeholder="输入您的问题，Shift+Enter 换行..." />

                            <div className="chat-toolbar">
                                <div className="chat-toolbar-left">
                                    <button onClick={handleNewSession}
                                        className="chat-toolbar-btn" title="新话题">
                                        <i className="bi bi-chat-square-dots" />
                                        <span>新话题</span>
                                    </button>
                                    <button onClick={handlePickFiles}
                                        className="chat-toolbar-btn" title="上传文档">
                                        <i className="bi bi-paperclip" />
                                        <span>上传文档</span>
                                    </button>
                                    <button onClick={handlePickImages}
                                        className="chat-toolbar-btn" title="上传图片">
                                        <i className="bi bi-image" />
                                        <span>上传图片</span>
                                    </button>
                                    <button onClick={toggleWebSearch}
                                        className={`chat-toolbar-btn ${webSearchEnabled ? 'active' : ''}`}
                                        style={webSearchEnabled ? { color: '#06b6d4' } : {}}
                                        title="联网检索">
                                        <i className="bi bi-globe2" />
                                        <span>联网检索</span>
                                    </button>
                                    <button onClick={toggleAcademicSearch}
                                        className={`chat-toolbar-btn ${academicSearchEnabled ? 'active' : ''}`}
                                        style={academicSearchEnabled ? { color: '#8b5cf6' } : {}}
                                        title="学术检索">
                                        <i className="bi bi-book" />
                                        <span>学术检索</span>
                                    </button>
                                    <button onClick={toggleDeepThinking}
                                        className={`chat-toolbar-btn ${deepThinkingEnabled ? 'active' : ''}`}
                                        style={deepThinkingEnabled ? { color: '#f59e0b' } : {}}
                                        title="深度思考">
                                        <i className="bi bi-lightbulb" />
                                        <span>深度思考</span>
                                    </button>
                                    <div ref={knowledgePickerRef} style={{ position: 'relative' }}>
                                        <button
                                            onClick={() => {
                                                setShowKnowledgeBasePicker((v) => !v);
                                                setShowMcpPicker(false);
                                            }}
                                            className={`chat-toolbar-btn ${selectedKnowledgeBaseIds.length > 0 ? 'active' : ''}`}
                                            title="知识库"
                                            style={selectedKnowledgeBaseIds.length > 0 ? { color: '#10b981' } : {}}
                                        >
                                            <i className="bi bi-database" />
                                            <span>知识库{selectedKnowledgeBaseIds.length > 0 ? ` (${selectedKnowledgeBaseIds.length})` : ''}</span>
                                        </button>
                                        {showKnowledgeBasePicker && (
                                            <div
                                                className="glass-panel"
                                                style={{
                                                    position: 'absolute',
                                                    left: 0,
                                                    bottom: 'calc(100% + 8px)',
                                                    width: 340,
                                                    maxHeight: 320,
                                                    overflow: 'auto',
                                                    zIndex: 50,
                                                    padding: 10,
                                                }}
                                            >
                                                <div className="flex items-center justify-between mb-2">
                                                    <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                                                        选择知识库文档
                                                    </div>
                                                    <button
                                                        className="text-[11px]"
                                                        style={{ color: 'var(--text-tertiary)' }}
                                                        onClick={async () => { await loadKnowledgeBases(); }}
                                                    >
                                                        刷新
                                                    </button>
                                                </div>
                                                <div className="space-y-1">
                                                    {knowledgeBases.length === 0 && (
                                                        <div className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                                                            暂无知识库文档，请先上传文件。
                                                        </div>
                                                    )}
                                                    {knowledgeBases.map((doc) => {
                                                        const checked = selectedKnowledgeBaseIds.includes(doc.id);
                                                        return (
                                                            <label
                                                                key={doc.id}
                                                                className="flex items-start gap-2 p-2 rounded-lg cursor-pointer"
                                                                style={{ background: checked ? 'rgba(16,185,129,0.12)' : 'transparent' }}
                                                            >
                                                                <input
                                                                    type="checkbox"
                                                                    checked={checked}
                                                                    onChange={() => toggleKnowledgeBaseSelection(doc.id)}
                                                                    style={{ marginTop: 2 }}
                                                                />
                                                                <span className="min-w-0">
                                                                    <div className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                                                        {doc.title}
                                                                    </div>
                                                                    <div className="text-[10px]" style={{ color: 'var(--text-tertiary)' }}>
                                                                        {doc.file_type.toUpperCase()} · {doc.embedding_status === 'done' ? '已解析' : doc.embedding_status === 'failed' ? '流程失败' : '待解析'}
                                                                    </div>
                                                                </span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                                {selectedKnowledgeBaseIds.length > 0 && (
                                                    <div className="mt-2 flex justify-end">
                                                        <button
                                                            className="text-[11px]"
                                                            style={{ color: '#ef4444' }}
                                                            onClick={() => clearKnowledgeBaseSelection()}
                                                        >
                                                            清空选择
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <div ref={mcpPickerRef} style={{ position: 'relative' }}>
                                        <button
                                            onClick={() => {
                                                setShowMcpPicker((v) => !v);
                                                setShowKnowledgeBasePicker(false);
                                            }}
                                            className={`chat-toolbar-btn ${selectedMcpServerIds.length > 0 ? 'active' : ''}`}
                                            style={selectedMcpServerIds.length > 0 ? { color: '#06b6d4' } : {}}
                                            title="MCP 服务器"
                                        >
                                            <i className="bi bi-server" />
                                            <span>MCP{selectedMcpServerIds.length > 0 ? ` (${selectedMcpServerIds.length})` : ''}</span>
                                        </button>
                                        {showMcpPicker && (
                                            <div
                                                className="glass-panel"
                                                style={{
                                                    position: 'absolute',
                                                    left: 0,
                                                    bottom: 'calc(100% + 8px)',
                                                    width: 340,
                                                    maxHeight: 320,
                                                    overflow: 'auto',
                                                    zIndex: 50,
                                                    padding: 10,
                                                }}
                                            >
                                                <div className="text-xs font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
                                                    选择 MCP 工具服务器
                                                </div>
                                                {enabledMcpServers.length === 0 ? (
                                                    <div className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                                                        暂无可用 MCP 服务器，请前往设置页启用。
                                                    </div>
                                                ) : (
                                                    <div className="space-y-1">
                                                        {enabledMcpServers.map((server) => {
                                                            const checked = selectedMcpServerIds.includes(server.id);
                                                            return (
                                                                <label
                                                                    key={server.id}
                                                                    className="flex items-start gap-2 p-2 rounded-lg cursor-pointer"
                                                                    style={{ background: checked ? 'rgba(6,182,212,0.12)' : 'transparent' }}
                                                                >
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={checked}
                                                                        onChange={() => toggleMcpServerSelection(server.id)}
                                                                        style={{ marginTop: 2 }}
                                                                    />
                                                                    <span className="min-w-0">
                                                                        <div className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                                                            {server.name}
                                                                        </div>
                                                                        <div className="text-[10px] truncate" style={{ color: 'var(--text-tertiary)' }}>
                                                                            {server.url || '未配置 URL'} · {server.type.toUpperCase()}
                                                                        </div>
                                                                    </span>
                                                                </label>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className="chat-toolbar-right">
                                    <button onClick={handleInputTranslate}
                                        disabled={!inputText.trim() || inputTranslating}
                                        className={`chat-toolbar-btn chat-toolbar-translate ${inputTranslating ? 'translating' : ''}`}
                                        title="翻译输入内容">
                                        {inputTranslating
                                            ? <i className="bi bi-arrow-repeat chat-toolbar-spin" />
                                            : <i className="bi bi-translate" />
                                        }
                                        <span>翻译</span>
                                    </button>
                                    <button onClick={handleSend}
                                        disabled={(!inputText.trim() && attachments.length === 0) || isStreaming || attachments.some(a => a.status === 'parsing')}
                                        className="chat-toolbar-send"
                                        title={attachments.some(a => a.status === 'parsing') ? '等待文档解析完成...' : '发送'}>
                                        <i className="bi bi-arrow-up-short" />
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div className="mt-3 text-center">
                            <p className="text-[10px] uppercase tracking-widest font-bold" style={{ color: 'var(--text-tertiary)' }}>
                                Research AI Node Enabled
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

/** Message action bar with copy feedback + inline auto-translation */
function MessageActions({ content, sessionMessages, msg, setInputText, addNotification }: {
    content: string;
    sessionMessages: { role: string; content: string; createdAt: string }[];
    msg: { createdAt: string };
    setInputText: (s: string) => void;
    addNotification: (n: { type: 'error' | 'warning' | 'info' | 'success'; title: string; message: string }) => void;
}) {
    const [copied, setCopied] = useState(false);
    const [translating, setTranslating] = useState(false);
    const [translated, setTranslated] = useState('');
    const [showTranslation, setShowTranslation] = useState(false);
    const [savingToKb, setSavingToKb] = useState(false);
    const { providers } = useSettingsStore();

    const handleCopy = useCallback(async () => {
        await navigator.clipboard.writeText(content);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    }, [content]);

    const handleTranslate = useCallback(async () => {
        if (translating) return;
        // If already translated, just toggle visibility
        if (translated) {
            setShowTranslation(!showTranslation);
            return;
        }

        const targetLang = isChinese(content) ? '英文 (English)' : '简体中文';
        const prompt = `Translate the following text into ${targetLang}. Return ONLY the direct translation, without any conversational filler, explanations, or enclosing markdown blocks. Strictly preserve all original formatting, headers, lists, code blocks, and emojis.\n\nText to translate:\n\n${content}`;

        // Find the active provider
        const activeProvider = providers.find(p => p.enabled && p.apiKey);
        if (!activeProvider) {
            addNotification({ type: 'error', title: '翻译失败', message: '未配置可用的 AI 服务商' });
            return;
        }

        const model = activeProvider.models.find(m => m.enabled !== false && (m.type === 'chat' || m.type === 'code'))?.id
            || activeProvider.models[0]?.id;
        if (!model) {
            addNotification({ type: 'error', title: '翻译失败', message: '未找到可用模型' });
            return;
        }

        setTranslating(true);
        setShowTranslation(true);
        setTranslated('');

        try {
            const baseUrl = (activeProvider.baseUrl || '').replace(/\/+$/, '');
            const res = await fetch(`${baseUrl}/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${activeProvider.apiKey}`,
                },
                body: JSON.stringify({
                    model,
                    messages: [{ role: 'user', content: prompt }],
                    stream: true,
                }),
            });

            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }

            const reader = res.body?.getReader();
            const decoder = new TextDecoder();
            let result = '';

            if (reader) {
                let buffer = '';
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';
                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed) continue;

                        if (trimmed.startsWith('data: ')) {
                            const data = trimmed.slice(6).trim();
                            if (data === '[DONE]') continue;
                            try {
                                const parsed = JSON.parse(data);
                                const delta = parsed.choices?.[0]?.delta?.content || '';
                                result += delta;
                                setTranslated(result);
                            } catch { /* skip */ }
                        } else if (trimmed.startsWith('{')) {
                            try {
                                const parsed = JSON.parse(trimmed);
                                const delta = parsed.choices?.[0]?.delta?.content || '';
                                result += delta;
                                setTranslated(result);
                            } catch { /* skip */ }
                        }
                    }
                }
            }

            if (!result) {
                // Fallback: try non-streaming
                const res2 = await fetch(`${baseUrl}/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${activeProvider.apiKey}`,
                    },
                    body: JSON.stringify({
                        model,
                        messages: [{ role: 'user', content: prompt }],
                        stream: false,
                    }),
                });
                const json = await res2.json();
                result = json.choices?.[0]?.message?.content || '翻译失败';
                setTranslated(result);
            }
        } catch (err) {
            setTranslated('');
            setShowTranslation(false);
            addNotification({ type: 'error', title: '翻译失败', message: String(err) });
        } finally {
            setTranslating(false);
        }
    }, [content, translated, showTranslation, translating, providers, addNotification]);

    const handleSaveToKb = useCallback(async () => {
        if (savingToKb) return;
        setSavingToKb(true);
        try {
            const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const fileName = `Chat_Summary_${dateStr}.md`;
            const base64Content = btoa(unescape(encodeURIComponent(content)));

            await tauriClient.kb.ingestFile(
                fileName,
                'md',
                content.length,
                base64Content
            );

            addNotification({
                type: 'success',
                title: '已保存至知识库',
                message: `文档 "${fileName}" 已成功入库并开始解析`
            });
        } catch (err) {
            console.error('Save to KB error:', err);
            addNotification({
                type: 'error',
                title: '保存失败',
                message: String(err)
            });
        } finally {
            setSavingToKb(false);
        }
    }, [content, savingToKb, addNotification]);

    return (
        <>
            <div className="msg-actions">
                <button onClick={handleCopy} title="复制全部" className={copied ? 'msg-action-copied' : ''}>
                    <i className={`bi ${copied ? 'bi-check-lg' : 'bi-clipboard'}`} />
                    {copied ? '已复制' : '复制'}
                </button>
                <button
                    onClick={() => {
                        const lastUserMsg = [...sessionMessages].reverse().find(m => m.role === 'user' && m.createdAt < msg.createdAt);
                        if (lastUserMsg) setInputText(lastUserMsg.content);
                    }}
                    title="重新生成"
                >
                    <i className="bi bi-arrow-clockwise" /> 重新生成
                </button>
                <button
                    onClick={handleTranslate}
                    title={translated ? '显示/隐藏翻译' : '自动翻译'}
                    className={translating ? 'msg-action-translating' : showTranslation ? 'msg-action-copied' : ''}
                >
                    <i className={`bi ${translating ? 'bi-hourglass-split' : 'bi-translate'}`} />
                    {translating ? '翻译中...' : translated ? (showTranslation ? '隐藏翻译' : '显示翻译') : '翻译'}
                </button>
                <button
                    onClick={handleSaveToKb}
                    disabled={savingToKb}
                    title="保存到知识库"
                    className={savingToKb ? 'msg-action-translating' : ''}
                >
                    <i className={`bi ${savingToKb ? 'bi-hourglass-split' : 'bi-database-add'}`} />
                    {savingToKb ? '保存中...' : '保存到 KB'}
                </button>
                <button
                    onClick={() => { addNotification({ type: 'success', title: '已保存', message: '回复内容已复制到剪贴板' }); navigator.clipboard.writeText(content); }}
                    title="保存到笔记"
                >
                    <i className="bi bi-journal-bookmark" /> 保存
                </button>
            </div>
            {/* Inline translation result — Rich Panel */}
            {showTranslation && (translated || translating) && (() => {
                const fromCn = isChinese(content);
                const srcLang = fromCn ? '中文' : 'English';
                const dstLang = fromCn ? 'English' : '中文';
                return (
                    <div className="trans-panel">
                        {/* Header */}
                        <div className="trans-panel-header">
                            <div className="trans-lang-badges">
                                <span className="trans-lang-badge trans-lang-src">{srcLang}</span>
                                <i className="bi bi-arrow-right" />
                                <span className="trans-lang-badge trans-lang-dst">{dstLang}</span>
                            </div>
                            <div className="trans-panel-actions">
                                {translated && (
                                    <TransCopyBtn text={translated} addNotification={addNotification} />
                                )}
                                <button
                                    className="trans-btn"
                                    onClick={() => { setTranslated(''); handleTranslate(); }}
                                    title="重新翻译"
                                    disabled={translating}
                                >
                                    <i className={`bi bi-arrow-clockwise ${translating ? 'animate-spin' : ''}`} />
                                </button>
                                <button className="trans-btn" onClick={() => setShowTranslation(false)} title="关闭">
                                    <i className="bi bi-x-lg" />
                                </button>
                            </div>
                        </div>

                        {/* Original text preview */}
                        <details className="trans-original">
                            <summary>
                                <i className="bi bi-file-text" /> 原文预览
                            </summary>
                            <div className="trans-original-text">
                                {content.length > 300 ? content.slice(0, 300) + '...' : content}
                            </div>
                        </details>

                        {/* Divider */}
                        <div className="trans-divider" />

                        {/* Translated content */}
                        <div className="trans-result">
                            {translating && !translated && (
                                <div className="trans-loading">
                                    <span className="trans-dot" /><span className="trans-dot" /><span className="trans-dot" />
                                    <span>AI 翻译中</span>
                                </div>
                            )}
                            {translated && (
                                <MarkdownRenderer content={translated} />
                            )}
                        </div>
                    </div>
                );
            })()}
        </>
    );
}

/** Small copy-with-feedback button used inside translation panel */
function TransCopyBtn({ text, addNotification }: {
    text: string;
    addNotification: (n: { type: 'error' | 'warning' | 'info' | 'success'; title: string; message: string }) => void;
}) {
    const [ok, setOk] = useState(false);
    return (
        <button
            className={`trans-btn ${ok ? 'trans-btn-ok' : ''}`}
            onClick={() => {
                navigator.clipboard.writeText(text);
                setOk(true);
                addNotification({ type: 'success', title: '已复制', message: '翻译内容已复制到剪贴板' });
                setTimeout(() => setOk(false), 2000);
            }}
            title="复制翻译"
        >
            <i className={`bi ${ok ? 'bi-check-lg' : 'bi-clipboard'}`} />
        </button>
    );
}
