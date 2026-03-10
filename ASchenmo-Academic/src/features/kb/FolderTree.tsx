/**
 * FolderTree — Sidebar folder/category management for KB.
 * Provides a tree of folders derived from document categories + custom folders.
 * Persistent via localStorage.
 */
import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const STORAGE_KEY = 'kb-custom-folders';

interface FolderTreeProps {
    categories: string[];
    selected: string;
    onSelect: (folder: string) => void;
    onCreateFolder: (name: string) => void;
    onDeleteFolder?: (name: string) => void;
    onRenameFolder?: (oldName: string, newName: string) => void;
    docCounts: Record<string, number>;
    collapsed?: boolean;
    onToggleCollapse?: () => void;
}

const ICONS: Record<string, string> = {
    '全部文档': 'bi-collection',
    '论文': 'bi-journal-text',
    '笔记': 'bi-stickies',
    '数据集': 'bi-database',
    '报告': 'bi-file-earmark-bar-graph',
    '教材': 'bi-book',
    '图片': 'bi-image',
    '默认': 'bi-folder',
};

/* ── Persistent custom folders ── */
function loadCustomFolders(): string[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch { return []; }
}
function saveCustomFolders(folders: string[]) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(folders));
}

export default function FolderTree({
    categories, selected, onSelect, onCreateFolder,
    onDeleteFolder, onRenameFolder,
    docCounts, collapsed, onToggleCollapse,
}: FolderTreeProps) {
    const [creating, setCreating] = useState(false);
    const [newName, setNewName] = useState('');
    const [customFolders, setCustomFolders] = useState<string[]>(loadCustomFolders);
    const [contextMenu, setContextMenu] = useState<{ folder: string; x: number; y: number } | null>(null);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [renameValue, setRenameValue] = useState('');
    const menuRef = useRef<HTMLDivElement>(null);

    // Close context menu on outside click
    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
                setContextMenu(null);
            }
        };
        if (contextMenu) document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [contextMenu]);

    const allFolders = useMemo(() => {
        const base = ['全部文档'];
        const fromDocs = [...categories].filter(c => c && c !== '全部文档');
        const merged = new Set([...fromDocs, ...customFolders]);
        const sorted = Array.from(merged).sort();
        return [...base, ...sorted];
    }, [categories, customFolders]);

    const handleCreate = useCallback(() => {
        const name = newName.trim();
        if (name && !allFolders.includes(name)) {
            const updated = [...customFolders, name];
            setCustomFolders(updated);
            saveCustomFolders(updated);
            onCreateFolder(name);
        }
        setNewName('');
        setCreating(false);
    }, [newName, allFolders, customFolders, onCreateFolder]);

    const handleDeleteFolder = useCallback((folder: string) => {
        if (folder === '全部文档') return;
        const updated = customFolders.filter(f => f !== folder);
        setCustomFolders(updated);
        saveCustomFolders(updated);
        if (selected === folder) onSelect('全部文档');
        onDeleteFolder?.(folder);
        setContextMenu(null);
    }, [customFolders, selected, onSelect, onDeleteFolder]);

    const handleStartRename = useCallback((folder: string) => {
        setRenaming(folder);
        setRenameValue(folder);
        setContextMenu(null);
    }, []);

    const handleConfirmRename = useCallback(() => {
        if (!renaming) return;
        const newVal = renameValue.trim();
        if (newVal && newVal !== renaming && !allFolders.includes(newVal)) {
            const updated = customFolders.map(f => f === renaming ? newVal : f);
            setCustomFolders(updated);
            saveCustomFolders(updated);
            if (selected === renaming) onSelect(newVal);
            onRenameFolder?.(renaming, newVal);
        }
        setRenaming(null);
    }, [renaming, renameValue, allFolders, customFolders, selected, onSelect, onRenameFolder]);

    const handleContextMenu = useCallback((e: React.MouseEvent, folder: string) => {
        if (folder === '全部文档') return;
        e.preventDefault();
        setContextMenu({ folder, x: e.clientX, y: e.clientY });
    }, []);

    /* ── Collapsed state (icon-only rail) ── */
    if (collapsed) {
        return (
            <div className="kb-folder-rail">
                <button className="kb-rail-toggle" onClick={onToggleCollapse} title="展开分类">
                    <i className="bi bi-list" />
                </button>
                <nav className="kb-rail-icons">
                    {allFolders.map(folder => (
                        <button
                            key={folder}
                            className={`kb-rail-item ${selected === folder ? 'active' : ''}`}
                            onClick={() => onSelect(folder)}
                            title={`${folder} (${docCounts[folder] ?? 0})`}
                        >
                            <i className={`bi ${ICONS[folder] || ICONS['默认']}`} />
                        </button>
                    ))}
                </nav>
            </div>
        );
    }

    return (
        <div className="kb-folder-tree">
            <div className="kb-folder-header">
                <span className="kb-folder-title">📚 分类</span>
                <div style={{ display: 'flex', gap: 4 }}>
                    <button className="kb-folder-add-btn" onClick={() => setCreating(!creating)} title="新建分类">
                        <i className={`bi ${creating ? 'bi-x' : 'bi-plus'}`} />
                    </button>
                    <button className="kb-folder-add-btn" onClick={onToggleCollapse} title="收起">
                        <i className="bi bi-chevron-bar-left" />
                    </button>
                </div>
            </div>

            <AnimatePresence>
                {creating && (
                    <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="kb-folder-create"
                    >
                        <input
                            autoFocus
                            value={newName}
                            onChange={e => setNewName(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && handleCreate()}
                            placeholder="分类名称..."
                            className="kb-folder-input"
                        />
                        <button onClick={handleCreate} className="kb-folder-confirm-btn">
                            <i className="bi bi-check-lg" />
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>

            <nav className="kb-folder-list">
                {allFolders.map(folder => (
                    renaming === folder ? (
                        <div key={folder} className="kb-folder-create" style={{ padding: '4px 10px' }}>
                            <input
                                autoFocus
                                value={renameValue}
                                onChange={e => setRenameValue(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') handleConfirmRename(); if (e.key === 'Escape') setRenaming(null); }}
                                className="kb-folder-input"
                            />
                            <button onClick={handleConfirmRename} className="kb-folder-confirm-btn">
                                <i className="bi bi-check-lg" />
                            </button>
                        </div>
                    ) : (
                        <button
                            key={folder}
                            className={`kb-folder-item ${selected === folder ? 'active' : ''}`}
                            onClick={() => onSelect(folder)}
                            onContextMenu={(e) => handleContextMenu(e, folder)}
                        >
                            <i className={`bi ${ICONS[folder] || ICONS['默认']}`} />
                            <span className="kb-folder-name">{folder}</span>
                            <span className="kb-folder-count">{docCounts[folder] ?? 0}</span>
                        </button>
                    )
                ))}
            </nav>

            {/* Context menu */}
            {contextMenu && (
                <div
                    ref={menuRef}
                    className="kb-ctx-menu"
                    style={{ position: 'fixed', top: contextMenu.y, left: contextMenu.x, zIndex: 9999 }}
                >
                    <button onClick={() => handleStartRename(contextMenu.folder)}>
                        <i className="bi bi-pencil" /> 重命名
                    </button>
                    <button onClick={() => handleDeleteFolder(contextMenu.folder)} style={{ color: '#ef4444' }}>
                        <i className="bi bi-trash3" /> 删除分类
                    </button>
                </div>
            )}
        </div>
    );
}
