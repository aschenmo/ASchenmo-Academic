/**
 * NotificationToast — Toast notification with theme-aware styling.
 */
import type { Notification } from '../../stores/useAppStore';

const typeStyles: Record<string, { bg: string; icon: string }> = {
    success: { bg: 'rgba(16,185,129,0.9)', icon: 'bi-check-circle-fill' },
    error: { bg: 'rgba(239,68,68,0.9)', icon: 'bi-exclamation-circle-fill' },
    warning: { bg: 'rgba(245,158,11,0.9)', icon: 'bi-exclamation-triangle-fill' },
    info: { bg: 'rgba(59,130,246,0.9)', icon: 'bi-info-circle-fill' },
};

export default function NotificationToast({ notification, onClose }: { notification: Notification; onClose: () => void }) {
    const style = typeStyles[notification.type] || typeStyles.info;

    return (
        <div className="px-4 py-3 rounded-xl shadow-2xl text-white text-sm flex items-center gap-3 backdrop-blur-lg min-w-[280px]"
            style={{ background: style.bg }}>
            <i className={`bi ${style.icon}`}></i>
            <div className="flex-1">
                <div className="font-bold text-xs">{notification.title}</div>
                {notification.message && <div className="text-[11px] opacity-80 mt-0.5">{notification.message}</div>}
            </div>
            <button onClick={onClose} className="text-white/60 hover:text-white transition-colors cursor-pointer">
                <i className="bi bi-x-lg"></i>
            </button>
        </div>
    );
}
