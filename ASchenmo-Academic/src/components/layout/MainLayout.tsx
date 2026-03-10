/**
 * MainLayout — App shell with sidebar + dynamic module content + notification toasts.
 */

import Sidebar from './Sidebar';
import NotificationToast from '../ui/NotificationToast';
import ErrorBoundary from '../ui/ErrorBoundary';
import { useAppStore, type ModuleId } from '../../stores/useAppStore';
import { useEffect, lazy, Suspense } from 'react';
import { useSettingsStore } from '../../stores/useSettingsStore';

// Lazy-load all feature modules
const ChatView = lazy(() => import('../../features/chat/ChatView'));
const KBView = lazy(() => import('../../features/kb/KBView'));
const SciPlotView = lazy(() => import('../../features/sciplot/SciPlotView'));
const ImageGenView = lazy(() => import('../../features/image/ImageGenView'));
const BioDiagramView = lazy(() => import('../../features/biodiagram/BioDiagramView'));
const KnowledgeGraphView = lazy(() => import('../../features/knowledgegraph/KnowledgeGraphView'));
const ReviewView = lazy(() => import('../../features/review/ReviewView'));
const OrchestratorView = lazy(() => import('../../features/orchestrator/OrchestratorView'));
const SettingsView = lazy(() => import('../../features/settings/SettingsView'));
const ModulePlaceholder = lazy(() => import('../../features/shared/ModulePlaceholder'));

const moduleComponents: Record<ModuleId, React.LazyExoticComponent<React.ComponentType>> = {
    chat: ChatView,
    knowledgebase: KBView,
    sciplot: SciPlotView,
    image: ImageGenView,
    biodiagram: BioDiagramView,
    knowledgegraph: KnowledgeGraphView,
    review: ReviewView,
    orchestrator: OrchestratorView,
    settings: SettingsView,
};

function LoadingFallback() {
    return (
        <div className="flex items-center justify-center h-full" style={{ background: 'var(--background-primary)' }}>
            <div className="flex flex-col items-center gap-4">
                <div className="w-8 h-8 rounded-full animate-spin" style={{ border: '2px solid var(--border-primary)', borderTopColor: 'var(--primary-500)' }} />
                <span className="text-xs font-medium" style={{ color: 'var(--text-tertiary)' }}>加载中...</span>
            </div>
        </div>
    );
}

export default function MainLayout() {
    const { activeModule, theme, loadAppConfig, notifications, removeNotification } = useAppStore();
    const { loadAll: loadSettings } = useSettingsStore();

    useEffect(() => {
        // Apply theme
        document.documentElement.setAttribute('data-theme', theme);
        // Load app config from Rust IPC
        loadAppConfig();
        // Load settings from SQLite/localStorage
        loadSettings();
    }, []);

    const ModuleContent = moduleComponents[activeModule] || ModulePlaceholder;

    return (
        <div className="flex h-screen w-screen overflow-hidden" style={{ background: 'var(--color-bg)' }}>
            <Sidebar />
            <main className="flex-1 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto">
                    <ErrorBoundary label="模块" resetOnRetry>
                        <Suspense fallback={<LoadingFallback />}>
                            <ModuleContent />
                        </Suspense>
                    </ErrorBoundary>
                </div>
            </main>

            {/* Toast notifications */}
            {notifications.length > 0 && (
                <div className="fixed top-4 right-4 z-50 flex flex-col gap-2">
                    {notifications.map((n) => (
                        <NotificationToast key={n.id} notification={n} onClose={() => removeNotification(n.id)} />
                    ))}
                </div>
            )}
        </div>
    );
}
