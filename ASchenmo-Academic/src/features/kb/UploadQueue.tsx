/**
 * UploadQueue — Real-time progress panel for batch document uploads.
 * Progress is fully driven by KBView state updates (no backend polling).
 */
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';



export interface UploadTask {
    task_id: string;
    filename: string;
    status: 'queued' | 'extracting' | 'vectorizing' | 'done' | 'failed';
    progress: number;
    engine?: string;
    error?: string;
    markdown?: string;
}

interface UploadQueueProps {
    tasks: UploadTask[];
    onTasksUpdate: (tasks: UploadTask[]) => void;
    onTaskComplete?: (task: UploadTask) => void;
    collapsed?: boolean;
}

const STATUS_LABELS: Record<string, string> = {
    queued: '排队中',
    extracting: '解析中',
    vectorizing: '向量化中',
    done: '✅ 完成',
    failed: '❌ 失败',
};

const STATUS_COLORS: Record<string, string> = {
    queued: '#f59e0b',
    extracting: '#3b82f6',
    vectorizing: '#8b5cf6',
    done: '#10b981',
    failed: '#ef4444',
};

export default function UploadQueue({ tasks, collapsed }: UploadQueueProps) {
    const [isCollapsed, setIsCollapsed] = useState(collapsed ?? false);

    const activeTasks = tasks.filter(t => t.status !== 'done' && t.status !== 'failed');
    const completedCount = tasks.filter(t => t.status === 'done').length;

    if (tasks.length === 0) return null;

    return (
        <div className="kb-upload-queue">
            <div className="kb-upload-queue-header" onClick={() => setIsCollapsed(!isCollapsed)}>
                <div className="kb-upload-queue-title">
                    <i className="bi bi-cloud-upload" />
                    <span>上传队列</span>
                    {activeTasks.length > 0 && (
                        <span className="kb-upload-queue-badge">{activeTasks.length} 进行中</span>
                    )}
                    {completedCount > 0 && (
                        <span className="kb-upload-queue-done">{completedCount} 完成</span>
                    )}
                </div>
                <i className={`bi ${isCollapsed ? 'bi-chevron-down' : 'bi-chevron-up'}`} />
            </div>

            <AnimatePresence>
                {!isCollapsed && (
                    <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="kb-upload-queue-list"
                    >
                        {tasks.map(task => (
                            <div key={task.task_id} className="kb-upload-queue-item">
                                <div className="kb-upload-queue-item-info">
                                    <span className="kb-upload-queue-filename">{task.filename}</span>
                                    <span
                                        className="kb-upload-queue-status"
                                        style={{ color: STATUS_COLORS[task.status] || '#888' }}
                                    >
                                        {STATUS_LABELS[task.status] || task.status}
                                        {task.engine && task.status === 'done' && ` (${task.engine})`}
                                    </span>
                                </div>
                                <div className="kb-upload-queue-bar-bg">
                                    <motion.div
                                        className="kb-upload-queue-bar-fill"
                                        style={{ background: STATUS_COLORS[task.status] || '#888' }}
                                        initial={{ width: 0 }}
                                        animate={{ width: `${task.progress}%` }}
                                        transition={{ duration: 0.3 }}
                                    />
                                </div>
                                {task.error && (
                                    <div className="kb-upload-queue-error">{task.error}</div>
                                )}
                            </div>
                        ))}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
