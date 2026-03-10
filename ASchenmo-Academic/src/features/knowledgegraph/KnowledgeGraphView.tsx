/**
 * KnowledgeGraphView — Knowledge Graph visualization with LanceDB + GraphRAG.
 * Provides entity-relation graph exploration, semantic search, and auto-linking.
 */
import { useState, useCallback } from 'react';

interface GraphNode {
    id: string;
    label: string;
    type: 'paper' | 'author' | 'concept' | 'method' | 'dataset';
    x: number;
    y: number;
    connections: number;
}

interface GraphEdge {
    source: string;
    target: string;
    relation: string;
}

const sampleNodes: GraphNode[] = [
    { id: 'n1', label: 'Transformer 架构', type: 'concept', x: 400, y: 250, connections: 12 },
    { id: 'n2', label: 'Self-Attention', type: 'method', x: 250, y: 150, connections: 8 },
    { id: 'n3', label: 'BERT', type: 'paper', x: 550, y: 150, connections: 15 },
    { id: 'n4', label: 'GPT-4', type: 'paper', x: 550, y: 350, connections: 20 },
    { id: 'n5', label: 'Vaswani et al.', type: 'author', x: 250, y: 350, connections: 6 },
    { id: 'n6', label: 'ImageNet', type: 'dataset', x: 700, y: 250, connections: 9 },
    { id: 'n7', label: '知识蒸馏', type: 'method', x: 150, y: 250, connections: 5 },
    { id: 'n8', label: 'ViT', type: 'paper', x: 700, y: 150, connections: 7 },
];

const sampleEdges: GraphEdge[] = [
    { source: 'n1', target: 'n2', relation: '核心机制' },
    { source: 'n1', target: 'n3', relation: '基于' },
    { source: 'n1', target: 'n4', relation: '基于' },
    { source: 'n5', target: 'n1', relation: '提出' },
    { source: 'n3', target: 'n6', relation: '评估于' },
    { source: 'n1', target: 'n7', relation: '相关技术' },
    { source: 'n1', target: 'n8', relation: '扩展到视觉' },
    { source: 'n8', target: 'n6', relation: '评估于' },
];

const typeColors: Record<string, { bg: string; text: string; border: string }> = {
    paper: { bg: 'rgba(59,130,246,0.15)', text: '#3b82f6', border: 'rgba(59,130,246,0.4)' },
    author: { bg: 'rgba(168,85,247,0.15)', text: '#a855f7', border: 'rgba(168,85,247,0.4)' },
    concept: { bg: 'rgba(16,185,129,0.15)', text: '#10b981', border: 'rgba(16,185,129,0.4)' },
    method: { bg: 'rgba(245,158,11,0.15)', text: '#f59e0b', border: 'rgba(245,158,11,0.4)' },
    dataset: { bg: 'rgba(236,72,153,0.15)', text: '#ec4899', border: 'rgba(236,72,153,0.4)' },
};

const typeLabels: Record<string, string> = {
    paper: '论文', author: '作者', concept: '概念', method: '方法', dataset: '数据集',
};

export default function KnowledgeGraphView() {
    const [nodes] = useState<GraphNode[]>(sampleNodes);
    const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [filterType, setFilterType] = useState<string>('all');
    const [graphMode, setGraphMode] = useState<'explore' | 'search' | 'auto'>('explore');

    const filteredNodes = nodes.filter(n => {
        if (filterType !== 'all' && n.type !== filterType) return false;
        if (searchQuery && !n.label.toLowerCase().includes(searchQuery.toLowerCase())) return false;
        return true;
    });

    const handleAutoLink = useCallback(() => {
        console.log('Auto-linking knowledge base documents...');
    }, []);

    return (
        <div className="flex flex-col h-full" style={{ background: 'var(--background-primary)' }}>
            {/* Header */}
            <header className="h-16 flex-shrink-0 flex items-center justify-between px-6 border-b"
                style={{ borderColor: 'var(--border-primary)' }}>
                <h2 className="text-xl font-bold flex items-center gap-3" style={{ color: 'var(--text-primary)' }}>
                    <i className="bi bi-share text-cyan-500"></i> 知识图谱
                </h2>
                <div className="flex items-center gap-3">
                    {/* Mode Tabs */}
                    <div className="flex rounded-xl overflow-hidden" style={{ background: 'var(--background-tertiary)', border: '1px solid var(--border-primary)' }}>
                        {([['explore', '探索'], ['search', '语义搜索'], ['auto', '自动关联']] as [string, string][]).map(([mode, label]) => (
                            <button key={mode}
                                onClick={() => { setGraphMode(mode as typeof graphMode); if (mode === 'auto') handleAutoLink(); }}
                                className="px-4 py-2 text-xs font-bold transition-all"
                                style={{
                                    background: graphMode === mode ? 'var(--accent-primary)' : 'transparent',
                                    color: graphMode === mode ? '#fff' : 'var(--text-secondary)',
                                }}>
                                {label}
                            </button>
                        ))}
                    </div>
                    <button className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 rounded-lg text-sm font-medium text-white transition-all">
                        <i className="bi bi-plus-lg mr-1"></i> 添加节点
                    </button>
                </div>
            </header>

            <div className="flex-1 overflow-hidden flex">
                {/* Control Sidebar */}
                <div className="w-72 border-r flex flex-col" style={{ borderColor: 'var(--border-primary)', background: 'var(--background-secondary)' }}>
                    {/* Search */}
                    <div className="p-4 border-b" style={{ borderColor: 'var(--border-primary)' }}>
                        <div className="relative">
                            <input type="text" placeholder="搜索实体..." value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                className="w-full px-3 py-2 pr-8 rounded-lg text-sm outline-none"
                                style={{ background: 'var(--background-tertiary)', border: '1px solid var(--border-primary)', color: 'var(--text-primary)' }} />
                            <i className="bi bi-search absolute right-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }}></i>
                        </div>
                    </div>

                    {/* Type Filters */}
                    <div className="p-4 border-b" style={{ borderColor: 'var(--border-primary)' }}>
                        <div className="text-[10px] font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--text-muted)' }}>
                            实体类型
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <button onClick={() => setFilterType('all')}
                                className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
                                style={{
                                    background: filterType === 'all' ? 'var(--accent-primary)' : 'var(--background-tertiary)',
                                    color: filterType === 'all' ? '#fff' : 'var(--text-secondary)',
                                }}>
                                全部
                            </button>
                            {Object.entries(typeLabels).map(([key, label]) => (
                                <button key={key} onClick={() => setFilterType(key)}
                                    className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all"
                                    style={{
                                        background: filterType === key ? typeColors[key].bg : 'var(--background-tertiary)',
                                        color: filterType === key ? typeColors[key].text : 'var(--text-secondary)',
                                        border: filterType === key ? `1px solid ${typeColors[key].border}` : '1px solid transparent',
                                    }}>
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Node List */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-2">
                        <div className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: 'var(--text-muted)' }}>
                            实体列表 ({filteredNodes.length})
                        </div>
                        {filteredNodes.map(node => (
                            <div key={node.id}
                                onClick={() => setSelectedNode(node)}
                                className="p-3 rounded-xl cursor-pointer transition-all hover:scale-[1.01]"
                                style={{
                                    background: selectedNode?.id === node.id ? typeColors[node.type].bg : 'var(--background-tertiary)',
                                    border: `1px solid ${selectedNode?.id === node.id ? typeColors[node.type].border : 'var(--border-primary)'}`,
                                }}>
                                <div className="flex items-center gap-2">
                                    <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: typeColors[node.type].text }}></div>
                                    <span className="text-sm font-medium flex-1 truncate" style={{ color: 'var(--text-primary)' }}>{node.label}</span>
                                    <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: 'var(--background-primary)', color: 'var(--text-muted)' }}>
                                        {node.connections}
                                    </span>
                                </div>
                                <div className="text-[11px] mt-1 ml-5" style={{ color: typeColors[node.type].text }}>
                                    {typeLabels[node.type]}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Stats */}
                    <div className="p-4 border-t" style={{ borderColor: 'var(--border-primary)' }}>
                        <div className="grid grid-cols-3 gap-3">
                            <div className="text-center">
                                <div className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{nodes.length}</div>
                                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>节点</div>
                            </div>
                            <div className="text-center">
                                <div className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{sampleEdges.length}</div>
                                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>关系</div>
                            </div>
                            <div className="text-center">
                                <div className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>3</div>
                                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>集群</div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Graph Canvas */}
                <div className="flex-1 relative overflow-hidden" style={{ background: 'var(--background-primary)' }}>
                    {/* Grid pattern */}
                    <div className="absolute inset-0 opacity-10"
                        style={{ backgroundImage: 'radial-gradient(circle, var(--text-muted) 1px, transparent 1px)', backgroundSize: '30px 30px' }}>
                    </div>

                    {/* SVG edges */}
                    <svg className="absolute inset-0 w-full h-full" style={{ zIndex: 1 }}>
                        {sampleEdges.map((edge, i) => {
                            const source = nodes.find(n => n.id === edge.source);
                            const target = nodes.find(n => n.id === edge.target);
                            if (!source || !target) return null;
                            return (
                                <g key={i}>
                                    <line x1={source.x} y1={source.y} x2={target.x} y2={target.y}
                                        stroke="var(--border-primary)" strokeWidth="1.5" strokeOpacity="0.5" />
                                    <text x={(source.x + target.x) / 2} y={(source.y + target.y) / 2 - 8}
                                        textAnchor="middle" fill="var(--text-muted)" fontSize="10">
                                        {edge.relation}
                                    </text>
                                </g>
                            );
                        })}
                    </svg>

                    {/* Nodes */}
                    {filteredNodes.map(node => (
                        <div key={node.id}
                            onClick={() => setSelectedNode(node)}
                            className="absolute cursor-pointer transition-all duration-200 hover:scale-110"
                            style={{
                                left: node.x - 60, top: node.y - 20, zIndex: 2,
                                transform: selectedNode?.id === node.id ? 'scale(1.15)' : 'scale(1)',
                            }}>
                            <div className="px-4 py-2 rounded-xl text-center whitespace-nowrap backdrop-blur-sm shadow-lg"
                                style={{
                                    background: typeColors[node.type].bg,
                                    border: `2px solid ${typeColors[node.type].border}`,
                                    boxShadow: selectedNode?.id === node.id ? `0 0 20px ${typeColors[node.type].border}` : 'none',
                                }}>
                                <div className="text-xs font-bold" style={{ color: typeColors[node.type].text }}>
                                    {node.label}
                                </div>
                            </div>
                        </div>
                    ))}

                    {/* Detail Panel */}
                    {selectedNode && (
                        <div className="absolute bottom-6 right-6 w-80 rounded-2xl p-5 backdrop-blur-xl shadow-2xl"
                            style={{ background: 'var(--background-secondary)', border: '1px solid var(--border-primary)', zIndex: 10 }}>
                            <div className="flex items-start justify-between mb-4">
                                <div>
                                    <div className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>{selectedNode.label}</div>
                                    <div className="text-xs mt-1 px-2 py-0.5 rounded-full inline-block" style={{
                                        background: typeColors[selectedNode.type].bg,
                                        color: typeColors[selectedNode.type].text,
                                    }}>
                                        {typeLabels[selectedNode.type]}
                                    </div>
                                </div>
                                <button onClick={() => setSelectedNode(null)} style={{ color: 'var(--text-muted)' }}>
                                    <i className="bi bi-x-lg"></i>
                                </button>
                            </div>
                            <div className="grid grid-cols-2 gap-3 mb-4">
                                <div className="p-3 rounded-xl" style={{ background: 'var(--background-tertiary)' }}>
                                    <div className="text-lg font-bold" style={{ color: typeColors[selectedNode.type].text }}>{selectedNode.connections}</div>
                                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>关联数</div>
                                </div>
                                <div className="p-3 rounded-xl" style={{ background: 'var(--background-tertiary)' }}>
                                    <div className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>0.85</div>
                                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>中心度</div>
                                </div>
                            </div>
                            <div className="flex gap-2">
                                <button className="flex-1 px-3 py-2 rounded-lg text-xs font-bold text-white bg-cyan-600 hover:bg-cyan-500 transition-all">
                                    展开关系
                                </button>
                                <button className="flex-1 px-3 py-2 rounded-lg text-xs font-bold transition-all"
                                    style={{ background: 'var(--background-tertiary)', color: 'var(--text-secondary)' }}>
                                    查看论文
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
