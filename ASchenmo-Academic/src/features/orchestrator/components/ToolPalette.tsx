/**
 * ToolPalette — Draggable tool panel for the orchestrator.
 *
 * Displays available tools grouped by category.
 * Users drag tools from here onto the workflow canvas.
 */

import { useState } from 'react';
import { toolCategories } from '../../../services/toolRegistry';
import { useOrchestratorStore } from '../../../stores/useOrchestratorStore';

const categoryColors: Record<string, { bg: string; color: string }> = {
    search: { bg: '#3b82f615', color: '#3b82f6' },
    terminology: { bg: '#8b5cf615', color: '#8b5cf6' },
    llm: { bg: '#f59e0b15', color: '#f59e0b' },
    data: { bg: '#10b98115', color: '#10b981' },
};

export default function ToolPalette() {
    const store = useOrchestratorStore();
    const [search, setSearch] = useState('');
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

    const toggle = (catId: string) =>
        setCollapsed((prev) => ({ ...prev, [catId]: !prev[catId] }));

    const filtered = toolCategories.map((cat) => ({
        ...cat,
        tools: cat.tools.filter(
            (t) =>
                !search ||
                t.name.toLowerCase().includes(search.toLowerCase()) ||
                t.description.toLowerCase().includes(search.toLowerCase()),
        ),
    })).filter((cat) => cat.tools.length > 0);

    const onDragStart = (e: React.DragEvent, toolId: string) => {
        e.dataTransfer.setData('application/orchestrator-tool', toolId);
        e.dataTransfer.effectAllowed = 'move';
    };

    return (
        <div className="tool-palette">
            <div className="tool-palette-header">工具面板</div>

            {/* Search */}
            <div style={{ padding: '0 12px 12px' }}>
                <input
                    className="node-editor-input"
                    placeholder="搜索工具..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
            </div>

            {/* Categories */}
            {filtered.map((cat) => {
                const colors = categoryColors[cat.id] || { bg: '#64748b15', color: '#64748b' };
                return (
                    <div key={cat.id} className="tool-category">
                        <div className="tool-category-header" onClick={() => toggle(cat.id)}>
                            <i className={`bi ${cat.icon}`} style={{ color: colors.color }} />
                            <span style={{ flex: 1 }}>{cat.name}</span>
                            <i className={`bi ${collapsed[cat.id] ? 'bi-chevron-right' : 'bi-chevron-down'}`}
                                style={{ fontSize: 10 }} />
                        </div>
                        {!collapsed[cat.id] &&
                            cat.tools.map((tool) => (
                                <div
                                    key={tool.id}
                                    className="tool-item"
                                    style={{ cursor: 'pointer' }}
                                    draggable
                                    onDragStart={(e) => onDragStart(e, tool.id)}
                                    onClick={() => store.appendNodeFromTool(tool.id)}
                                    title={tool.description + ' (单击以直接添加到末尾)'}
                                >
                                    <div className="tool-item-icon" style={{ background: colors.bg, color: colors.color }}>
                                        <i className={`bi ${tool.icon}`} />
                                    </div>
                                    <div>
                                        <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-primary)' }}>
                                            {tool.name}
                                        </div>
                                        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>
                                            {tool.description.slice(0, 30)}
                                        </div>
                                    </div>
                                </div>
                            ))}
                    </div>
                );
            })}
        </div>
    );
}
