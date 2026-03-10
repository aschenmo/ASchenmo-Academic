/**
 * Sidebar — Navigation between modules.
 * Collapsible with icon-only mode. Animated with framer-motion.
 */

import { motion } from 'framer-motion';
import {
    MessageSquare,
    BookOpen,
    BarChart3,
    Microscope,
    ImageUp,
    Network,
    FileText,
    Workflow,
    Settings,
    ChevronLeft,
    ChevronRight,
    GraduationCap,
} from 'lucide-react';
import { useAppStore, type ModuleId } from '../../stores/useAppStore';
import { useState } from 'react';

interface NavItem {
    id: ModuleId;
    label: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
    color: string;
}

const navItems: NavItem[] = [
    { id: 'chat', label: '智能对话', icon: MessageSquare, color: 'text-indigo-400' },
    { id: 'knowledgebase', label: '知识库', icon: BookOpen, color: 'text-emerald-400' },
    { id: 'sciplot', label: '科研绘图', icon: BarChart3, color: 'text-amber-400' },
    { id: 'image', label: '图像超分', icon: ImageUp, color: 'text-cyan-400' },
    { id: 'biodiagram', label: '机制图', icon: Microscope, color: 'text-rose-400' },
    { id: 'knowledgegraph', label: '知识图谱', icon: Network, color: 'text-violet-400' },
    { id: 'review', label: '综述助手', icon: FileText, color: 'text-orange-400' },
    { id: 'orchestrator', label: '学术编排', icon: Workflow, color: 'text-teal-400' },
    { id: 'settings', label: '设置', icon: Settings, color: 'text-gray-400' },
];

export default function Sidebar() {
    const { activeModule, setActiveModule } = useAppStore();
    const [collapsed, setCollapsed] = useState(false);

    return (
        <motion.aside
            className="h-full flex flex-col border-r"
            style={{
                borderColor: 'var(--color-border)',
                backgroundColor: 'var(--color-sidebar)',
            }}
            animate={{ width: collapsed ? 64 : 220 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
        >
            {/* Logo / Header */}
            <div
                className="flex items-center gap-2 px-3 py-4 titlebar-drag-region"
                style={{ minHeight: 56 }}
            >
                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ background: 'linear-gradient(135deg, var(--color-primary), var(--color-accent))' }}>
                    <GraduationCap size={18} className="text-white" />
                </div>
                {!collapsed && (
                    <motion.span
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="font-semibold text-sm truncate"
                        style={{ color: 'var(--color-fg)' }}
                    >
                        ASchenmo
                    </motion.span>
                )}
            </div>

            {/* Navigation */}
            <nav className="flex-1 flex flex-col gap-0.5 px-2 py-2 overflow-y-auto">
                {navItems.map((item) => {
                    const isActive = activeModule === item.id;
                    const Icon = item.icon;

                    return (
                        <button
                            key={item.id}
                            onClick={() => setActiveModule(item.id)}
                            className="relative flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm font-medium transition-all duration-150 cursor-pointer group"
                            style={{
                                background: isActive ? 'var(--color-sidebar-active)' : 'transparent',
                                color: isActive ? 'var(--color-fg)' : 'var(--color-sidebar-fg)',
                            }}
                            onMouseEnter={(e) => {
                                if (!isActive) e.currentTarget.style.background = 'var(--color-sidebar-hover)';
                            }}
                            onMouseLeave={(e) => {
                                if (!isActive) e.currentTarget.style.background = 'transparent';
                            }}
                            title={collapsed ? item.label : undefined}
                        >
                            {/* Active indicator */}
                            {isActive && (
                                <motion.div
                                    layoutId="sidebar-active"
                                    className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full"
                                    style={{ backgroundColor: 'var(--color-primary)' }}
                                    transition={{ duration: 0.2 }}
                                />
                            )}

                            <Icon
                                size={18}
                                className={`flex-shrink-0 transition-colors ${isActive ? item.color : 'opacity-60 group-hover:opacity-100'}`}
                            />

                            {!collapsed && (
                                <motion.span
                                    initial={{ opacity: 0, x: -5 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    className="truncate"
                                >
                                    {item.label}
                                </motion.span>
                            )}
                        </button>
                    );
                })}
            </nav>

            {/* Collapse Toggle */}
            <div className="px-2 pb-3">
                <button
                    onClick={() => setCollapsed(!collapsed)}
                    className="w-full flex items-center justify-center py-2 rounded-lg transition-colors cursor-pointer opacity-60 hover:opacity-100"
                >
                    {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
                </button>
            </div>
        </motion.aside>
    );
}
