import React, { useState } from 'react';
import { openInstitutionLogin, importCookies } from '../../../services/institutionService';
import { type InstitutionConfig } from '../../../types/institution';
import { useAppStore } from '../../../stores/useAppStore';

interface Props {
    visible: boolean;
    onClose: () => void;
    onSuccess: (config: InstitutionConfig) => void;
}

const InstitutionLoginModal: React.FC<Props> = ({ visible, onClose, onSuccess }) => {
    const [loading, setLoading] = useState(false);
    const [cookieText, setCookieText] = useState('');
    const [config, setConfig] = useState<InstitutionConfig | null>(null);
    const { addNotification } = useAppStore();

    const [formData, setFormData] = useState({
        name: '',
        login_url: '',
        database_url: '',
        proxy_prefix: ''
    });

    if (!visible) return null;

    const handleStartLogin = async () => {
        if (!formData.name || !formData.login_url || !formData.database_url) {
            addNotification({ type: 'warning', title: '信息不完整', message: '请填写所有必填字段' });
            return;
        }

        const newConfig: InstitutionConfig = {
            id: crypto.randomUUID(),
            name: formData.name,
            login_url: formData.login_url,
            database_url: formData.database_url,
            proxy_prefix: formData.proxy_prefix || undefined,
        };
        setConfig(newConfig);
        try {
            await openInstitutionLogin(newConfig);
            addNotification({
                type: 'success',
                title: '浏览器已打开',
                message: '请在外部浏览器完成登录后返回此处粘贴 Cookie'
            });
        } catch (err) {
            addNotification({ type: 'error', title: '打开浏览器失败', message: String(err) });
        }
    };

    const handleImport = async () => {
        if (!config || !cookieText.trim()) {
            addNotification({ type: 'error', title: '错误', message: '请粘贴 Netscape Cookie 文本' });
            return;
        }
        setLoading(true);
        try {
            const result = await importCookies(config, cookieText);
            if (result.success) {
                addNotification({ type: 'success', title: '导入成功', message: result.message });
                onSuccess(config);
                onClose();
                setCookieText('');
                setFormData({ name: '', login_url: '', database_url: '', proxy_prefix: '' });
            } else {
                addNotification({ type: 'error', title: '验证失败', message: result.message });
            }
        } catch (err: any) {
            addNotification({ type: 'error', title: '解析失败', message: err.message || '导入失败' });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                <div className="p-6 border-b border-[var(--border-color)] flex items-center justify-between">
                    <h2 className="text-xl font-bold">新增机构登录 (Institutional Auth)</h2>
                    <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-all">
                        <i className="bi bi-x-lg" />
                    </button>
                </div>

                <div className="p-6 overflow-y-auto space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <label className="text-xs font-bold opacity-50 uppercase">机构名称</label>
                            <input
                                className="w-full bg-black/20 border border-[var(--border-color)] rounded-lg p-3 text-sm focus:border-[var(--primary-500)] outline-none"
                                placeholder="清华大学 Elsevier"
                                value={formData.name}
                                onChange={e => setFormData({ ...formData, name: e.target.value })}
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-xs font-bold opacity-50 uppercase">目标数据库网址</label>
                            <input
                                className="w-full bg-black/20 border border-[var(--border-color)] rounded-lg p-3 text-sm focus:border-[var(--primary-500)] outline-none"
                                placeholder="https://www.sciencedirect.com"
                                value={formData.database_url}
                                onChange={e => setFormData({ ...formData, database_url: e.target.value })}
                            />
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold opacity-50 uppercase">机构登录门户网址</label>
                        <input
                            className="w-full bg-black/20 border border-[var(--border-color)] rounded-lg p-3 text-sm focus:border-[var(--primary-500)] outline-none"
                            placeholder="https://lib.tsinghua.edu.cn/elsevier-proxy"
                            value={formData.login_url}
                            onChange={e => setFormData({ ...formData, login_url: e.target.value })}
                        />
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold opacity-50 uppercase">可选 Proxy 前缀 (可选)</label>
                        <input
                            className="w-full bg-black/20 border border-[var(--border-color)] rounded-lg p-3 text-sm focus:border-[var(--primary-500)] outline-none"
                            placeholder="https://tsinghua.proxy.elsevier.com"
                            value={formData.proxy_prefix}
                            onChange={e => setFormData({ ...formData, proxy_prefix: e.target.value })}
                        />
                    </div>

                    <button
                        onClick={handleStartLogin}
                        className="w-full py-3 rounded-xl bg-[var(--primary-500)] text-white font-bold hover:bg-[var(--primary-600)] transition-all flex items-center justify-center gap-2"
                    >
                        <i className="bi bi-browser-chrome" />
                        1. 打开系统浏览器登录 (完全透明/无拦截)
                    </button>

                    {config && (
                        <div className="space-y-3 pt-4 border-t border-white/5 animate-in fade-in slide-in-from-top-2 duration-300">
                            <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl">
                                <p className="text-xs leading-relaxed text-blue-200">
                                    登录成功后，在浏览器按 <strong>F12 → Application → Cookies</strong> → 找到目标域名。
                                    右键导出或手动全选复制 <strong>Netscape</strong> 格式文本到下方：
                                </p>
                            </div>
                            <textarea
                                value={cookieText}
                                onChange={(e) => setCookieText(e.target.value)}
                                placeholder="# Netscape HTTP Cookie File&#10;.example.com	TRUE	/	FALSE	1735689600	session_id	abc123..."
                                className="w-full h-32 bg-black/40 font-mono text-xs border border-[var(--border-color)] rounded-xl p-3 focus:border-[var(--primary-500)] outline-none transition-all resize-none text-emerald-400"
                            />
                            <button
                                onClick={handleImport}
                                disabled={loading || !cookieText.trim()}
                                className="w-full py-3 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-bold hover:bg-emerald-500/30 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                            >
                                {loading ? <i className="bi bi-arrow-repeat spin" /> : <i className="bi bi-shield-check" />}
                                2. 验证并保存到 Stronghold (极速安全)
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default InstitutionLoginModal;
