/**
 * useChatStore — Chat sessions and messages state.
 * Persists to Rust/SQLite via Tauri IPC.
 */
import { create } from 'zustand';
import {
    chatApi, kbApi,
    type ChatSessionDTO, type ChatMessageDTO, type KBDocumentDTO,
} from '../services/tauri-client';
import type { SearchResult, AcademicPaper } from '../types/search';

export interface ChatSession {
    id: string;
    title: string;
    provider: string;
    model: string;
    createdAt: string;
    updatedAt: string;
    pinned?: boolean;
}

export interface ChatMessage {
    id: string;
    sessionId: string;
    role: 'user' | 'assistant' | 'system' | 'tool';
    content: string;
    tool_calls?: any[];
    tool_call_id?: string;
    citations?: string[];
    modelUsed?: string;
    tokensUsed?: number;
    thinkingContent?: string;
    createdAt: string;
}

/** Convert Rust DTO → frontend model */
function toSession(dto: ChatSessionDTO): ChatSession {
    return {
        id: dto.id,
        title: dto.title,
        provider: dto.provider,
        model: dto.model,
        createdAt: dto.created_at,
        updatedAt: dto.updated_at,
        pinned: false,
    };
}
function toMessage(dto: ChatMessageDTO): ChatMessage {
    return {
        id: dto.id,
        sessionId: dto.session_id,
        role: dto.role as ChatMessage['role'],
        content: dto.content,
        tool_calls: dto.tool_calls ? JSON.parse(dto.tool_calls) : undefined,
        tool_call_id: dto.tool_call_id ?? undefined,
        modelUsed: dto.model_used ?? undefined,
        tokensUsed: dto.tokens_used ?? undefined,
        createdAt: dto.created_at,
    };
}

interface ChatState {
    sessions: ChatSession[];
    messages: ChatMessage[];
    activeSessionId: string | null;
    isStreaming: boolean;
    webSearchEnabled: boolean;
    deepThinkingEnabled: boolean;
    academicSearchEnabled: boolean;
    streamingContent: string;
    loaded: boolean;
    searchResults: SearchResult[];
    academicPapers: AcademicPaper[];
    knowledgeBases: KBDocumentDTO[];
    selectedKnowledgeBaseIds: string[];

    setActiveSession: (id: string | null) => void;
    toggleWebSearch: () => void;
    toggleDeepThinking: () => void;
    toggleAcademicSearch: () => void;
    setSearchResults: (results: SearchResult[]) => void;
    setAcademicPapers: (papers: AcademicPaper[]) => void;
    clearSearchResults: () => void;
    loadKnowledgeBases: () => Promise<void>;
    toggleKnowledgeBaseSelection: (docId: string) => void;
    setKnowledgeBaseSelection: (docIds: string[]) => void;
    clearKnowledgeBaseSelection: () => void;
    addSession: (title: string, provider: string, model: string) => Promise<ChatSession>;
    addMessage: (
        sessionId: string,
        role: string,
        content: string,
        toolCalls?: any[],
        toolCallId?: string,
        modelUsed?: string
    ) => Promise<ChatMessage>;
    /** Add message to local state only (for streaming display before final save) */
    addLocalMessage: (m: ChatMessage) => void;
    setStreaming: (v: boolean) => void;
    setStreamingContent: (c: string) => void;
    deleteSession: (id: string) => Promise<void>;
    togglePinSession: (id: string) => void;
    renameSession: (id: string, title: string) => Promise<void>;
    updateSessionMeta: (id: string, provider: string, model: string) => Promise<void>;
    loadSessions: () => Promise<void>;
    loadMessages: (sessionId: string) => Promise<void>;
}

const PINNED_SESSION_STORAGE_KEY = 'aa_chat_pinned_session_ids';
const WEB_SEARCH_STORAGE_KEY = 'aa_chat_web_search_enabled';
const DEEP_THINKING_STORAGE_KEY = 'aa_chat_deep_thinking_enabled';
const ACADEMIC_SEARCH_STORAGE_KEY = 'aa_chat_academic_search_enabled';
const SELECTED_KB_IDS_STORAGE_KEY = 'aa_chat_selected_kb_ids';

function loadPinnedSessionIds(): Set<string> {
    try {
        const raw = localStorage.getItem(PINNED_SESSION_STORAGE_KEY);
        if (!raw) return new Set<string>();
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return new Set<string>();
        return new Set<string>(parsed.filter((id) => typeof id === 'string'));
    } catch {
        return new Set<string>();
    }
}

function savePinnedSessionIds(ids: Set<string>) {
    localStorage.setItem(PINNED_SESSION_STORAGE_KEY, JSON.stringify(Array.from(ids)));
}

function loadToggleFlag(key: string, fallback = false): boolean {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null) return fallback;
        return raw === '1';
    } catch {
        return fallback;
    }
}

function saveToggleFlag(key: string, enabled: boolean) {
    localStorage.setItem(key, enabled ? '1' : '0');
}

function loadSelectedKnowledgeBaseIds(): string[] {
    try {
        const raw = localStorage.getItem(SELECTED_KB_IDS_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((id) => typeof id === 'string');
    } catch {
        return [];
    }
}

function saveSelectedKnowledgeBaseIds(ids: string[]) {
    localStorage.setItem(SELECTED_KB_IDS_STORAGE_KEY, JSON.stringify(ids));
}

function sessionTimestamp(session: ChatSession): number {
    return new Date(session.updatedAt || session.createdAt).getTime();
}

function sortSessionsStable(sessions: ChatSession[]): ChatSession[] {
    return [...sessions].sort((a, b) => {
        const aPinned = a.pinned ?? false;
        const bPinned = b.pinned ?? false;
        if (aPinned !== bPinned) return Number(bPinned) - Number(aPinned);

        const delta = sessionTimestamp(b) - sessionTimestamp(a);
        if (delta !== 0) return delta;

        const createdDelta = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        if (createdDelta !== 0) return createdDelta;

        return a.id.localeCompare(b.id);
    });
}

function chooseNextActiveSessionId(
    sessions: ChatSession[],
    deletingId: string,
    activeSessionId: string | null
): string | null {
    if (activeSessionId !== deletingId) return activeSessionId;
    const deleting = sessions.find((s) => s.id === deletingId);
    const remaining = sessions.filter((s) => s.id !== deletingId);
    if (remaining.length === 0) return null;

    const sorted = sortSessionsStable(remaining);
    if (!deleting) return sorted[0]?.id ?? null;

    const sameGroup = sorted.filter((s) => (s.pinned ?? false) === (deleting.pinned ?? false));
    return sameGroup[0]?.id ?? sorted[0]?.id ?? null;
}

export const useChatStore = create<ChatState>((set, get) => ({
    sessions: [],
    messages: [],
    activeSessionId: null,
    isStreaming: false,
    webSearchEnabled: loadToggleFlag(WEB_SEARCH_STORAGE_KEY, false),
    deepThinkingEnabled: loadToggleFlag(DEEP_THINKING_STORAGE_KEY, false),
    academicSearchEnabled: loadToggleFlag(ACADEMIC_SEARCH_STORAGE_KEY, false),
    streamingContent: '',
    loaded: false,
    searchResults: [],
    academicPapers: [],
    knowledgeBases: [],
    selectedKnowledgeBaseIds: loadSelectedKnowledgeBaseIds(),

    setActiveSession: (id) => {
        set({ activeSessionId: id });
        if (id) get().loadMessages(id);
    },
    toggleWebSearch: () => set((s) => {
        const next = !s.webSearchEnabled;
        saveToggleFlag(WEB_SEARCH_STORAGE_KEY, next);
        return { webSearchEnabled: next };
    }),
    toggleDeepThinking: () => set((s) => {
        const next = !s.deepThinkingEnabled;
        saveToggleFlag(DEEP_THINKING_STORAGE_KEY, next);
        return { deepThinkingEnabled: next };
    }),
    toggleAcademicSearch: () => set((s) => {
        const next = !s.academicSearchEnabled;
        saveToggleFlag(ACADEMIC_SEARCH_STORAGE_KEY, next);
        return { academicSearchEnabled: next };
    }),
    setSearchResults: (results) => set({ searchResults: results }),
    setAcademicPapers: (papers) => set({ academicPapers: papers }),
    clearSearchResults: () => set({ searchResults: [], academicPapers: [] }),
    loadKnowledgeBases: async () => {
        try {
            const docs = await kbApi.listDocuments();
            set((s) => {
                const docIdSet = new Set(docs.map((d) => d.id));
                const selected = s.selectedKnowledgeBaseIds.filter((id) => docIdSet.has(id));
                if (selected.length !== s.selectedKnowledgeBaseIds.length) {
                    saveSelectedKnowledgeBaseIds(selected);
                }
                return {
                    knowledgeBases: docs,
                    selectedKnowledgeBaseIds: selected,
                };
            });
        } catch (e) {
            console.warn('[Chat] IPC loadKnowledgeBases failed:', e);
        }
    },
    toggleKnowledgeBaseSelection: (docId) => set((s) => {
        const selectedSet = new Set(s.selectedKnowledgeBaseIds);
        if (selectedSet.has(docId)) selectedSet.delete(docId);
        else selectedSet.add(docId);
        const next = Array.from(selectedSet);
        saveSelectedKnowledgeBaseIds(next);
        return { selectedKnowledgeBaseIds: next };
    }),
    setKnowledgeBaseSelection: (docIds) => set(() => {
        const deduped = Array.from(new Set(docIds));
        saveSelectedKnowledgeBaseIds(deduped);
        return { selectedKnowledgeBaseIds: deduped };
    }),
    clearKnowledgeBaseSelection: () => set(() => {
        saveSelectedKnowledgeBaseIds([]);
        return { selectedKnowledgeBaseIds: [] };
    }),

    addSession: async (title, provider, model) => {
        try {
            const dto = await chatApi.createSession(title, provider, model);
            const session = toSession(dto);
            set((s) => ({ sessions: sortSessionsStable([session, ...s.sessions]), activeSessionId: session.id }));
            return session;
        } catch (e) {
            console.warn('[Chat] IPC createSession failed, using local:', e);
            const session: ChatSession = {
                id: crypto.randomUUID(),
                title,
                provider,
                model,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                pinned: false,
            };
            set((s) => ({ sessions: sortSessionsStable([session, ...s.sessions]), activeSessionId: session.id }));
            return session;
        }
    },

    addMessage: async (sessionId, role, content, toolCalls, toolCallId, modelUsed) => {
        const toolCallsStr = toolCalls ? JSON.stringify(toolCalls) : undefined;
        try {
            const dto = await chatApi.saveMessage(sessionId, role, content, toolCallsStr, toolCallId, modelUsed);
            const msg = toMessage(dto);
            set((s) => {
                const nextSessions = [...s.sessions];
                const idx = nextSessions.findIndex((ss) => ss.id === sessionId);
                if (idx >= 0) {
                    nextSessions[idx] = { ...nextSessions[idx], updatedAt: msg.createdAt };
                }
                return { messages: [...s.messages, msg], sessions: sortSessionsStable(nextSessions) };
            });
            return msg;
        } catch (e) {
            console.warn('[Chat] IPC saveMessage failed, using local:', e);
            const msg: ChatMessage = {
                id: crypto.randomUUID(),
                sessionId,
                role: role as ChatMessage['role'],
                content,
                tool_calls: toolCalls,
                tool_call_id: toolCallId,
                modelUsed,
                createdAt: new Date().toISOString(),
            };
            set((s) => {
                const nextSessions = [...s.sessions];
                const idx = nextSessions.findIndex((ss) => ss.id === sessionId);
                if (idx >= 0) {
                    nextSessions[idx] = { ...nextSessions[idx], updatedAt: msg.createdAt };
                }
                return { messages: [...s.messages, msg], sessions: sortSessionsStable(nextSessions) };
            });
            return msg;
        }
    },

    addLocalMessage: (msg) => set((s) => ({ messages: [...s.messages, msg] })),

    setStreaming: (v) => set({ isStreaming: v }),
    setStreamingContent: (c) => set({ streamingContent: c }),

    deleteSession: async (id) => {
        console.info('[Chat] deleteSession: %s', id);
        try { await chatApi.deleteSession(id); } catch (e) { console.warn('[Chat] IPC deleteSession failed:', e); }
        const pinned = loadPinnedSessionIds();
        pinned.delete(id);
        savePinnedSessionIds(pinned);
        set((s) => ({
            sessions: sortSessionsStable(s.sessions.filter((ss) => ss.id !== id)),
            messages: s.messages.filter((m) => m.sessionId !== id),
            activeSessionId: chooseNextActiveSessionId(s.sessions, id, s.activeSessionId),
        }));
    },

    togglePinSession: (id) => {
        const pinned = loadPinnedSessionIds();
        if (pinned.has(id)) pinned.delete(id);
        else pinned.add(id);
        savePinnedSessionIds(pinned);
        set((s) => ({
            sessions: sortSessionsStable(s.sessions.map((ss) => (
                ss.id === id ? { ...ss, pinned: !ss.pinned } : ss
            ))),
        }));
    },

    renameSession: async (id, title) => {
        const nextTitle = title.trim();
        if (!nextTitle) return;
        try {
            const dto = await chatApi.updateSession(id, { title: nextTitle });
            const updated = toSession(dto);
            set((s) => ({
                sessions: sortSessionsStable(s.sessions.map((ss) => (
                    ss.id === id ? { ...updated, pinned: ss.pinned ?? false } : ss
                ))),
            }));
            return;
        } catch (e) {
            console.warn('[Chat] IPC updateSession(title) failed, using local:', e);
        }
        set((s) => ({
            sessions: sortSessionsStable(s.sessions.map((ss) => (
                ss.id === id ? { ...ss, title: nextTitle, updatedAt: new Date().toISOString() } : ss
            ))),
        }));
    },

    updateSessionMeta: async (id, provider, model) => {
        try {
            const dto = await chatApi.updateSession(id, { provider, model });
            const updated = toSession(dto);
            set((s) => ({
                sessions: sortSessionsStable(s.sessions.map((ss) => (
                    ss.id === id ? { ...updated, pinned: ss.pinned ?? false } : ss
                ))),
            }));
            return;
        } catch (e) {
            console.warn('[Chat] IPC updateSession(meta) failed, using local:', e);
        }
        set((s) => ({
            sessions: sortSessionsStable(s.sessions.map((ss) => (
                ss.id === id ? { ...ss, provider, model } : ss
            ))),
        }));
    },

    loadSessions: async () => {
        if (get().loaded) return;
        try {
            const dtos = await chatApi.listSessions();
            const pinned = loadPinnedSessionIds();
            set({
                sessions: sortSessionsStable(dtos.map((dto) => {
                    const session = toSession(dto);
                    return { ...session, pinned: pinned.has(session.id) };
                })),
                loaded: true,
            });
        } catch (e) {
            console.warn('[Chat] IPC listSessions failed:', e);
            set({ loaded: true });
        }
    },

    loadMessages: async (sessionId) => {
        try {
            const dtos = await chatApi.getMessages(sessionId);
            const newMsgs = dtos.map(toMessage);
            set((s) => ({
                messages: [
                    ...s.messages.filter((m) => m.sessionId !== sessionId),
                    ...newMsgs,
                ],
            }));
        } catch (e) {
            console.warn('[Chat] IPC getMessages failed:', e);
        }
    },
}));
