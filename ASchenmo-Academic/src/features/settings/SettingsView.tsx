/**
 * SettingsView — Cherry-Studio-inspired 8-tab settings panel.
 * Tabs: 模型服务 | 默认模型 | 常规设置 | MCP | 联网检索 | 文档处理 | 显示设置 | 关于
 */
import { useEffect, useState, useCallback } from 'react';
import { useSettingsStore, type ModelInfo } from '../../stores/useSettingsStore';
import { useAppStore, type ThemeId } from '../../stores/useAppStore';
import InstitutionLoginModal from './components/InstitutionLoginModal';
import { testCookies } from '../../services/institutionService';

const tabs = [
    { id: 'account', label: '账号与凭据', icon: 'bi-person-badge' },
    { id: 'model-services', label: '模型服务', icon: 'bi-cloud-check' },
    { id: 'default-models', label: '默认模型', icon: 'bi-cpu' },
    { id: 'general', label: '常规设置', icon: 'bi-toggles' },
    { id: 'mcp', label: 'MCP 服务器', icon: 'bi-plug' },
    { id: 'web-search', label: '联网检索', icon: 'bi-search' },
    { id: 'academic-search', label: '学术检索', icon: 'bi-book' },
    { id: 'doc-processing', label: '文档处理', icon: 'bi-file-earmark-text' },
    { id: 'appearance', label: '显示设置', icon: 'bi-palette' },
    { id: 'about', label: '关于我们', icon: 'bi-info-circle' },
];

/* ============ Shared Components ============ */
function SettingsInput({ label, value, onChange, type = 'text', placeholder, hint, rightElement }: {
    label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; hint?: string; rightElement?: React.ReactNode;
}) {
    return (
        <div className="settings-field">
            <label className="settings-label">{label}</label>
            <div className="settings-input-row">
                <input type={type} value={value} onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                    className="settings-input" />
                {rightElement}
            </div>
            {hint && <p className="settings-hint">{hint}</p>}
        </div>
    );
}

function ToggleSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
    return (
        <button onClick={() => onChange(!checked)}
            className="settings-toggle"
            style={{ background: checked ? 'var(--primary-500)' : 'var(--background-tertiary)' }}>
            <span className="settings-toggle-knob"
                style={{ transform: checked ? 'translateX(18px)' : 'translateX(2px)' }} />
        </button>
    );
}

function Badge({ text, color }: { text: string; color: string }) {
    return (
        <span className="settings-badge" style={{ background: `${color}18`, color }}>{text}</span>
    );
}

/* ============ Main Component ============ */
export default function SettingsView() {
    const { activeTab, setActiveTab, saveAll, loadAll } = useSettingsStore();
    const [saveMsg, setSaveMsg] = useState('');

    useEffect(() => { loadAll(); }, []);

    const handleSave = useCallback(() => {
        saveAll();
        setSaveMsg('已保存');
        setTimeout(() => setSaveMsg(''), 2000);
    }, [saveAll]);

    return (
        <div className="settings-root">
            {/* Sidebar */}
            <aside className="settings-sidebar">
                <nav className="settings-nav">
                    {tabs.map((tab) => (
                        <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                            className={`settings-nav-item ${activeTab === tab.id ? 'active' : ''}`}>
                            <i className={`bi ${tab.icon}`} />
                            <span>{tab.label}</span>
                        </button>
                    ))}
                </nav>
            </aside>

            {/* Main Content */}
            <div className="settings-main">
                {/* Header */}
                <header className="settings-header">
                    <h2 className="settings-title">
                        <i className={`bi ${tabs.find(t => t.id === activeTab)?.icon}`} />
                        {tabs.find(t => t.id === activeTab)?.label}
                    </h2>
                    <div className="settings-header-actions">
                        {saveMsg && <span className="settings-save-msg">✓ {saveMsg}</span>}
                        <button onClick={handleSave} className="settings-save-btn">
                            <i className="bi bi-check-lg" /> 保存更改
                        </button>
                    </div>
                </header>

                {/* Tab Panels */}
                <div className="settings-content">
                    {activeTab === 'account' && <AccountTab />}
                    {activeTab === 'model-services' && <ModelServicesTab />}
                    {activeTab === 'default-models' && <DefaultModelsTab />}
                    {activeTab === 'general' && <GeneralTab />}
                    {activeTab === 'mcp' && <McpTab />}
                    {activeTab === 'web-search' && <WebSearchTab />}
                    {activeTab === 'academic-search' && <AcademicSearchTab />}
                    {activeTab === 'doc-processing' && <DocProcessingTab />}
                    {activeTab === 'appearance' && <AppearanceTab />}
                    {activeTab === 'about' && <AboutTab />}
                </div>
            </div>
        </div>
    );
}


/* ==================== Account & Auth ==================== */
function AccountTab() {
    const [auth, setAuth] = useState<{ authenticated: boolean; institution: string | null; expires_at: string | null } | null>(null);
    const [loading, setLoading] = useState(false);
    const { addNotification, appConfig } = useAppStore();
    const { institutionConfigs, addInstitutionConfig, removeInstitutionConfig, saveAll } = useSettingsStore();
    const [showModal, setShowModal] = useState(false);
    const [testingId, setTestingId] = useState<string | null>(null);

    const fetchToken = useCallback(async () => {
        try {
            const { authApi } = await import('../../services/tauri-client');
            const data = await authApi.getToken();
            setAuth(data);
        } catch (err) {
            console.warn('[Auth] fetch token failed:', err);
        }
    }, []);

    useEffect(() => { fetchToken(); }, [fetchToken]);

    const handleLogin = async (instId?: string) => {
        setLoading(true);
        try {
            const { authApi } = await import('../../services/tauri-client');
            const res = await authApi.login(instId);
            setAuth(res);
            if (res.authenticated) {
                addNotification({ type: 'success', title: '登录成功', message: `欢迎回来，${res.institution || '机构用户'}` });
            }
        } catch (err) {
            addNotification({ type: 'error', title: '登录失败', message: String(err) });
        }
        setLoading(false);
    };

    const handleLogout = async () => {
        try {
            const { authApi } = await import('../../services/tauri-client');
            await authApi.logout();
            setAuth({ authenticated: false, institution: null, expires_at: null });
            addNotification({ type: 'info', title: '已登出' });
        } catch (err) {
            addNotification({ type: 'error', title: '登出失败', message: String(err) });
        }
    };

    return (
        <div className="settings-panel">
            <div className="settings-panel-inner">
                <section className="settings-section">
                    <div className="settings-section-header">
                        <i className="bi bi-person-badge" style={{ color: 'var(--primary-500)' }} />
                        <h3>高校/机构认证</h3>
                    </div>
                    <p className="settings-hint">通过 OAuth2 绑定您的学术机构账号，解锁全文下载、高级数据库访问等特权。</p>

                    <div className="settings-card glass-panel premium-glow mt-4 overflow-hidden">
                        {auth?.authenticated ? (
                            <div className="p-6">
                                <div className="flex items-center gap-4 mb-6">
                                    <div className="w-16 h-16 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500 text-3xl">
                                        <i className="bi bi-check-circle-fill" />
                                    </div>
                                    <div>
                                        <h4 className="text-lg font-bold text-[var(--text-primary)]">已连接到 {auth.institution || '已认证机构'}</h4>
                                        <p className="text-sm text-[var(--text-tertiary)]">凭据有效期至: {auth.expires_at ? new Date(auth.expires_at).toLocaleString() : '永久'}</p>
                                    </div>
                                </div>
                                <div className="flex gap-3">
                                    <button onClick={() => handleLogin(auth.institution || undefined)} className="settings-btn settings-btn-small">
                                        更新认证
                                    </button>
                                    <button onClick={handleLogout} className="settings-btn settings-btn-small danger">
                                        退出登录
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="p-8 text-center">
                                <i className="bi bi-shield-lock text-5xl mb-4 block opacity-20" />
                                <h4 className="text-lg font-bold mb-2">未认证机构账号</h4>
                                <p className="text-sm text-[var(--text-tertiary)] mb-6 mx-auto max-w-md">
                                    登录后即可自动匹配已购资源，支持一键获取 Nature, Science, IEEE 等核心刊物全文。
                                </p>

                                <div className="flex flex-col gap-3 max-w-sm mx-auto">
                                    {appConfig?.institution_supported?.map(inst => (
                                        <button key={inst} onClick={() => handleLogin(inst)} disabled={loading}
                                            className="w-full py-3 px-4 rounded-xl border border-[var(--border-color)] hover:border-[var(--primary-500)] hover:bg-[var(--primary-500)]/5 transition-all text-sm font-medium flex items-center justify-between group">
                                            <span>使用 {inst} 账号登录</span>
                                            <i className="bi bi-arrow-right opacity-0 group-hover:opacity-100 transition-opacity" />
                                        </button>
                                    ))}
                                    <button onClick={() => handleLogin()} disabled={loading}
                                        className="w-full py-3 px-4 rounded-xl bg-[var(--primary-500)] text-white font-bold hover:bg-[var(--primary-600)] transition-all flex items-center justify-center gap-2 premium-glow">
                                        {loading ? <i className="bi bi-arrow-repeat spin" /> : <i className="bi bi-box-arrow-in-right" />}
                                        统一学术登录入口 (OAuth2)
                                    </button>
                                </div>
                                <p className="text-[10px] text-[var(--text-tertiary)] mt-6">
                                    * 我们仅存储加密过后的 JWT Token，不接触您的原始密码信息。
                                </p>
                            </div>
                        )}
                    </div>
                </section>

                <section className="settings-section mt-10">
                    <div className="settings-section-header">
                        <i className="bi bi-shield-lock" style={{ color: '#10b981' }} />
                        <h3>自定义机构认证 (Hybrid Flow)</h3>
                        <button
                            onClick={() => setShowModal(true)}
                            className="ml-auto text-xs font-bold bg-[var(--primary-500)] text-white px-3 py-1.5 rounded-lg hover:bg-[var(--primary-600)] transition-all flex items-center gap-1"
                        >
                            <i className="bi bi-plus-lg" /> 新增配置
                        </button>
                    </div>
                    <p className="settings-hint">手动导入 Netscape Cookie 绕过复杂的 OAuth2 限制，数据加密存储于 Stronghold 隔离区。</p>

                    <div className="grid grid-cols-1 gap-4 mt-4">
                        {institutionConfigs.length === 0 && (
                            <div className="p-8 border-2 border-dashed border-[var(--border-color)] rounded-2xl text-center opacity-40">
                                <p className="text-sm">暂无自定义机构配置</p>
                            </div>
                        )}
                        {institutionConfigs.map(config => (
                            <div key={config.id} className="settings-card glass-panel p-5 flex items-center justify-between group">
                                <div className="flex items-center gap-4">
                                    <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-500 text-xl border border-emerald-500/20">
                                        <i className="bi bi-bank" />
                                    </div>
                                    <div>
                                        <h4 className="font-bold text-[var(--text-primary)]">{config.name}</h4>
                                        <p className="text-[10px] opacity-40 font-mono truncate max-w-[200px]">{config.database_url}</p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={async () => {
                                            setTestingId(config.id);
                                            try {
                                                const ok = await testCookies(config);
                                                addNotification({
                                                    type: ok ? 'success' : 'error',
                                                    title: '测试结果',
                                                    message: ok ? 'Cookie 依然有效' : '检测到 Session 已失效，请重新导入'
                                                });
                                            } catch (err) {
                                                addNotification({ type: 'error', title: '测试失败', message: String(err) });
                                            } finally {
                                                setTestingId(null);
                                            }
                                        }}
                                        disabled={testingId === config.id}
                                        className="p-2 hover:bg-white/5 rounded-lg transition-all text-[var(--text-tertiary)] hover:text-[var(--primary-500)]"
                                        title="测试连接"
                                    >
                                        {testingId === config.id ? <i className="bi bi-arrow-repeat spin" /> : <i className="bi bi-arrow-clockwise" />}
                                    </button>
                                    <button
                                        onClick={() => {
                                            removeInstitutionConfig(config.id);
                                            saveAll();
                                            addNotification({ type: 'info', title: '已移除配置' });
                                        }}
                                        className="p-2 hover:bg-red-500/10 rounded-lg transition-all text-[var(--text-tertiary)] hover:text-red-500"
                                        title="删除"
                                    >
                                        <i className="bi bi-trash" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                <InstitutionLoginModal
                    visible={showModal}
                    onClose={() => setShowModal(false)}
                    onSuccess={(config) => {
                        addInstitutionConfig(config);
                        saveAll();
                    }}
                />

                <section className="settings-section mt-8">
                    <div className="settings-section-header">
                        <i className="bi bi-key" style={{ color: '#f59e0b' }} />
                        <h3>全局凭据管理</h3>
                    </div>
                    <div className="settings-card p-4">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-sm font-medium">Auto-Embed 向量化凭据</span>
                            <Badge text="已就绪" color="#10b981" />
                        </div>
                        <p className="text-xs text-[var(--text-tertiary)]">
                            本地 LanceDB 已使用 ScaNN 索引引擎初始化完成。所有文档将自动通过您设置的「默认向量模型」进行 Embedding。
                        </p>
                    </div>
                </section>
            </div>
        </div>
    );
}

/* ==================== Model Services ==================== */
function ModelServicesTab() {
    const { providers, updateProvider, toggleProviderEnabled, addProvider, removeProvider, addModel, removeModel, toggleModelEnabled } = useSettingsStore();
    const [selectedId, setSelectedId] = useState<string>(providers[0]?.id || '');
    const [showKey, setShowKey] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ ok: boolean; msg: string; keyResults?: { key_prefix: string; ok: boolean; error: string | null }[] } | null>(null);
    const [modelSearch, setModelSearch] = useState('');
    const [newModelId, setNewModelId] = useState('');
    const [newModelName, setNewModelName] = useState('');
    const [showPresets, setShowPresets] = useState(false);
    const [fetchingModels, setFetchingModels] = useState(false);
    const [remoteModels, setRemoteModels] = useState<{ id: string; owned_by: string | null }[]>([]);
    const [showRemoteModels, setShowRemoteModels] = useState(false);
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

    const providerPresets = [
        { id: 'openai', name: 'OpenAI', icon: '🤖', color: '#10a37f', baseUrl: 'https://api.openai.com/v1', apiKeyLink: 'https://platform.openai.com/api-keys', protocol: 'OpenAI', desc: '官方 OpenAI API 接入' },
        { id: 'anthropic', name: 'Anthropic', icon: '🔷', color: '#d97706', baseUrl: 'https://api.anthropic.com/v1', apiKeyLink: 'https://console.anthropic.com/', protocol: 'Anthropic', desc: 'Claude 系列原生协议' },
        { id: 'deepseek', name: '深度求索 (DeepSeek)', icon: '🐬', color: '#0ea5e9', baseUrl: 'https://api.deepseek.com', apiKeyLink: 'https://platform.deepseek.com/', protocol: 'OpenAI-Compatible', desc: 'DeepSeek 官方兼容接口' },
        { id: 'ollama', name: 'Ollama (Local)', icon: '🦙', color: '#8b5cf6', baseUrl: 'http://localhost:11434/v1', apiKeyLink: '', protocol: 'OpenAI-Compatible', desc: '本地模型服务 (Ollama)' },
        { id: 'custom', name: '自定义兼容格式', icon: '⚙️', color: '#6b7280', baseUrl: '', apiKeyLink: '', protocol: 'OpenAI-Compatible', desc: '适配第三方 OpenAI 兼容 API' },
        { id: 'longcat', name: '龙猫 (LongCat)', icon: '🐱', color: '#4ade80', baseUrl: 'https://api.longcat.chat/openai/v1', apiKeyLink: 'https://longcat.chat/', protocol: 'OpenAI-Compatible', desc: '龙猫大模型服务' },
        { id: 'zhipu', name: '智谱开放平台', icon: '🟣', color: '#8b5cf6', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', apiKeyLink: 'https://open.bigmodel.cn/', protocol: 'OpenAI-Compatible', desc: '智谱AI大模型' },
        { id: 'siliconflow', name: '硅基流动', icon: '🌊', color: '#3b82f6', baseUrl: 'https://api.siliconflow.cn/v1', apiKeyLink: 'https://siliconflow.cn/', protocol: 'OpenAI-Compatible', desc: 'SiliconFlow 硅基流动' },
        { id: '01ai', name: '零一万物', icon: '🟢', color: '#10b981', baseUrl: 'https://api.lingyiwanwu.com/v1', apiKeyLink: 'https://platform.lingyiwanwu.com/', protocol: 'OpenAI-Compatible', desc: '01.AI 零一万物' },
        { id: 'moonshot', name: '月之暗面', icon: '🌛', color: '#1e293b', baseUrl: 'https://api.moonshot.cn/v1', apiKeyLink: 'https://platform.moonshot.cn/', protocol: 'OpenAI-Compatible', desc: 'Moonshot 月之暗面 (Kimi)' },
        { id: 'stepfun', name: '阶跃星辰', icon: '✨', color: '#6366f1', baseUrl: 'https://api.stepfun.com/v1', apiKeyLink: 'https://platform.stepfun.com/', protocol: 'OpenAI-Compatible', desc: 'StepFun 阶跃星辰' },
        { id: 'volcengine', name: '火山引擎', icon: '🌋', color: '#ef4444', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', apiKeyLink: 'https://console.volcengine.com/ark', protocol: 'OpenAI-Compatible', desc: '火山引擎大模型服务' },
        { id: 'minimax', name: 'MiniMax', icon: '🎇', color: '#f43f5e', baseUrl: 'https://api.minimaxi.com/v1', apiKeyLink: 'https://platform.minimaxi.com/', protocol: 'OpenAI-Compatible', desc: 'MiniMax' },
        { id: 'tencent', name: '腾讯混元', icon: '🐧', color: '#0ea5e9', baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1', apiKeyLink: 'https://cloud.tencent.com/product/hunyuan', protocol: 'OpenAI-Compatible', desc: '腾讯混元大模型' },
        { id: 'aliyun', name: '阿里云百炼', icon: '☁️', color: '#f97316', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', apiKeyLink: 'https://bailian.console.aliyun.com/', protocol: 'OpenAI-Compatible', desc: '阿里云百炼大模型' },
        { id: 'baichuan', name: '百川智能', icon: '🌊', color: '#ec4899', baseUrl: 'https://api.baichuan-ai.com/v1', apiKeyLink: 'https://platform.baichuan-ai.com/', protocol: 'OpenAI-Compatible', desc: 'Baichuan 百川大模型' },
        { id: 'modelscope', name: '魔搭社区', icon: '🧩', color: '#8b5cf6', baseUrl: 'https://api-inference.modelscope.cn/v1', apiKeyLink: 'https://modelscope.cn/', protocol: 'OpenAI-Compatible', desc: 'ModelScope 魔搭' },
        { id: 'openrouter', name: 'OpenRouter', icon: '🔄', color: '#6366f1', baseUrl: 'https://openrouter.ai/api/v1', apiKeyLink: 'https://openrouter.ai/', protocol: 'OpenAI-Compatible', desc: 'OpenRouter 聚合 API' },
        { id: 'together', name: 'Together AI', icon: '🤝', color: '#3b82f6', baseUrl: 'https://api.together.xyz/v1', apiKeyLink: 'https://api.together.xyz/', protocol: 'OpenAI-Compatible', desc: 'Together AI' },
        { id: 'groq', name: 'Groq', icon: '⚡', color: '#f59e0b', baseUrl: 'https://api.groq.com/openai/v1', apiKeyLink: 'https://console.groq.com/', protocol: 'OpenAI-Compatible', desc: 'Groq 快速推理引擎' },
    ];

    const handleAddPreset = (preset: typeof providerPresets[0]) => {
        const id = `${preset.id}-${Date.now()}`;
        addProvider({
            id,
            name: preset.name,
            icon: preset.icon,
            color: preset.color,
            enabled: true,
            apiKey: '',
            baseUrl: preset.baseUrl,
            apiKeyLink: preset.apiKeyLink,
            models: []
        });
        setSelectedId(id);
        setShowPresets(false);
    };

    const selected = providers.find((p) => p.id === selectedId);

    useEffect(() => {
        if (!showPresets) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setShowPresets(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [showPresets]);

    // Multi-key helper
    const apiKeys = (selected?.apiKey || '').split(',').map(k => k.trim()).filter(k => k);

    // IPC-based connectivity test
    const testConnection = useCallback(async () => {
        if (!selected || !selected.apiKey) return;
        setTesting(true);
        setTestResult(null);

        try {
            const { settingsApi } = await import('../../services/tauri-client');
            const result = await settingsApi.testConnection(selected.baseUrl, selected.apiKey);
            const okCount = result.key_results?.filter(r => r.ok).length ?? 0;
            const totalKeys = result.key_results?.length ?? 0;

            if (result.ok) {
                setTestResult({
                    ok: true,
                    msg: `连接成功 ✓ ${result.model_count} 个模型可用 · ${result.latency_ms}ms${totalKeys > 1 ? ` · ${okCount}/${totalKeys} Key 就绪` : ''}`,
                    keyResults: result.key_results ?? undefined,
                });
            } else {
                setTestResult({
                    ok: false,
                    msg: result.error || '连接失败',
                    keyResults: result.key_results ?? undefined,
                });
            }
        } catch (e: unknown) {
            setTestResult({ ok: false, msg: `IPC 调用失败: ${e instanceof Error ? e.message : String(e)}` });
        }
        setTesting(false);
    }, [selected]);

    // Fetch remote models from provider API
    const handleFetchModels = useCallback(async () => {
        if (!selected || !selected.apiKey) return;
        setFetchingModels(true);
        setRemoteModels([]);
        try {
            const { settingsApi } = await import('../../services/tauri-client');
            const models = await settingsApi.fetchModels(selected.baseUrl, selected.apiKey);
            setRemoteModels(models);
            setShowRemoteModels(true);
        } catch (e: unknown) {
            setTestResult({ ok: false, msg: `获取模型列表失败: ${e instanceof Error ? e.message : String(e)}` });
        }
        setFetchingModels(false);
    }, [selected]);

    const handleImportModel = (remoteId: string) => {
        if (!selected) return;
        const exists = selected.models.some(m => m.id === remoteId);
        if (exists) return;
        const name = remoteId.split('/').pop() || remoteId;
        addModel(selected.id, {
            id: remoteId,
            name,
            type: 'chat',
            enabled: true,
        });
    };

    const handleAddModel = () => {
        if (!selected || !newModelId) return;
        addModel(selected.id, {
            id: newModelId,
            name: newModelName || newModelId.split('/').pop() || newModelId,
            type: 'chat',
            enabled: true,
        });
        setNewModelId('');
        setNewModelName('');
    };

    const copyUrl = () => {
        if (selected) {
            navigator.clipboard.writeText(selected.baseUrl);
        }
    };

    const handleUrlBlur = (e: React.FocusEvent<HTMLInputElement>) => {
        if (!selected) return;
        let val = e.target.value.trim();
        if (!val) return;

        // Auto-fix URL scheme if missing
        if (!val.startsWith('http')) {
            val = 'https://' + val;
        }

        try {
            const urlObj = new URL(val);
            let updated = val;

            // LongCat specific auto-completion
            if (urlObj.hostname === 'api.longcat.chat' && urlObj.pathname === '/') {
                updated = val.replace(/\/$/, '') + '/openai/v1';
            }
            // Generic OpenAI completion (if only hostname is provided and not specifically customized)
            else if (urlObj.pathname === '/') {
                updated = val.replace(/\/$/, '') + '/v1';
            }

            if (updated !== selected.baseUrl) {
                updateProvider(selected.id, { baseUrl: updated });
            }
        } catch {
            // invalid URL, ignore auto-formatting
        }
    };

    const toggleGroup = (group: string) => {
        setCollapsedGroups(prev => {
            const next = new Set(prev);
            if (next.has(group)) next.delete(group);
            else next.add(group);
            return next;
        });
    };

    // Type badge colors & labels
    const typeBadges: Record<string, { label: string; color: string }> = {
        chat: { label: '对话', color: '#6366f1' },
        embedding: { label: '向量', color: '#f59e0b' },
        image: { label: '生图', color: '#ec4899' },
        vision: { label: '视觉', color: '#8b5cf6' },
        ocr: { label: 'OCR', color: '#06b6d4' },
        code: { label: '代码', color: '#10b981' },
    };

    // Group models by their group field
    const groupedModels = (selected?.models || []).reduce((acc, m) => {
        const group = m.group || '其他';
        if (!acc[group]) acc[group] = [];
        acc[group].push(m);
        return acc;
    }, {} as Record<string, ModelInfo[]>);

    const filteredGroups = Object.entries(groupedModels).map(([group, models]) => ({
        group,
        models: models.filter(m => !modelSearch || m.name.toLowerCase().includes(modelSearch.toLowerCase()) || m.id.toLowerCase().includes(modelSearch.toLowerCase())),
    })).filter(g => g.models.length > 0);

    return (
        <>
            <div className="model-services-layout">
                {/* Provider List */}
                <div className="provider-list">
                    <div className="provider-list-header">
                        <span className="provider-list-title">服务商</span>
                    </div>
                    <div className="provider-list">
                        {providers.map((p) => (
                            <div key={p.id} className={`provider-item ${selectedId === p.id ? 'active' : ''}`}
                                onClick={() => { setSelectedId(p.id); setTestResult(null); setShowRemoteModels(false); }}>
                                <div className="provider-item-icon" style={{ backgroundColor: p.color }}>
                                    <span>{p.icon}</span>
                                </div>
                                <div className="provider-item-name">{p.name}</div>
                                {p.enabled && p.apiKey && <div className="provider-on-badge">ON</div>}
                                {!p.enabled && <div className="provider-off-badge">OFF</div>}
                            </div>
                        ))}
                    </div>
                    <div className="provider-list-actions">
                        <button className="settings-btn settings-btn-primary add-provider-btn" onClick={() => setShowPresets(true)}>
                            <i className="bi bi-plus-lg" /> 添加平台
                        </button>
                    </div>
                </div>

                {/* Provider Detail */}
                {selected && (
                    <div className="provider-detail">
                        {/* Title Row */}
                        <div className="provider-detail-header">
                            <div className="provider-detail-title">
                                <span className="provider-icon-lg" style={{ color: selected.color }}>{selected.icon}</span>
                                <input
                                    className="provider-name-input"
                                    type="text"
                                    value={selected.name}
                                    onChange={(e) => updateProvider(selected.id, { name: e.target.value })}
                                    style={{
                                        background: 'transparent',
                                        border: 'none',
                                        fontSize: '18px',
                                        fontWeight: '700',
                                        color: 'var(--text-primary)',
                                        outline: 'none',
                                        width: '100%',
                                        fontFamily: 'inherit'
                                    }}
                                />
                                {selected.apiKeyLink && (
                                    <a href={selected.apiKeyLink} target="_blank" rel="noreferrer"
                                        className="provider-external-link" title="获取密钥">
                                        <i className="bi bi-box-arrow-up-right" />
                                    </a>
                                )}
                            </div>
                            <ToggleSwitch checked={selected.enabled} onChange={() => toggleProviderEnabled(selected.id)} />
                        </div>

                        {/* API Key */}
                        <div className="settings-field">
                            <label className="settings-label">API 密钥</label>
                            <div className="settings-input-row">
                                <input type={showKey ? 'text' : 'password'} value={selected.apiKey}
                                    onChange={(e) => updateProvider(selected.id, { apiKey: e.target.value })}
                                    placeholder="输入 API 密钥 (多个用逗号分隔)..."
                                    className="settings-input" />
                                <button onClick={() => setShowKey(!showKey)} className="settings-input-btn" title={showKey ? '隐藏' : '显示'}>
                                    <i className={`bi ${showKey ? 'bi-eye-slash' : 'bi-eye'}`} />
                                </button>
                                <button onClick={testConnection} disabled={testing || !selected.apiKey}
                                    className="settings-test-btn" >
                                    {testing ? <i className="bi bi-arrow-repeat spin" /> : '检测'}
                                </button>
                            </div>

                            {/* Multi-key tag chips */}
                            {apiKeys.length > 1 && (
                                <div className="api-key-tags">
                                    {apiKeys.map((k, i) => {
                                        const prefix = k.length > 10 ? `${k.slice(0, 4)}...${k.slice(-4)}` : k;
                                        const keyResult = testResult?.keyResults?.[i];
                                        return (
                                            <span key={i} className={`api-key-tag ${keyResult ? (keyResult.ok ? 'ok' : 'fail') : ''}`}
                                                title={keyResult?.error || (keyResult?.ok ? '连接正常' : undefined)}>
                                                Key {i + 1}: {prefix}
                                                {keyResult && (
                                                    <i className={`bi ${keyResult.ok ? 'bi-check-circle-fill' : 'bi-x-circle-fill'}`}
                                                        style={{ marginLeft: '4px', fontSize: '0.7rem', color: keyResult.ok ? '#10b981' : '#ef4444' }} />
                                                )}
                                            </span>
                                        );
                                    })}
                                </div>
                            )}

                            <div className="settings-hint-row">
                                {selected.apiKeyLink && (
                                    <a href={selected.apiKeyLink} target="_blank" rel="noreferrer" className="settings-link">
                                        点击获取密钥 →
                                    </a>
                                )}
                                <span className="settings-hint">多个密钥使用英文逗号分隔，系统会自动轮询</span>
                            </div>
                            {testResult && (
                                <div className={`settings-test-result ${testResult.ok ? 'success' : 'error'}`}>
                                    {testResult.msg}
                                </div>
                            )}
                        </div>

                        {/* API URL */}
                        <div className="settings-field">
                            <label className="settings-label">
                                API 地址
                                {selected.urlHint && <span className="settings-label-hint"> ⓘ</span>}
                            </label>
                            <div className="settings-input-row">
                                <input type="text" value={selected.baseUrl}
                                    onChange={(e) => updateProvider(selected.id, { baseUrl: e.target.value })}
                                    onBlur={handleUrlBlur}
                                    placeholder="https://api.example.com/v1"
                                    className="settings-input" />
                                <button onClick={copyUrl} className="settings-input-btn" title="复制">
                                    <i className="bi bi-clipboard" />
                                </button>
                            </div>
                            {selected.urlHint && (
                                <p className="settings-hint">推荐: {selected.urlHint}</p>
                            )}
                        </div>

                        {/* Models Section */}
                        <div className="settings-field">
                            <div className="models-header">
                                <label className="settings-label">模型列表</label>
                                <div className="models-header-actions">
                                    <button onClick={handleFetchModels} disabled={fetchingModels || !selected.apiKey}
                                        className="settings-btn settings-btn-small" title="从服务商获取模型列表">
                                        {fetchingModels ? <i className="bi bi-arrow-repeat spin" /> : <i className="bi bi-cloud-download" />}
                                        <span style={{ marginLeft: '4px' }}>获取模型</span>
                                    </button>
                                    <input type="text" value={modelSearch} onChange={(e) => setModelSearch(e.target.value)}
                                        placeholder="搜索模型..." className="models-search" />
                                </div>
                            </div>

                            {/* Remote Models Picker */}
                            {showRemoteModels && remoteModels.length > 0 && (
                                <div className="remote-models-panel">
                                    <div className="remote-models-header">
                                        <span>远程可用模型 ({remoteModels.length})</span>
                                        <button onClick={() => setShowRemoteModels(false)} className="settings-input-btn">
                                            <i className="bi bi-x" />
                                        </button>
                                    </div>
                                    <div className="remote-models-list">
                                        {remoteModels.map((rm) => {
                                            const exists = selected.models.some(m => m.id === rm.id);
                                            return (
                                                <div key={rm.id} className="remote-model-item">
                                                    <div className="remote-model-info">
                                                        <span className="remote-model-id">{rm.id}</span>
                                                        {rm.owned_by && <span className="remote-model-owner">{rm.owned_by}</span>}
                                                    </div>
                                                    <button onClick={() => handleImportModel(rm.id)}
                                                        disabled={exists}
                                                        className={`settings-btn settings-btn-small ${exists ? 'disabled' : ''}`}>
                                                        {exists ? '已添加' : '+ 导入'}
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* New Model Adder */}
                            <div className="model-adder-container" style={{ 
                                padding: '16px', 
                                background: 'var(--background-secondary)', 
                                borderRadius: 12, 
                                border: '1px dashed var(--border-primary)',
                                marginBottom: 20 
                            }}>
                                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-tertiary)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                                    <i className="bi bi-plus-circle" style={{ marginRight: 6 }} /> 手动添加模型 (如: LongCat)
                                </div>
                                <div className="model-adder" style={{ display: 'flex', gap: 8 }}>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ fontSize: 10, marginBottom: 4, color: 'var(--text-secondary)' }}>模型 ID (API 官方名称)</div>
                                        <input type="text" value={newModelId} onChange={(e) => setNewModelId(e.target.value)}
                                            placeholder="如: longcat-70b" className="settings-input" style={{ width: '100%' }} />
                                    </div>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ fontSize: 10, marginBottom: 4, color: 'var(--text-secondary)' }}>显示名称 (UI 显示用)</div>
                                        <input type="text" value={newModelName} onChange={(e) => setNewModelName(e.target.value)}
                                            placeholder="如: 龙猫 70B" className="settings-input" style={{ width: '100%' }} />
                                    </div>
                                    <button 
                                        onClick={handleAddModel} 
                                        className="add-model-btn" 
                                        disabled={!newModelId}
                                        style={{ 
                                            alignSelf: 'flex-end',
                                            height: 32, 
                                            padding: '0 12px', 
                                            background: '#10b981', 
                                            color: '#fff', 
                                            border: 'none', 
                                            borderRadius: 6, 
                                            fontWeight: 600, 
                                            cursor: 'pointer',
                                            opacity: newModelId ? 1 : 0.5
                                        }}
                                    >
                                        <i className="bi bi-plus" />
                                    </button>
                                </div>
                            </div>

                            <div className="models-list">
                                {filteredGroups.map(({ group, models }) => (
                                    <div key={group} className="models-group">
                                        <div className="models-group-header" onClick={() => toggleGroup(group)}
                                            style={{ cursor: 'pointer' }}>
                                            <i className={`bi ${collapsedGroups.has(group) ? 'bi-chevron-right' : 'bi-chevron-down'}`}
                                                style={{ fontSize: '0.7rem', marginRight: '4px' }} />
                                            <span>{group}</span>
                                            <span className="models-group-count">{models.length}</span>
                                        </div>
                                        {!collapsedGroups.has(group) && models.map((m) => {
                                            const badge = typeBadges[m.type];
                                            const isEnabled = m.enabled !== false; // default true
                                            return (
                                                <div key={m.id} className={`model-item ${!isEnabled ? 'disabled' : ''}`}>
                                                    <div className="model-item-info">
                                                        <span className="model-item-name">{m.name}</span>
                                                        <span className="model-item-id">{m.id}</span>
                                                    </div>
                                                    <div className="model-item-right">
                                                        <div className="model-item-tags">
                                                            {m.free && <Badge text="免费" color="#10b981" />}
                                                            {badge && <Badge text={badge.label} color={badge.color} />}
                                                        </div>
                                                        <ToggleSwitch
                                                            checked={isEnabled}
                                                            onChange={() => toggleModelEnabled(selected.id, m.id)}
                                                        />
                                                        <button onClick={() => removeModel(selected.id, m.id)} className="model-delete-btn">
                                                            <i className="bi bi-x" />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ))}
                                {filteredGroups.length === 0 && (
                                    <div className="models-empty">暂无模型</div>
                                )}
                            </div>
                        </div>

                        {/* Danger Zone */}
                        <div className="provider-danger-zone">
                            <button onClick={() => { removeProvider(selected.id); setSelectedId(providers[0]?.id || ''); }}
                                className="settings-danger-btn">
                                <i className="bi bi-trash3" /> 删除此服务商
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {showPresets && (
                <div className="add-platform-overlay" onClick={() => setShowPresets(false)}>
                    <div className="add-platform-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="add-platform-header">
                            <h3>添加提供商</h3>
                            <button className="add-platform-close" onClick={() => setShowPresets(false)} title="关闭">
                                <i className="bi bi-x-lg" />
                            </button>
                        </div>
                        <div className="add-platform-subtitle">选择平台类型或使用自定义兼容格式</div>
                        <div className="add-platform-list">
                            {providerPresets.map((preset) => (
                                <button key={preset.id} className="preset-item" onClick={() => handleAddPreset(preset)}>
                                    <span className="preset-item-icon">{preset.icon}</span>
                                    <span className="preset-item-main">
                                        <span className="preset-item-title">{preset.name}</span>
                                        <span className="preset-item-desc">{preset.desc}</span>
                                    </span>
                                    <span className="preset-item-meta">{preset.protocol}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

/* ==================== Default Models ==================== */
function DefaultModelsTab() {
    const { defaultModels, setDefaultModel, providers } = useSettingsStore();

    // Build available models from enabled providers
    const enabledProviders = providers.filter((p) => p.enabled && p.apiKey);
    const chatModels = enabledProviders.flatMap((p) =>
        p.models.filter(m => (m.type === 'chat' || m.type === 'code') && m.enabled !== false).map(m => ({ provider: p, model: m }))
    );
    const embeddingModels = enabledProviders.flatMap((p) =>
        p.models.filter(m => m.type === 'embedding' && m.enabled !== false).map(m => ({ provider: p, model: m }))
    );
    const imageModels = enabledProviders.flatMap((p) =>
        p.models.filter(m => m.type === 'image' && m.enabled !== false).map(m => ({ provider: p, model: m }))
    );

    const modelTypes = [
        { key: 'chat' as const, label: '默认助手模型', icon: 'bi-chat-dots', color: 'var(--primary-500)', desc: '创建新对话时使用的默认模型', models: chatModels },
        { key: 'search' as const, label: '快速模型', icon: 'bi-lightning', color: '#06b6d4', desc: '执行快速任务（搜索摘要等）时使用的模型', models: chatModels },
        { key: 'translate' as const, label: '翻译模型', icon: 'bi-translate', color: '#f59e0b', desc: '翻译服务使用的模型', models: chatModels },
        { key: 'embedding' as const, label: '向量化模型', icon: 'bi-diagram-3', color: '#8b5cf6', desc: '知识库文档向量化 Embedding 模型', models: embeddingModels },
        { key: 'image' as const, label: '生图模型', icon: 'bi-palette', color: '#ec4899', desc: '图像生成使用的模型', models: imageModels },
    ];

    return (
        <div className="settings-panel">
            <div className="settings-panel-inner">
                {enabledProviders.length === 0 && (
                    <div className="settings-empty-notice">
                        <i className="bi bi-exclamation-triangle" />
                        <p>请先在「模型服务」中启用至少一个服务商并填入 API 密钥</p>
                    </div>
                )}
                {modelTypes.map((mt) => (
                    <section key={mt.key} className="default-model-section">
                        <div className="default-model-header">
                            <i className={`bi ${mt.icon}`} style={{ color: mt.color }} />
                            <h3>{mt.label}</h3>
                        </div>
                        <div className="default-model-card">
                            <select value={defaultModels[mt.key]}
                                onChange={(e) => setDefaultModel(mt.key, e.target.value)}
                                className="settings-select">
                                <option value="">选择模型...</option>
                                {mt.models.map(({ provider: p, model: m }) => (
                                    <option key={`${p.id}/${m.id}`} value={m.id}>
                                        {m.name} | {p.name}
                                    </option>
                                ))}
                            </select>
                            <p className="settings-hint">{mt.desc}</p>
                        </div>
                    </section>
                ))}
            </div>
        </div>
    );
}

/* ==================== General ==================== */
function GeneralTab() {
    const { temperature, setTemperature, maxTokens, setMaxTokens, contextWindow, setContextWindow } = useSettingsStore();
    return (
        <div className="settings-panel">
            <div className="settings-panel-inner">
                <section className="settings-section">
                    <div className="settings-section-header">
                        <i className="bi bi-chat-left-text" style={{ color: 'var(--primary-500)' }} />
                        <h3>对话管理</h3>
                    </div>
                    <div className="settings-card">
                        <div className="settings-field">
                            <div className="settings-field-row">
                                <label className="settings-label">默认温度</label>
                                <span className="settings-value-badge">{temperature}</span>
                            </div>
                            <input type="range" min="0" max="2" step="0.1" value={temperature}
                                onChange={(e) => setTemperature(parseFloat(e.target.value))}
                                className="settings-range" />
                        </div>
                        <div className="settings-grid-2">
                            <div className="settings-field">
                                <label className="settings-label">最大 Token 数</label>
                                <select value={maxTokens} onChange={(e) => setMaxTokens(Number(e.target.value))}
                                    className="settings-select">
                                    {[1024, 2048, 4096, 8192, 16384].map((v) => <option key={v} value={v}>{v}</option>)}
                                </select>
                            </div>
                            <div className="settings-field">
                                <label className="settings-label">上下文窗口</label>
                                <select value={contextWindow} onChange={(e) => setContextWindow(e.target.value)}
                                    className="settings-select">
                                    <option value="10">最近 10 条消息</option>
                                    <option value="20">最近 20 条消息</option>
                                    <option value="50">最近 50 条消息</option>
                                    <option value="all">完整历史</option>
                                </select>
                            </div>
                        </div>
                    </div>
                </section>

                <section className="settings-section">
                    <div className="settings-section-header">
                        <i className="bi bi-download" style={{ color: '#3b82f6' }} />
                        <h3>导出与隐私</h3>
                    </div>
                    <div className="settings-card">
                        <div className="settings-action-grid">
                            <button className="settings-action-card">
                                <i className="bi bi-download" style={{ color: '#3b82f6' }} />
                                <div>
                                    <div className="settings-action-title">导出对话记录</div>
                                    <div className="settings-action-desc">将所有对话导出为 Markdown 文件</div>
                                </div>
                            </button>
                            <button className="settings-action-card danger">
                                <i className="bi bi-trash3" style={{ color: '#ef4444' }} />
                                <div>
                                    <div className="settings-action-title" style={{ color: '#ef4444' }}>清除所有数据</div>
                                    <div className="settings-action-desc">永久删除所有本地会话数据</div>
                                </div>
                            </button>
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
}

/* ==================== MCP ==================== */
function McpTab() {
    const { mcpServers, addMcpServer, removeMcpServer } = useSettingsStore();
    return (
        <div className="settings-panel">
            <div className="settings-panel-inner">
                <section className="settings-section">
                    <div className="settings-section-header">
                        <i className="bi bi-plug" style={{ color: '#06b6d4' }} />
                        <h3>MCP 工具服务器</h3>
                        <Badge text="SSE" color="#06b6d4" />
                    </div>
                    <p className="settings-hint">配置 MCP 服务器，为大模型提供外部工具能力。</p>

                    <div className="settings-list">
                        {mcpServers.map((s) => (
                            <div key={s.id} className="settings-list-item">
                                <div>
                                    <div className="settings-list-name">{s.name}</div>
                                    <div className="settings-list-meta">{s.url}</div>
                                </div>
                                <button onClick={() => removeMcpServer(s.id)} className="settings-list-delete">
                                    <i className="bi bi-trash3" />
                                </button>
                            </div>
                        ))}
                        <button onClick={() => addMcpServer({ id: crypto.randomUUID(), name: 'New MCP', url: '', type: 'sse', enabled: true })}
                            className="settings-list-add">
                            <i className="bi bi-plus-circle" /> 添加 MCP 服务器
                        </button>
                    </div>
                </section>
            </div>
        </div>
    );
}

/* ==================== Web Search ==================== */
function WebSearchTab() {
    const { searchEngines, updateSearchEngine, searchResultCount, setSearchResultCount } = useSettingsStore();
    const [selectedId, setSelectedId] = useState<string>(searchEngines[0]?.id || '');
    const [showKey, setShowKey] = useState(false);

    const apiServices = searchEngines.filter(e => e.type === 'api');

    const selected = searchEngines.find(e => e.id === selectedId);

    return (
        <div className="model-services-layout">
            {/* Search Engine List */}
            <div className="provider-list">
                <div className="provider-list-header"><span className="provider-list-title">网络搜索</span></div>

                {apiServices.length > 0 && (
                    <>
                        <div className="provider-list-section">API 服务商</div>
                        {apiServices.map((e) => (
                            <button key={e.id} onClick={() => { setSelectedId(e.id); setShowKey(false); }}
                                className={`provider-item ${selectedId === e.id ? 'active' : ''}`}>
                                <span className="provider-icon" style={{ color: e.color }}>{e.icon}</span>
                                <span className="provider-name">{e.name}</span>
                                {e.enabled && e.apiKey && <span className="provider-on-badge">ON</span>}
                                {!e.enabled && <span className="provider-off-badge">OFF</span>}
                            </button>
                        ))}
                    </>
                )}


            </div>

            {/* Search Engine Detail */}
            {selected && (
                <div className="provider-detail">
                    <div className="provider-detail-header">
                        <div className="provider-detail-title">
                            <span className="provider-icon-lg" style={{ color: selected.color }}>{selected.icon}</span>
                            <h3>{selected.name}</h3>
                        </div>
                        {selected.type === 'api' && (
                            <ToggleSwitch checked={selected.enabled} onChange={() => updateSearchEngine(selected.id, { enabled: !selected.enabled })} />
                        )}

                    </div>

                    {selected.type === 'api' && (
                        <>
                            <div className="settings-field">
                                <label className="settings-label">API 密钥</label>
                                <div className="settings-input-row">
                                    <input type={showKey ? 'text' : 'password'} value={selected.apiKey}
                                        onChange={(e) => updateSearchEngine(selected.id, { apiKey: e.target.value })}
                                        placeholder="输入 API 密钥..."
                                        className="settings-input" />
                                    <button onClick={() => setShowKey(!showKey)} className="settings-input-btn">
                                        <i className={`bi ${showKey ? 'bi-eye-slash' : 'bi-eye'}`} />
                                    </button>
                                </div>
                            </div>
                            <SettingsInput label="API 地址"
                                value={selected.baseUrl}
                                onChange={(v) => updateSearchEngine(selected.id, { baseUrl: v })}
                                placeholder="https://api.example.com" />

                            {/* Connection Test Section */}
                            <div className="settings-field mt-4 pt-4 border-t border-[var(--border-color)]">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h4 className="text-sm font-medium text-[var(--text-primary)] mb-1">连通性测试</h4>
                                        <p className="text-xs text-[var(--text-tertiary)]">发起真实的 API 请求以验证密钥是否有效</p>
                                    </div>
                                    <button
                                        onClick={async () => {
                                            if (!selected.apiKey) {
                                                useAppStore.getState().addNotification({ type: 'warning', title: '缺少密钥', message: '请先输入 API 密钥' });
                                                return;
                                            }

                                            // Update status in local state
                                            const setTestStatus = (status: 'testing' | 'success' | 'error', msg: string) => {
                                                const el = document.getElementById(`test-status-${selected.id}`);
                                                if (el) {
                                                    el.className = `text-xs mt-2 ${status === 'success' ? 'text-green-500' : status === 'error' ? 'text-red-500' : 'text-blue-500'}`;
                                                    el.innerHTML = status === 'testing'
                                                        ? `<i class="bi bi-arrow-repeat animate-spin mr-1"></i>${msg}`
                                                        : `<i class="bi ${status === 'success' ? 'bi-check-circle' : 'bi-x-circle'} mr-1"></i>${msg}`;
                                                }
                                            };

                                            setTestStatus('testing', '正在连接...');
                                            const startTime = Date.now();

                                            try {
                                                let res;
                                                const query = 'test';

                                                if (selected.id === 'tavily' || selected.baseUrl.includes('tavily')) {
                                                    const url = (selected.baseUrl || 'https://api.tavily.com').replace(/\/+$/, '') + '/search';
                                                    res = await fetch(url, {
                                                        method: 'POST',
                                                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${selected.apiKey}` },
                                                        body: JSON.stringify({ query, max_results: 1, search_depth: 'basic', include_answer: false }),
                                                    });
                                                } else if (selected.id === 'brave' || selected.baseUrl.includes('brave')) {
                                                    const url = (selected.baseUrl || 'https://api.search.brave.com/res/v1/web/search').replace(/\/+$/, '');
                                                    res = await fetch(`${url}?q=${encodeURIComponent(query)}&count=1`, {
                                                        method: 'GET',
                                                        headers: { 'X-Subscription-Token': selected.apiKey, 'Accept': 'application/json' },
                                                    });
                                                } else if (selected.id === 'perplexity' || selected.baseUrl.includes('perplexity')) {
                                                    const url = (selected.baseUrl || 'https://api.perplexity.ai').replace(/\/+$/, '') + '/chat/completions';
                                                    res = await fetch(url, {
                                                        method: 'POST',
                                                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${selected.apiKey}` },
                                                        body: JSON.stringify({
                                                            model: 'sonar',
                                                            messages: [{ role: 'user', content: query }],
                                                        }),
                                                    });
                                                } else {
                                                    throw new Error('不支持的搜索引擎测试');
                                                }

                                                if (!res.ok) {
                                                    const errBody = await res.text().catch(() => '');
                                                    throw new Error(`HTTP ${res.status}: ${errBody.slice(0, 100)}`);
                                                }

                                                const elapsed = Date.now() - startTime;
                                                setTestStatus('success', `连接成功！耗时: ${elapsed}ms`);
                                                // Save successfully tested settings
                                                useSettingsStore.getState().saveAll();
                                                useAppStore.getState().addNotification({ type: 'success', title: '验证成功', message: 'API 密钥有效并已自动保存' });
                                                setTimeout(() => {
                                                    const el = document.getElementById(`test-status-${selected.id}`);
                                                    if (el) el.innerHTML = '';
                                                }, 3000);
                                            } catch (err) {
                                                setTestStatus('error', `连接失败: ${err instanceof Error ? err.message : String(err)}`);
                                            }
                                        }}
                                        className="px-3 py-1.5 text-xs font-medium bg-[var(--surface-color)] border border-[var(--border-color)] text-[var(--text-secondary)] rounded hover:bg-[var(--primary-500)] hover:text-white hover:border-[var(--primary-500)] transition-colors"
                                    >
                                        测试连通性
                                    </button>
                                </div>
                                <div id={`test-status-${selected.id}`} className="empty:hidden"></div>
                            </div>
                        </>
                    )}

                    <div className="settings-field mt-6">
                        <div className="settings-field-row">
                            <label className="settings-label">搜索结果数量</label>
                            <span className="settings-value-badge">{searchResultCount}</span>
                        </div>
                        <input type="range" min="1" max="10" value={searchResultCount}
                            onChange={(e) => setSearchResultCount(Number(e.target.value))}
                            className="settings-range" />
                    </div>
                </div>
            )}
        </div>
    );
}

/* ==================== Doc Processing ==================== */
function DocProcessingTab() {
    const { docServices, updateDocService } = useSettingsStore();
    const ocrServices = docServices.filter((s) => s.type === 'ocr');
    const pdfServices = docServices.filter((s) => s.type === 'pdf');

    return (
        <div className="settings-panel">
            <div className="settings-panel-inner">
                <section className="settings-section">
                    <div className="settings-section-header">
                        <i className="bi bi-eye" style={{ color: '#10b981' }} />
                        <h3>OCR 服务</h3>
                    </div>
                    <div className="settings-card">
                        <div className="settings-field">
                            <label className="settings-label">OCR 服务提供商</label>
                            <select className="settings-select"
                                defaultValue={ocrServices.find(s => s.isDefault)?.id || ocrServices[0]?.id}
                                onChange={(e) => {
                                    const id = e.target.value;
                                    ocrServices.forEach(s => updateDocService(s.id, { isDefault: s.id === id }));
                                }}>
                                {ocrServices.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </div>
                        {ocrServices.map(s => s.id === 'paddleocr' && (
                            <div key={s.id} className="mt-4 pt-4 border-t border-[var(--border-color)]">
                                <div className="settings-section-header">
                                    <span>🅿️</span>
                                    <h4>PaddleOCR (Cloud)</h4>
                                </div>
                                <SettingsInput
                                    label="API 密钥 (Token)"
                                    type="password"
                                    value={s.apiKey}
                                    onChange={(v) => updateDocService(s.id, { apiKey: v })}
                                    placeholder="输入 PaddleOCR API Token..."
                                />
                                <SettingsInput
                                    label="API 地址 (Endpoint)"
                                    value={s.baseUrl}
                                    onChange={(v) => updateDocService(s.id, { baseUrl: v })}
                                    placeholder="https://aistudio.baidu.com/serving/api/v1/ocr"
                                    hint="已预设百度官方地址，一般无需修改"
                                />
                            </div>
                        ))}
                    </div>
                </section>

                <section className="settings-section">
                    <div className="settings-section-header">
                        <i className="bi bi-file-earmark-pdf" style={{ color: '#ef4444' }} />
                        <h3>文档解析 (MinerU)</h3>
                    </div>
                    <div className="settings-card">
                        <div className="settings-field">
                            <label className="settings-label">解析引擎</label>
                            <select className="settings-select"
                                defaultValue={pdfServices.find(s => s.isDefault)?.id || pdfServices[0]?.id}
                                onChange={(e) => {
                                    const id = e.target.value;
                                    pdfServices.forEach(s => updateDocService(s.id, { isDefault: s.id === id }));
                                }}>
                                {pdfServices.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </div>
                        {pdfServices.map(s => s.id === 'mineru' && (
                            <div key={s.id} className="mt-4 pt-4 border-t border-[var(--border-color)]">
                                <div className="settings-section-header">
                                    <span>⛏️</span>
                                    <h4>MinerU (MagicPDF)</h4>
                                    <a href="https://mineru.net" target="_blank" rel="noreferrer" className="provider-external-link">
                                        <i className="bi bi-box-arrow-up-right" />
                                    </a>
                                </div>
                                <SettingsInput
                                    label="API 密钥"
                                    type="password"
                                    value={s.apiKey}
                                    onChange={(v) => updateDocService(s.id, { apiKey: v })}
                                    placeholder="输入 MinerU API 密钥..."
                                />
                                <SettingsInput
                                    label="API 地址"
                                    value={s.baseUrl}
                                    onChange={(v) => updateDocService(s.id, { baseUrl: v })}
                                    placeholder="https://mineru.net"
                                    hint="已预设官方地址，一般无需修改"
                                />
                            </div>
                        ))}
                    </div>
                </section>
            </div>
        </div>
    );
}

/* ==================== Appearance ==================== */
function AppearanceTab() {
    const { theme, setTheme } = useAppStore();
    const themes: { id: ThemeId; label: string; gradient: string; dots: string[] }[] = [
        { id: 'science-dark', label: '科研深蓝', gradient: 'from-blue-500/10 to-indigo-500/10', dots: ['bg-blue-500', 'bg-indigo-500', 'bg-slate-600'] },
        { id: 'nature-dark', label: '森林回响', gradient: 'from-emerald-500/10 to-green-500/5', dots: ['bg-emerald-500', 'bg-green-600', 'bg-slate-600'] },
        { id: 'warm-light', label: '日光暖阳', gradient: 'from-amber-100/50 to-orange-100/30', dots: ['bg-amber-500', 'bg-orange-400', 'bg-stone-300'] },
    ];

    return (
        <div className="settings-panel">
            <div className="settings-panel-inner">
                <section className="settings-section">
                    <div className="settings-section-header">
                        <i className="bi bi-palette" style={{ color: 'var(--primary-500)' }} />
                        <h3>界面主题</h3>
                    </div>
                    <p className="settings-hint">选择配色方案和视觉风格。</p>
                    <div className="theme-grid">
                        {themes.map((t) => (
                            <div key={t.id} onClick={() => setTheme(t.id)}
                                className={`theme-card ${theme === t.id ? 'active' : ''}`}>
                                <div className="theme-preview"
                                    style={{ background: t.id === 'warm-light' ? '#fefdf8' : 'var(--background-secondary)' }}>
                                    <div className={`absolute inset-0 bg-gradient-to-br ${t.gradient}`} />
                                    <div className="theme-dots">
                                        {t.dots.map((d, i) => <span key={i} className={`theme-dot ${d}`} />)}
                                    </div>
                                </div>
                                <div className="theme-label">
                                    <span>{t.label}</span>
                                    {theme === t.id && <i className="bi bi-check-circle-fill" style={{ color: 'var(--primary-500)' }} />}
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            </div>
        </div>
    );
}

/* ==================== Academic Search ==================== */
function AcademicSearchTab() {
    const {
        academicEngines,
        updateAcademicEngine,
        toggleAcademicEngineEnabled,
        academicResultCount,
        setAcademicResultCount,
        oaPreferred,
        setOaPreferred,
        citationFormat,
        setCitationFormat,
    } = useSettingsStore();
    const { addNotification } = useAppStore();
    const [selectedId, setSelectedId] = useState<string>(academicEngines[0]?.id || '');
    const [showKey, setShowKey] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

    const selected = academicEngines.find(e => e.id === selectedId);

    const handleTest = async () => {
        if (!selected) return;

        if (selected.requiresKey && !selected.apiKey) {
            addNotification({ type: 'warning', title: '缺少密钥', message: '请先输入 API Key 或 Email' });
            return;
        }

        setTesting(true);
        setTestResult(null);

        try {
            const { testSearchConnection } = await import('../../services/searchService');
            const result = await testSearchConnection(selected.id, selected.apiKey, selected.baseUrl);

            if (result.ok) {
                setTestResult({
                    ok: true,
                    msg: `连接成功 ✓ ${result.latencyMs ? `延迟 ${result.latencyMs}ms` : ''}`,
                });
            } else {
                setTestResult({
                    ok: false,
                    msg: result.error || '连接失败',
                });
            }
        } catch (err) {
            setTestResult({
                ok: false,
                msg: `测试失败: ${err instanceof Error ? err.message : String(err)}`,
            });
        }
        setTesting(false);
    };

    return (
        <div className="model-services-layout">
            {/* Academic Engine List */}
            <div className="provider-list">
                <div className="provider-list-header">
                    <span className="provider-list-title">学术数据库</span>
                </div>
                <div className="provider-list">
                    {academicEngines.map((e) => (
                        <button
                            key={e.id}
                            onClick={() => { setSelectedId(e.id); setShowKey(false); setTestResult(null); }}
                            className={`provider-item ${selectedId === e.id ? 'active' : ''}`}
                        >
                            <span className="provider-icon" style={{ color: e.color }}>{e.icon}</span>
                            <span className="provider-name">{e.name}</span>
                            {e.enabled && e.apiKey && <span className="provider-on-badge">ON</span>}
                            {!e.enabled && <span className="provider-off-badge">OFF</span>}
                        </button>
                    ))}
                </div>
            </div>

            {/* Academic Engine Detail */}
            {selected && (
                <div className="provider-detail">
                    <div className="provider-detail-header">
                        <div className="provider-detail-title">
                            <span className="provider-icon-lg" style={{ color: selected.color }}>{selected.icon}</span>
                            <h3>{selected.name}</h3>
                            {selected.apiKeyLink && (
                                <a href={selected.apiKeyLink} target="_blank" rel="noreferrer"
                                    className="provider-external-link" title="获取密钥">
                                    <i className="bi bi-box-arrow-up-right" />
                                </a>
                            )}
                        </div>
                        <ToggleSwitch
                            checked={selected.enabled}
                            onChange={() => toggleAcademicEngineEnabled(selected.id)}
                        />
                    </div>

                    {selected.description && (
                        <p className="text-sm text-[var(--text-secondary)] mb-4">{selected.description}</p>
                    )}

                    {/* API Key / Email Input */}
                    <div className="settings-field">
                        <label className="settings-label">
                            {selected.requiresKey ? 'API 密钥' : 'Email 地址'}
                            {!selected.requiresKey && <span className="text-xs text-[var(--text-tertiary)] ml-2">(用于进入 polite pool)</span>}
                        </label>
                        <div className="settings-input-row">
                            <input
                                type={showKey ? 'text' : 'password'}
                                value={selected.apiKey}
                                onChange={(e) => updateAcademicEngine(selected.id, { apiKey: e.target.value })}
                                placeholder={selected.requiresKey ? '输入 API 密钥...' : '输入你的 Email...'}
                                className="settings-input"
                            />
                            <button onClick={() => setShowKey(!showKey)} className="settings-input-btn">
                                <i className={`bi ${showKey ? 'bi-eye-slash' : 'bi-eye'}`} />
                            </button>
                            <button
                                onClick={handleTest}
                                disabled={testing}
                                className="settings-test-btn"
                            >
                                {testing ? <i className="bi bi-arrow-repeat spin" /> : '测试'}
                            </button>
                        </div>
                        {selected.apiKeyLink && (
                            <div className="settings-hint-row">
                                <a href={selected.apiKeyLink} target="_blank" rel="noreferrer" className="settings-link">
                                    点击获取 {selected.requiresKey ? 'API Key' : '使用说明'} →
                                </a>
                            </div>
                        )}
                        {testResult && (
                            <div className={`settings-test-result ${testResult.ok ? 'success' : 'error'}`}>
                                {testResult.msg}
                            </div>
                        )}
                    </div>

                    {/* API URL */}
                    <SettingsInput
                        label="API 地址"
                        value={selected.baseUrl}
                        onChange={(v) => updateAcademicEngine(selected.id, { baseUrl: v })}
                        placeholder="https://api.example.com"
                        hint="通常无需修改"
                    />

                    {/* Search Preferences Section */}
                    <div className="settings-section-divider" />
                    <h4 className="settings-section-title">搜索偏好</h4>

                    {/* Result Count Slider */}
                    <div className="settings-field">
                        <label className="settings-label">
                            结果数量
                            <span className="settings-label-value">{academicResultCount} 篇</span>
                        </label>
                        <input
                            type="range"
                            min="5"
                            max="50"
                            step="5"
                            value={academicResultCount}
                            onChange={(e) => setAcademicResultCount(Number(e.target.value))}
                            className="settings-slider"
                        />
                        <div className="settings-slider-labels">
                            <span>5</span>
                            <span>50</span>
                        </div>
                    </div>

                    {/* OA Preferred Toggle */}
                    <div className="settings-field">
                        <div className="settings-toggle-row">
                            <div>
                                <label className="settings-label">优先显示开放获取 (OA) 全文</label>
                                <p className="settings-hint">优先返回可免费下载的论文</p>
                            </div>
                            <ToggleSwitch checked={oaPreferred} onChange={setOaPreferred} />
                        </div>
                    </div>

                    {/* Citation Format Selector */}
                    <div className="settings-field">
                        <label className="settings-label">引用格式</label>
                        <div className="settings-radio-group">
                            {[
                                { value: 'bibtex', label: 'BibTeX', desc: '适用于 LaTeX' },
                                { value: 'apa', label: 'APA', desc: '美国心理学会' },
                                { value: 'mla', label: 'MLA', desc: '现代语言协会' },
                                { value: 'gb7714', label: 'GB/T 7714', desc: '中国国家标准' },
                            ].map((format) => (
                                <button
                                    key={format.value}
                                    onClick={() => setCitationFormat(format.value as typeof citationFormat)}
                                    className={`settings-radio-btn ${citationFormat === format.value ? 'active' : ''}`}
                                >
                                    <div className="settings-radio-circle">
                                        {citationFormat === format.value && <div className="settings-radio-dot" />}
                                    </div>
                                    <div className="settings-radio-label">
                                        <span className="settings-radio-title">{format.label}</span>
                                        <span className="settings-radio-desc">{format.desc}</span>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

/* ==================== About ==================== */
function AboutTab() {
    return (
        <div className="settings-panel">
            <div className="settings-panel-inner">
                <div className="about-header">
                    <div className="about-icon">
                        <i className="bi bi-shield-shaded" />
                    </div>
                    <h2 className="about-title">ASchenmo Academic</h2>
                    <p className="about-version">版本 0.1.0-alpha（研究版）</p>
                </div>
                <div className="settings-card">
                    <div className="settings-grid-2">
                        <div>
                            <h4 className="settings-label">运行环境</h4>
                            <div className="about-info-list">
                                {[['框架', 'Tauri 2.0'], ['后端', 'Rust 1.93'], ['前端', 'React 19 + TailwindCSS']].map(([k, v]) => (
                                    <div key={k} className="about-info-row">
                                        <span>{k}</span>
                                        <span className="about-info-value">{v}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div>
                            <h4 className="settings-label">许可协议</h4>
                            <p className="about-license">仅供个人探索和学术研究使用。版权归 ASchenmo Academic 团队所有。</p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
