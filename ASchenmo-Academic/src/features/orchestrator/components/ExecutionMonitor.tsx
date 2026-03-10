/**
 * ExecutionMonitor — Bottom panel showing workflow execution log & progress.
 */

import { useState, useCallback } from 'react';
import { useOrchestratorStore } from '../../../stores/useOrchestratorStore';

const eventIcons: Record<string, { icon: string; color: string }> = {
    'node-start': { icon: 'bi-play-circle', color: '#3b82f6' },
    'node-success': { icon: 'bi-check-circle-fill', color: '#10b981' },
    'node-error': { icon: 'bi-x-circle-fill', color: '#ef4444' },
    'workflow-complete': { icon: 'bi-flag-fill', color: '#a855f7' },
};

function formatTime(ts: number) {
    const d = new Date(ts);
    return d.toLocaleTimeString('zh-CN', { hour12: false });
}

interface ExecutionMonitorProps {
    onResume?: (action: 'approve' | 'reject', userInput: string) => Promise<void>;
}

export default function ExecutionMonitor({ onResume }: ExecutionMonitorProps) {
    const { executionLog, showExecutionMonitor, toggleExecutionMonitor, clearExecutionLog, workflow, isExecuting, pendingApprovalNodeId } = useOrchestratorStore();
    const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
    const [approvalInput, setApprovalInput] = useState('');

    const handleCopyTrace = useCallback(() => {
        const trace = executionLog.map(event => {
            const node = workflow.nodes.find(n => n.id === event.nodeId);
            return `[${formatTime(event.timestamp)}] ${event.type} - ${node?.name || event.nodeId}${event.error ? `\nError: ${event.error}` : ''}${event.data ? `\nData: ${JSON.stringify(event.data, null, 2)}` : ''}`;
        }).join('\n---\n');
        navigator.clipboard.writeText(trace);
        alert('执行全链路追踪已复制到剪贴板');
    }, [executionLog, workflow.nodes]);

    if (!showExecutionMonitor) return null;

    const completed = workflow.nodes.filter((n) => n.status === 'success').length;
    const total = workflow.nodes.length;
    const progress = total > 0 ? Math.round((completed / total) * 100) : 0;

    return (
        <div className="execution-monitor">
            {/* Progress Bar */}
            {isExecuting && (
                <div className="execution-progress">
                    <div className="execution-progress-bar" style={{ width: `${progress}%` }} />
                </div>
            )}

            {/* Header */}
            <div className="execution-monitor-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span>执行日志</span>
                    {isExecuting && (
                        <span style={{ fontSize: 10, color: '#3b82f6', fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>
                            <i className="bi bi-arrow-repeat animate-spin" style={{ marginRight: 4 }} />
                            运行中 ({completed}/{total})
                        </span>
                    )}
                    {!isExecuting && executionLog.length > 0 && (
                        <span style={{ fontSize: 10, color: '#10b981', fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>
                            已完成
                        </span>
                    )}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                    {executionLog.length > 0 && (
                        <button
                            onClick={handleCopyTrace}
                            className="execution-header-btn"
                            title="复制追踪"
                        >
                            <i className="bi bi-share" />
                        </button>
                    )}
                    <button
                        onClick={clearExecutionLog}
                        className="execution-header-btn"
                        title="清除日志"
                    >
                        <i className="bi bi-trash3" />
                    </button>
                    <button
                        onClick={toggleExecutionMonitor}
                        className="execution-header-btn"
                        title="关闭面板"
                    >
                        <i className="bi bi-chevron-down" />
                    </button>
                </div>
            </div>

            {/* Log Items */}
            <div className="execution-log-container">
                {executionLog.length === 0 ? (
                    <div className="execution-empty-state">
                        暂无执行记录。点击「执行工作流」开始运行。
                    </div>
                ) : (
                    executionLog.map((event, idx) => {
                        const ei = eventIcons[event.type] || eventIcons['node-start'];
                        const node = workflow.nodes.find((n) => n.id === event.nodeId);
                        const isExpanded = expandedIds.has(idx);
                        const hasDetail = (event.type === 'node-success' || event.type === 'node-error') && (node?.params || node?.result || event.error);

                        return (
                            <div key={idx} className={`execution-log-group ${isExpanded ? 'active' : ''}`}>
                                <div
                                    className={`execution-log-item ${hasDetail ? 'clickable' : ''}`}
                                    onClick={() => hasDetail && setExpandedIds(prev => {
                                        const newSet = new Set(prev);
                                        if (isExpanded) {
                                            newSet.delete(idx);
                                        } else {
                                            newSet.add(idx);
                                        }
                                        return newSet;
                                    })}
                                >
                                    <div className="execution-log-icon" style={{ color: ei.color }}>
                                        <i className={`bi ${ei.icon}`} />
                                    </div>
                                    <div className="execution-log-content">
                                        <div className="execution-log-title">
                                            {event.type === 'workflow-complete'
                                                ? '工作流执行完成'
                                                : `${node?.name || event.nodeId}`}
                                            {hasDetail && (
                                                <i className={`bi bi-chevron-${isExpanded ? 'up' : 'down'} ms-2`} style={{ fontSize: 10, opacity: 0.5 }} />
                                            )}
                                        </div>
                                        <div className="execution-log-detail">
                                            {event.type === 'node-start' && '开始执行...'}
                                            {event.type === 'node-success' &&
                                                `执行成功${node?.duration ? ` (${node.duration}s)` : ''}`}
                                            {event.type === 'node-error' && `错误: ${event.error || '未知错误'}`}
                                            {event.type === 'workflow-complete' &&
                                                `共 ${total} 个节点, ${completed} 个成功`}
                                        </div>
                                    </div>
                                    <div className="execution-log-time">{formatTime(event.timestamp)}</div>
                                </div>

                                {isExpanded && (
                                    <div className="execution-log-expanded shadow-inner">
                                        {node?.params && (
                                            <div className="execution-detail-section">
                                                <div className="execution-detail-label">INPUT (Params)</div>
                                                <pre className="execution-detail-pre">
                                                    {JSON.stringify(node.params, null, 2)}
                                                </pre>
                                            </div>
                                        )}
                                        {!!node?.result && (
                                            <div className="execution-detail-section">
                                                <div className="execution-detail-label">OUTPUT (Result)</div>
                                                <pre className="execution-detail-pre">
                                                    {typeof node.result === 'string'
                                                        ? node.result
                                                        : JSON.stringify(node.result, null, 2)}
                                                </pre>
                                            </div>
                                        )}
                                        {event.error && (
                                            <div className="execution-detail-section">
                                                <div className="execution-detail-label" style={{ color: '#ef4444' }}>ERROR STACK</div>
                                                <pre className="execution-detail-pre" style={{ color: '#ef4444' }}>
                                                    {event.error}
                                                </pre>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })
                )}

                {/* ── Pending Approval Section ── */}
                {pendingApprovalNodeId && (
                    <div className="execution-approval-overlay">
                        <div className="execution-approval-panel">
                            {(() => {
                                const pendingNode = workflow.nodes.find(n => n.id === pendingApprovalNodeId);
                                const config = pendingNode?.approvalConfig;
                                return (
                                    <>
                                        <div className="approval-header">
                                            <i className="bi bi-person-check-fill" />
                                            <span>待您审批</span>
                                        </div>
                                        <div className="approval-prompt">
                                            {config?.prompt || '请确认是否继续执行下一步。'}
                                        </div>
                                        {config?.requireInput && (
                                            <div className="approval-input-section">
                                                <label>{config.inputLabel || '请输入补充信息'}</label>
                                                <textarea
                                                    className="approval-textarea"
                                                    placeholder={config.inputPlaceholder || '输入内容...'}
                                                    value={approvalInput}
                                                    onChange={(e) => setApprovalInput(e.target.value)}
                                                />
                                            </div>
                                        )}
                                        <div className="approval-actions">
                                            <button
                                                className="approval-btn approve"
                                                onClick={() => {
                                                    onResume?.('approve', approvalInput);
                                                    setApprovalInput('');
                                                }}
                                            >
                                                <i className="bi bi-check-lg" />
                                                批准并继续
                                            </button>
                                            <button
                                                className="approval-btn reject"
                                                onClick={() => {
                                                    onResume?.('reject', approvalInput);
                                                    setApprovalInput('');
                                                }}
                                            >
                                                <i className="bi bi-x-lg" />
                                                中断工作流
                                            </button>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
