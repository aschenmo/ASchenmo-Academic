/**
 * ModulePlaceholder — Phase 4-5 module placeholder with premium styling.
 */
export default function ModulePlaceholder({ name, icon, phase }: { name: string; icon: string; phase: number }) {
    return (
        <div className="flex flex-col items-center justify-center h-full p-8 text-center"
            style={{ background: 'var(--background-primary)' }}>
            <div className="w-24 h-24 rounded-3xl flex items-center justify-center mb-8 shadow-2xl"
                style={{ background: 'var(--glass-bg)', border: '1px solid var(--glass-border)' }}>
                <i className={`bi ${icon} text-4xl`} style={{ color: 'var(--primary-500)' }}></i>
            </div>
            <h2 className="text-2xl font-black tracking-tight mb-3" style={{ color: 'var(--text-primary)' }}>{name}</h2>
            <div className="flex items-center gap-2 mb-6">
                <span className="px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest"
                    style={{ background: 'rgba(59,73,146,0.1)', color: 'var(--primary-500)' }}>
                    Phase {phase}
                </span>
                <span className="px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest"
                    style={{ background: 'rgba(245,158,11,0.1)', color: '#f59e0b' }}>
                    开发中
                </span>
            </div>
            <p className="text-sm max-w-md leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                此模块将在 Phase {phase} 阶段实现。当前专注于 Phase 2-3 的核心功能开发。
            </p>
        </div>
    );
}
