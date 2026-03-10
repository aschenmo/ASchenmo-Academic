/**
 * useSettingsStore — Settings state management.
 * Cherry-Studio-inspired architecture: providers with models, search engines, doc services.
 * Persists to Rust/SQLite via Tauri IPC + localStorage fallback.
 */
import { create } from 'zustand';

export interface ModelInfo {
    id: string;
    name: string;
    group?: string;
    type: 'chat' | 'embedding' | 'image' | 'vision' | 'ocr' | 'code';
    free?: boolean;
    enabled?: boolean; // default true
}

export interface Provider {
    id: string;
    name: string;
    icon?: string;       // Bootstrap icon class or emoji
    color?: string;      // brand color hex
    apiKey: string;
    baseUrl: string;
    models: ModelInfo[];
    enabled: boolean;
    apiKeyLink?: string; // link to get API key
    urlHint?: string;    // recommended URL format hint
}

export interface McpServer {
    id: string;
    name: string;
    url: string;
    type: 'sse' | 'stdio';
    enabled: boolean;
}

export interface SearchEngine {
    id: string;
    name: string;
    icon?: string;
    color?: string;
    apiKey: string;
    baseUrl: string;
    enabled: boolean;
    isDefault: boolean;
    type: 'api' | 'local';
}

export interface AcademicEngine {
    id: string;
    name: string;
    icon?: string;
    color?: string;
    apiKey: string;
    baseUrl: string;
    enabled: boolean;
    requiresKey: boolean;
    description?: string;
    apiKeyLink?: string;
}

export interface DocService {
    id: string;
    name: string;
    type: 'ocr' | 'pdf';
    icon?: string;
    apiKey: string;
    baseUrl: string;
    enabled: boolean;
    isDefault: boolean;
}

export interface DefaultModels {
    chat: string;
    search: string;
    translate: string;
    embedding: string;
    image: string;
    ocr: string;
    pdf: string;
}

interface SettingsState {
    activeTab: string;
    setActiveTab: (tab: string) => void;

    // Providers
    providers: Provider[];
    addProvider: (p: Provider) => void;
    updateProvider: (id: string, data: Partial<Provider>) => void;
    removeProvider: (id: string) => void;
    toggleProviderEnabled: (id: string) => void;

    // Models within provider
    addModel: (providerId: string, model: ModelInfo) => void;
    removeModel: (providerId: string, modelId: string) => void;
    toggleModelEnabled: (providerId: string, modelId: string) => void;
    updateModel: (providerId: string, modelId: string, data: Partial<ModelInfo>) => void;

    // Default models
    defaultModels: DefaultModels;
    setDefaultModel: (key: keyof DefaultModels, value: string) => void;

    // Generation params
    temperature: number;
    setTemperature: (v: number) => void;
    maxTokens: number;
    setMaxTokens: (v: number) => void;
    contextWindow: string;
    setContextWindow: (v: string) => void;

    // MCP
    mcpServers: McpServer[];
    addMcpServer: (s: McpServer) => void;
    removeMcpServer: (id: string) => void;

    // Search
    searchEngines: SearchEngine[];
    addSearchEngine: (e: SearchEngine) => void;
    updateSearchEngine: (id: string, data: Partial<SearchEngine>) => void;
    removeSearchEngine: (id: string) => void;
    searchResultCount: number;
    setSearchResultCount: (v: number) => void;
    searchBlacklist: string;
    setSearchBlacklist: (v: string) => void;

    // Academic Search (new)
    academicEngines: AcademicEngine[];
    addAcademicEngine: (e: AcademicEngine) => void;
    updateAcademicEngine: (id: string, data: Partial<AcademicEngine>) => void;
    removeAcademicEngine: (id: string) => void;
    toggleAcademicEngineEnabled: (id: string) => void;
    academicResultCount: number;
    setAcademicResultCount: (v: number) => void;
    oaPreferred: boolean;
    setOaPreferred: (v: boolean) => void;
    citationFormat: 'bibtex' | 'apa' | 'mla' | 'gb7714';
    setCitationFormat: (v: 'bibtex' | 'apa' | 'mla' | 'gb7714') => void;

    // Doc services
    docServices: DocService[];
    addDocService: (s: DocService) => void;
    removeDocService: (id: string) => void;

    // Institutional Configs (new)
    institutionConfigs: InstitutionConfig[];
    addInstitutionConfig: (c: InstitutionConfig) => void;
    removeInstitutionConfig: (id: string) => void;

    // Persistence
    saveAll: () => void;
    loadAll: () => void;

    // Doc services update
    updateDocService: (id: string, data: Partial<DocService>) => void;
}

import { type InstitutionConfig } from '../types/institution';

// ═══════════════════════════════════════════════════════
// Preconfigured Providers (from user's key file)
// ═══════════════════════════════════════════════════════

const defaultProviders: Provider[] = [
    {
        id: 'modelscope',
        name: '魔搭社区',
        icon: '🪐',
        color: '#6366f1',
        apiKey: 'ms-bae2f623-42e0-49e7-ab2f-be64ec0fbe72',
        baseUrl: 'https://api-inference.modelscope.cn/v1',
        apiKeyLink: 'https://modelscope.cn/my/myaccesstoken',
        urlHint: 'https://api-inference.modelscope.cn/v1',
        models: [
            { id: 'deepseek-ai/DeepSeek-V3.2', name: 'DeepSeek-V3.2', group: '文本', type: 'chat' },
            { id: 'ZhipuAI/GLM-4.7', name: 'GLM-4.7', group: '文本', type: 'chat' },
            { id: 'Qwen/Qwen3-235B-A22B-Instruct-2507', name: 'Qwen3-235B', group: '文本', type: 'chat' },
            { id: 'XiaomiMiMo/MiMo-V2-Flash', name: 'MiMo-V2-Flash', group: '文本', type: 'chat' },
            { id: 'Tongyi-MAI/Z-Image-Turbo', name: 'Z-Image-Turbo', group: '生图', type: 'image' },
        ],
        enabled: true,
    },
    {
        id: 'siliconflow',
        name: '硅基流动',
        icon: '⚡',
        color: '#06b6d4',
        apiKey: '',
        baseUrl: 'https://api.siliconflow.cn/v1',
        apiKeyLink: 'https://cloud.siliconflow.cn/account/ak',
        urlHint: 'https://api.siliconflow.cn/v1',
        models: [
            { id: 'deepseek-ai/DeepSeek-V3.2', name: 'DeepSeek-V3.2', group: '便宜', type: 'chat' },
            { id: 'Qwen/Qwen3-8B', name: 'Qwen3-8B', group: '免费', type: 'chat', free: true },
            { id: 'deepseek-ai/DeepSeek-R1-0528-Qwen3-8B', name: 'DeepSeek-R1-Qwen3-8B', group: '免费', type: 'chat', free: true },
            { id: 'deepseek-ai/DeepSeek-OCR', name: 'DeepSeek-OCR', group: '免费', type: 'ocr', free: true },
            { id: 'THUDM/GLM-4.1V-9B-Thinking', name: 'GLM-4.1V-9B-Thinking', group: '免费', type: 'vision', free: true },
            { id: 'Qwen/Qwen3-Embedding-4B', name: 'Qwen3-Embedding-4B', group: '向量', type: 'embedding' },
            { id: 'BAAI/bge-m3', name: 'BGE-M3', group: '向量', type: 'embedding' },
            { id: 'Kwai-Kolors/Kolors', name: 'Kolors', group: '免费', type: 'image', free: true },
        ],
        enabled: false,
    },
    {
        id: 'nvidia',
        name: 'NVIDIA NIM',
        icon: '🟢',
        color: '#76b900',
        apiKey: '',
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        apiKeyLink: 'https://build.nvidia.com/explore/discover',
        urlHint: 'https://integrate.api.nvidia.com/v1',
        models: [
            { id: 'qwen/qwen3.5-397b-a17b', name: 'Qwen3.5-397B', group: 'Chat', type: 'chat' },
            { id: 'moonshotai/kimi-k2.5', name: 'Kimi-K2.5', group: 'Chat', type: 'chat' },
            { id: 'deepseek-ai/deepseek-r1', name: 'DeepSeek-R1', group: 'Chat', type: 'chat' },
            { id: 'deepseek-ai/deepseek-v3.2', name: 'DeepSeek-V3.2', group: 'Chat', type: 'chat' },
            { id: 'z-ai/glm5', name: 'GLM-5', group: 'Chat', type: 'chat' },
        ],
        enabled: false,
    },
    {
        id: 'huggingface',
        name: 'HuggingFace',
        icon: '🤗',
        color: '#ff9d00',
        apiKey: '',
        baseUrl: 'https://router.huggingface.co/v1',
        apiKeyLink: 'https://huggingface.co/settings/tokens',
        urlHint: 'https://router.huggingface.co/v1',
        models: [
            { id: 'deepseek-ai/deepseek-v3.2', name: 'DeepSeek-V3.2', group: 'Chat', type: 'chat' },
            { id: 'minimaxai/minimax-m2.1', name: 'MiniMax-M2.1', group: 'Chat', type: 'chat' },
        ],
        enabled: false,
    },
    {
        id: 'openrouter',
        name: 'OpenRouter',
        icon: '🌐',
        color: '#8b5cf6',
        apiKey: '',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKeyLink: 'https://openrouter.ai/keys',
        urlHint: 'https://openrouter.ai/api/v1',
        models: [
            { id: 'qwen/qwen3-next-80b-a3b-instruct:free', name: 'Qwen3-80B', group: '免费', type: 'chat', free: true },
            { id: 'moonshotai/kimi-k2:free', name: 'Kimi-K2', group: '免费', type: 'chat', free: true },
            { id: 'openai/gpt-oss-120b:free', name: 'GPT-OSS-120B', group: '免费', type: 'chat', free: true },
            { id: 'qwen/qwen3-coder:free', name: 'Qwen3-Coder', group: '免费', type: 'code', free: true },
            { id: 'z-ai/glm-4.5-air:free', name: 'GLM-4.5-Air', group: '免费', type: 'chat', free: true },
        ],
        enabled: false,
    },
    {
        id: 'zhipu',
        name: '智谱开放平台',
        icon: '🔮',
        color: '#3b82f6',
        apiKey: '',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        apiKeyLink: 'https://open.bigmodel.cn/usercenter/apikeys',
        urlHint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
        models: [
            { id: 'glm-4-flash', name: 'GLM-4-Flash', group: 'GLM-4', type: 'chat', free: true },
            { id: 'glm-5', name: 'GLM-5', group: 'GLM-5', type: 'chat' },
        ],
        enabled: false,
    },
    {
        id: 'groq',
        name: 'Groq',
        icon: '⚡',
        color: '#f97316',
        apiKey: '',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeyLink: 'https://console.groq.com/keys',
        urlHint: 'https://api.groq.com/openai/v1',
        models: [
            { id: 'llama-3.3-70b-versatile', name: 'Llama-3.3-70B', group: 'Llama', type: 'chat' },
            { id: 'mixtral-8x7b-32768', name: 'Mixtral-8x7B', group: 'Mixtral', type: 'chat' },
        ],
        enabled: false,
    },
    {
        id: 'alibaba',
        name: '阿里百炼',
        icon: '☁️',
        color: '#ff6a00',
        apiKey: '',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        apiKeyLink: 'https://bailian.console.aliyun.com/#/api-key',
        urlHint: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        models: [
            { id: 'qwen-max', name: 'Qwen-Max', group: 'Qwen', type: 'chat' },
            { id: 'qwen-turbo', name: 'Qwen-Turbo', group: 'Qwen', type: 'chat' },
        ],
        enabled: false,
    },
];

const defaultSearchEngines: SearchEngine[] = [
    { id: 'tavily', name: 'Tavily', icon: '🔍', color: '#7c3aed', apiKey: '', baseUrl: 'https://api.tavily.com', enabled: false, isDefault: false, type: 'api' },
    { id: 'brave', name: 'Brave Search', icon: '🦁', color: '#fb542b', apiKey: '', baseUrl: 'https://api.search.brave.com/res/v1/web/search', enabled: false, isDefault: false, type: 'api' },
    { id: 'perplexity', name: 'Perplexity', icon: '🔭', color: '#20b2aa', apiKey: '', baseUrl: 'https://api.perplexity.ai', enabled: false, isDefault: false, type: 'api' },
];

const defaultAcademicEngines: AcademicEngine[] = [
    {
        id: 'openalex',
        name: 'OpenAlex',
        icon: '🔬',
        color: '#3b82f6',
        apiKey: '',
        baseUrl: 'https://api.openalex.org',
        enabled: true,
        requiresKey: true,
        description: '开放学术图谱 - 474M+ 篇论文',
        apiKeyLink: 'https://openalex.org/settings/api',
    },
    {
        id: 'unpaywall',
        name: 'Unpaywall',
        icon: '🔓',
        color: '#10b981',
        apiKey: '',
        baseUrl: 'https://api.unpaywall.org/v2',
        enabled: true,
        requiresKey: false,
        description: 'OA 全文检索 - 需要 Email',
        apiKeyLink: 'https://unpaywall.org/products/api',
    },
    {
        id: 'pubmed',
        name: 'PubMed',
        icon: '🧬',
        color: '#dc2626',
        apiKey: '',
        baseUrl: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils',
        enabled: true,
        requiresKey: true,
        description: '生物医学文献数据库 - 36M+ 篇论文',
        apiKeyLink: 'https://www.ncbi.nlm.nih.gov/account/settings/',
    },
    {
        id: 'core',
        name: 'CORE',
        icon: '📦',
        color: '#f59e0b',
        apiKey: '',
        baseUrl: 'https://api.core.ac.uk/v3',
        enabled: false,
        requiresKey: true,
        description: '全球最大 OA 聚合库 - 32M+ 全文',
        apiKeyLink: 'https://core.ac.uk/api-keys/register',
    },
    {
        id: 'semantic_scholar',
        name: 'Semantic Scholar',
        icon: '🧠',
        color: '#6366f1',
        apiKey: '',
        baseUrl: 'https://api.semanticscholar.org/graph/v1',
        enabled: false,
        requiresKey: false,
        description: 'AI 驱动学术搜索 - 214M+ 篇论文',
        apiKeyLink: 'https://www.semanticscholar.org/product/api',
    },
];

const defaultDocServices: DocService[] = [
    { id: 'paddleocr', name: 'PaddleOCR', type: 'ocr', icon: '🅿️', apiKey: '', baseUrl: 'https://aistudio.baidu.com/serving/api/v1/ocr', enabled: true, isDefault: true },
    { id: 'mineru', name: 'MinerU', type: 'pdf', icon: '⛏️', apiKey: '', baseUrl: 'https://mineru.net', enabled: false, isDefault: false },
];

export const useSettingsStore = create<SettingsState>((set, get) => ({
    activeTab: 'model-services',
    setActiveTab: (tab) => set({ activeTab: tab }),

    providers: defaultProviders,
    addProvider: (p) => set((s) => ({ providers: [...s.providers, p] })),
    updateProvider: (id, data) =>
        set((s) => ({ providers: s.providers.map((p) => (p.id === id ? { ...p, ...data } : p)) })),
    removeProvider: (id) => set((s) => ({ providers: s.providers.filter((p) => p.id !== id) })),
    toggleProviderEnabled: (id: string) =>
        set((s) => ({ providers: s.providers.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p)) })),

    addModel: (providerId, model) =>
        set((s) => ({
            providers: s.providers.map((p) =>
                p.id === providerId ? { ...p, models: [...p.models, model] } : p
            ),
        })),
    removeModel: (providerId, modelId) =>
        set((s) => ({
            providers: s.providers.map((p) =>
                p.id === providerId ? { ...p, models: p.models.filter((m) => m.id !== modelId) } : p
            ),
        })),
    toggleModelEnabled: (providerId, modelId) =>
        set((s) => ({
            providers: s.providers.map((p) =>
                p.id === providerId
                    ? { ...p, models: p.models.map((m) => m.id === modelId ? { ...m, enabled: !(m.enabled ?? true) } : m) }
                    : p
            ),
        })),
    updateModel: (providerId, modelId, data) =>
        set((s) => ({
            providers: s.providers.map((p) =>
                p.id === providerId
                    ? { ...p, models: p.models.map((m) => m.id === modelId ? { ...m, ...data } : m) }
                    : p
            ),
        })),

    defaultModels: { chat: '', search: '', translate: '', embedding: '', image: '', ocr: '', pdf: '' },
    setDefaultModel: (key, value) =>
        set((s) => ({ defaultModels: { ...s.defaultModels, [key]: value } })),
    temperature: 0.7,
    setTemperature: (v) => set({ temperature: v }),
    maxTokens: 2048,
    setMaxTokens: (v) => set({ maxTokens: v }),
    contextWindow: '20',
    setContextWindow: (v) => set({ contextWindow: v }),

    mcpServers: [],
    addMcpServer: (s) => set((st) => ({ mcpServers: [...st.mcpServers, s] })),
    removeMcpServer: (id) => set((s) => ({ mcpServers: s.mcpServers.filter((m) => m.id !== id) })),

    searchEngines: defaultSearchEngines,
    addSearchEngine: (e) => set((s) => ({ searchEngines: [...s.searchEngines, e] })),
    updateSearchEngine: (id, data) =>
        set((s) => ({ searchEngines: s.searchEngines.map((e) => (e.id === id ? { ...e, ...data } : e)) })),
    removeSearchEngine: (id) => set((s) => ({ searchEngines: s.searchEngines.filter((e) => e.id !== id) })),
    searchResultCount: 5,
    setSearchResultCount: (v) => set({ searchResultCount: v }),
    searchBlacklist: '',
    setSearchBlacklist: (v) => set({ searchBlacklist: v }),

    academicEngines: defaultAcademicEngines,
    addAcademicEngine: (e) => set((s) => ({ academicEngines: [...s.academicEngines, e] })),
    updateAcademicEngine: (id, data) =>
        set((s) => ({ academicEngines: s.academicEngines.map((e) => (e.id === id ? { ...e, ...data } : e)) })),
    removeAcademicEngine: (id) => set((s) => ({ academicEngines: s.academicEngines.filter((e) => e.id !== id) })),
    toggleAcademicEngineEnabled: (id) =>
        set((s) => ({ academicEngines: s.academicEngines.map((e) => (e.id === id ? { ...e, enabled: !e.enabled } : e)) })),
    academicResultCount: 10,
    setAcademicResultCount: (v) => set({ academicResultCount: v }),
    oaPreferred: true,
    setOaPreferred: (v) => set({ oaPreferred: v }),
    citationFormat: 'bibtex',
    setCitationFormat: (v) => set({ citationFormat: v }),

    docServices: defaultDocServices,
    addDocService: (s) => set((st) => ({ docServices: [...st.docServices, s] })),
    removeDocService: (id) => set((s) => ({ docServices: s.docServices.filter((d) => d.id !== id) })),

    updateDocService: (id, data) =>
        set((s) => ({
            docServices: s.docServices.map((d) => (d.id === id ? { ...d, ...data } : d)),
        })),

    institutionConfigs: [],
    addInstitutionConfig: (c) => set((s) => ({ institutionConfigs: [...s.institutionConfigs, c] })),
    removeInstitutionConfig: (id) => set((s) => ({ institutionConfigs: s.institutionConfigs.filter((c) => c.id !== id) })),

    saveAll: () => {
        const st = get();

        // ── C1: Validate enabled providers ──
        for (const p of st.providers) {
            if (p.enabled && !p.apiKey) {
                console.warn(`[Settings] provider "${p.name}" is enabled but has no API key`);
            }
            if (p.enabled && !p.baseUrl) {
                console.warn(`[Settings] provider "${p.name}" is enabled but has no base URL`);
            }
        }

        const json = JSON.stringify({
            providers: st.providers,
            defaultModels: st.defaultModels,
            temperature: st.temperature,
            maxTokens: st.maxTokens,
            contextWindow: st.contextWindow,
            mcpServers: st.mcpServers,
            searchEngines: st.searchEngines,
            searchResultCount: st.searchResultCount,
            searchBlacklist: st.searchBlacklist,
            academicEngines: st.academicEngines,
            academicResultCount: st.academicResultCount,
            oaPreferred: st.oaPreferred,
            citationFormat: st.citationFormat,
            docServices: st.docServices,
            institutionConfigs: st.institutionConfigs,
        });
        console.info('[Settings] saving settings (%d bytes)', json.length);
        import('../services/tauri-client').then(({ settingsApi }) => {
            settingsApi.save(json).catch((e: unknown) => console.warn('[Settings] IPC save failed:', e));
        });
        localStorage.setItem('aa_settings', json);
    },
    loadAll: () => {
        const applyData = (data: Record<string, unknown>) => {
            // Merge saved providers with defaults:
            // - Preserve saved providers (user may have customized them)
            // - Add any new default providers that don't exist in saved data
            // - Patch missing model.name fields
            const savedProviders = (data.providers as Provider[] | undefined) ?? [];
            const savedIds = new Set(savedProviders.map((p: Provider) => p.id));
            const missingDefaults = defaultProviders.filter(dp => !savedIds.has(dp.id));

            // Patch each saved provider's models to ensure name is present, and inject missing default models
            const patchedProviders = savedProviders.map((p: Provider) => {
                const defaultP = defaultProviders.find(dp => dp.id === p.id);
                const savedModelIds = new Set((p.models || []).map(m => m.id));
                const missingModels = (defaultP?.models || []).filter(m => !savedModelIds.has(m.id));

                return {
                    ...p,
                    models: [...(p.models || []), ...missingModels].map((m: ModelInfo) => ({
                        ...m,
                        name: m.name || m.id.split('/').pop() || m.id,
                        type: m.type || 'chat',
                    })),
                };
            });

            const mergedProviders = [...patchedProviders, ...missingDefaults];

            // Merge saved search engines with defaults (same logic as providers)
            const savedEngines = (data.searchEngines as SearchEngine[] | undefined) ?? [];
            const savedEngineIds = new Set(savedEngines.map((e: SearchEngine) => e.id));
            const missingDefaultEngines = defaultSearchEngines.filter(de => !savedEngineIds.has(de.id));
            const mergedEngines = [...savedEngines, ...missingDefaultEngines];

            // Merge saved academic engines with defaults
            const savedAcademicEngines = (data.academicEngines as AcademicEngine[] | undefined) ?? [];
            const savedAcademicIds = new Set(savedAcademicEngines.map((e: AcademicEngine) => e.id));
            const missingDefaultAcademicEngines = defaultAcademicEngines.filter(de => !savedAcademicIds.has(de.id));
            const mergedAcademicEngines = [...savedAcademicEngines, ...missingDefaultAcademicEngines];

            set((s) => ({
                ...s,
                providers: mergedProviders.length > 0 ? mergedProviders : s.providers,
                defaultModels: (data.defaultModels as typeof s.defaultModels) ?? s.defaultModels,
                temperature: (data.temperature as number) ?? s.temperature,
                maxTokens: (data.maxTokens as number) ?? s.maxTokens,
                contextWindow: (data.contextWindow as string) ?? s.contextWindow,
                mcpServers: (data.mcpServers as typeof s.mcpServers) ?? s.mcpServers,
                searchEngines: mergedEngines.length > 0 ? mergedEngines : s.searchEngines,
                searchResultCount: (data.searchResultCount as number) ?? s.searchResultCount,
                searchBlacklist: (data.searchBlacklist as string) ?? s.searchBlacklist,
                academicEngines: mergedAcademicEngines.length > 0 ? mergedAcademicEngines : s.academicEngines,
                academicResultCount: (data.academicResultCount as number) ?? s.academicResultCount,
                oaPreferred: (data.oaPreferred as boolean) ?? s.oaPreferred,
                citationFormat: (data.citationFormat as typeof s.citationFormat) ?? s.citationFormat,
                docServices: (data.docServices as typeof s.docServices) ?? s.docServices,
                institutionConfigs: (data.institutionConfigs as InstitutionConfig[]) ?? [],
            }));

            // ── C2: Validate default models — fallback if invalid ──
            const finalState = get();
            const enabledProviders = finalState.providers.filter(p => p.enabled && p.apiKey);
            const allEnabledModels = enabledProviders.flatMap(p =>
                p.models.filter(m => m.enabled !== false).map(m => m.id)
            );
            const updatedDefaults = { ...finalState.defaultModels };
            let defaultsChanged = false;
            for (const key of Object.keys(updatedDefaults) as (keyof typeof updatedDefaults)[]) {
                const val = updatedDefaults[key];
                if (val && !allEnabledModels.includes(val)) {
                    const fallback = allEnabledModels[0] || '';
                    console.warn(`[Settings] default model "${key}" (${val}) is invalid, falling back to "${fallback}"`);
                    updatedDefaults[key] = fallback;
                    defaultsChanged = true;
                }
            }
            if (defaultsChanged) {
                set({ defaultModels: updatedDefaults });
            }
            console.info('[Settings] loaded settings: %d providers, %d enabled models', finalState.providers.length, allEnabledModels.length);

            // Auto-persist to SQLite so Rust backend can read config
            get().saveAll();
        };

        import('../services/tauri-client').then(({ settingsApi }) => {
            settingsApi.load().then((raw) => {
                if (raw) {
                    try {
                        applyData(JSON.parse(raw));
                    } catch { /* ignore */ }
                }
            }).catch(() => {
                try {
                    applyData(JSON.parse(localStorage.getItem('aa_settings') || '{}'));
                } catch { /* ignore */ }
            });
        });
    },
}));
