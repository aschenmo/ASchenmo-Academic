/**
 * useAppStore — Global state: 3-theme system, sidebar, notifications.
 * Persists settings to localStorage.
 */
import { create } from 'zustand';
import { ipcInvoke } from '../services/tauri-client';

export type ThemeId = 'science-dark' | 'nature-dark' | 'warm-light';

export type ModuleId =
    | 'chat' | 'image' | 'sciplot' | 'knowledgebase'
    | 'biodiagram' | 'knowledgegraph' | 'review' | 'orchestrator' | 'settings';

export interface Notification {
    id: string;
    type: 'info' | 'success' | 'warning' | 'error';
    title: string;
    message?: string;
    duration?: number;
}

export interface AppConfig {
    version: string;
    data_dir: string;
    available_providers: string[];
    available_models: Record<string, string[]>;
    institution_supported: string[];
}

export interface ModuleIntentHint {
    id: string;
    module: ModuleId;
    title: string;
    message?: string;
}

interface AppState {
    theme: ThemeId;
    setTheme: (theme: ThemeId) => void;
    activeModule: ModuleId;
    setActiveModule: (module: ModuleId) => void;
    pendingModuleIntentHint: ModuleIntentHint | null;
    setModuleIntentHint: (module: ModuleId, title: string, message?: string) => void;
    consumeModuleIntentHint: (module: ModuleId) => ModuleIntentHint | null;
    notifications: Notification[];
    addNotification: (n: Omit<Notification, 'id'>) => void;
    removeNotification: (id: string) => void;
    appConfig: AppConfig | null;
    loadAppConfig: () => Promise<void>;
}

const savedTheme = (localStorage.getItem('aa_theme') as ThemeId) || 'science-dark';

export const useAppStore = create<AppState>((set) => ({
    theme: savedTheme,
    setTheme: (theme) => {
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('aa_theme', theme);
        set({ theme });
    },

    activeModule: 'chat',
    setActiveModule: (module) => set({ activeModule: module }),
    pendingModuleIntentHint: null,
    setModuleIntentHint: (module, title, message) => {
        set({
            pendingModuleIntentHint: {
                id: crypto.randomUUID(),
                module,
                title,
                message,
            },
        });
    },
    consumeModuleIntentHint: (module) => {
        let hit: ModuleIntentHint | null = null;
        set((s) => {
            if (s.pendingModuleIntentHint && s.pendingModuleIntentHint.module === module) {
                hit = s.pendingModuleIntentHint;
                return { pendingModuleIntentHint: null };
            }
            return {};
        });
        return hit;
    },

    notifications: [],
    addNotification: (notification) => {
        const id = crypto.randomUUID();
        console.info('[Notification] %s: %s — %s', notification.type, notification.title, notification.message || '');
        set((s) => ({ notifications: [...s.notifications, { ...notification, id }] }));
        const duration = notification.duration ?? 3000;
        if (duration > 0) {
            setTimeout(() => {
                set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) }));
            }, duration);
        }
    },
    removeNotification: (id) =>
        set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),

    appConfig: null,
    loadAppConfig: async () => {
        try {
            const config = await ipcInvoke<AppConfig>('get_app_config');
            set({ appConfig: config });
        } catch (err) {
            console.error('Failed to load app config:', err);
        }
    },
}));
