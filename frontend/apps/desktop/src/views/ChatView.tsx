import { useEffect, useRef, useState } from 'react';
import {
  cancelInteraction,
  chatCompletions,
  createInteraction,
  extractOutputText,
} from '../api/interactions';
import { ApiError } from '../api/client';
import { getSession, setSession } from '../stores/session';
import { logger } from '../lib/logger';
import { showToast } from '../lib/toast';
import { load, save } from '../lib/storage';
import { ChatMessage, type ChatMsg } from '../components/ChatMessage';
import { SandboxCanvas } from '../components/SandboxCanvas';
import { findModel } from '../stores/models';

type Mode = 'interactions' | 'chat';

type AttachedFile = {
  id: string;
  name: string;
  size: number;
  isText: boolean;
  content: string;
  previewUrl?: string;
  progress: number;
  status: 'loading' | 'ready';
};

function getFileIcon(name: string): string {
  if (/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(name)) return 'bi bi-file-image';
  if (/\.(zip|tar|gz|7z|rar)$/i.test(name)) return 'bi bi-file-zip';
  if (/\.(py|js|ts|tsx|jsx|json|sh|html|css)$/i.test(name)) return 'bi bi-file-code';
  if (/\.(csv|xlsx|tsv)$/i.test(name)) return 'bi bi-file-spreadsheet';
  return 'bi bi-file-earmark-text';
}

/** Infer interactions image mime from file extension (官方图片模态: png/jpeg/webp/gif). */
function imageMimeFromName(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  return 'image/png';
}

type Props = {
  onActivity?: (title?: string) => void;
  tick?: number;
};

type PersistedChat = {
  msgs: ChatMsg[];
  mode: Mode;
  envId: string | null;
  keyId: string | null;
};

function chatStorageKey(sessionId: string): string {
  return `chat_thread:${sessionId}`;
}

/**
 * D7 修复：把原始 HTTP/上游错误翻译成人话，避免英文原文直接上屏。
 */
function humanizeApiError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  const status = e instanceof ApiError ? e.status : 0;
  // 配额类（429 / RESOURCE_EXHAUSTED / quota）
  if (
    status === 429 ||
    /quota|RESOURCE_EXHAUSTED|rate.?limit|超出.*配额/i.test(raw)
  ) {
    return '配额不足或触发限速：当前 API Key 的每分钟 token 额度已用尽。网关会自动切换备用 Key 重试；若持续失败请稍等 1 分钟，或检查是否上传了超大文件（大项目请改用 Git 仓库挂载）。';
  }
  if (status === 401 || status === 403 || /Unauthorized|invalid.*token|鉴权|权限/i.test(raw)) {
    return '网关鉴权失败：请到「设置」检查 Gateway Token 是否正确（管理后台 /admin 可查看/重置 Token）。';
  }
  if (status === 413 || /too large|超过大小限制/i.test(raw)) {
    return '请求体过大被网关拒绝：请不要内联大文件，文本≤200KB、图片≤4MB；项目文件请推送到 Git 仓库后把链接发给我挂载。';
  }
  if (status === 502 || status === 503 || /Bad Gateway|Service Unavailable|upstream/i.test(raw)) {
    return '上游服务暂时不可用（Google 高峰或网络波动）。请稍后点重发；你的输入已恢复到输入框。';
  }
  if (status === 504 || /timeout|超时|deadline/i.test(raw)) {
    return '请求超时：沙箱任务较重时建议拆小步骤，或到「长任务」页用异步模式执行。';
  }
  if (/network|fetch|Failed to fetch|ECONNREFUSED/i.test(raw)) {
    return '无法连接网关：请确认 gemini-enhanced-gateway 已在 localhost:8090 启动。';
  }
  return raw;
}

function modeFromSession(): Mode {
  const s = getSession();
  if (s.chatMode === 'chat' || s.chatMode === 'interactions') return s.chatMode;
  const m = findModel(s.agent);
  if (m?.kind === 'agent') return 'interactions';
  return 'chat';
}

function loadThread(sessionId: string): PersistedChat {
  const raw = load<Partial<PersistedChat>>(chatStorageKey(sessionId), {
    msgs: [],
    mode: modeFromSession(),
    envId: null,
    keyId: null,
  });
  return {
    msgs: raw.msgs ?? [],
    mode: raw.mode ?? modeFromSession(),
    envId: raw.envId ?? null,
    keyId: raw.keyId ?? null,
  };
}

export function ChatView({ onActivity, tick }: Props) {
  const sessionId = getSession().sessionId;
  const initial = loadThread(sessionId);

  const [mode, setMode] = useState<Mode>(
    () => getSession().chatMode ?? initial.mode,
  );
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<ChatMsg[]>(initial.msgs);
  const [envId, setEnvId] = useState<string | null>(initial.envId);
  const [envKeyId, setEnvKeyId] = useState<string | null>(initial.keyId);
  const [canvasOpen, setCanvasOpen] = useState(() => Boolean(initial.envId));
  const [showAllMsgs, setShowAllMsgs] = useState(false); // DT-P2-A6: virtualization
  const bottomRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const hydrated = useRef(false);
  /** Prevent double-send before React re-renders busy=true */
  const busyRef = useRef(false);
  /** Abort previous agent poll when clearing / sending again / stop */
  const agentAbortRef = useRef<AbortController | null>(null);
  /** Current background interaction id (for Stop → cancel API) */
  const liveInteractionIdRef = useRef<string | null>(null);
  const [liveInteractionId, setLiveInteractionId] = useState<string | null>(
    null,
  );
  const [agentStatus, setAgentStatus] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  /** D8: 每轮回复完成后递增，驱动沙箱画布增量同步 */
  const [syncNonce, setSyncNonce] = useState(0);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    const fileId = crypto.randomUUID();
    const isText = /\.(txt|md|py|js|ts|tsx|jsx|json|csv|sh|html|css|yaml|yml|xml|sql)$/i.test(file.name);
    const isImage = /\.(png|jpg|jpeg|gif|webp|svg)$/i.test(file.name);

    // D1: 官方 input 模态仅 text + image，其他类型（zip/pdf/exe…）直接拒绝
    if (!isText && !isImage) {
      showToast(
        '⚠️ 仅支持发送文本与图片文件。zip/项目无法直接上传：请推送到 Git 仓库后把仓库链接发给我挂载（或经 GCS），官方上限 500MB/2GB。',
        'err',
        6000,
      );
      e.target.value = '';
      return;
    }
    if (isText && file.size > 200 * 1024) {
      showToast(
        `⚠️ 文本文件「${file.name}」超过 200KB：inline 文本官方上限约 1MB，为避免打爆 token 配额，大文件请改用 Git 仓库 / GCS 挂载。`,
        'err',
        5000,
      );
      e.target.value = '';
      return;
    }
    if (isImage && file.size > 4 * 1024 * 1024) {
      showToast(`⚠️ 图片「${file.name}」超过 4MB 上限，请压缩后再发送。`, 'err', 4000);
      e.target.value = '';
      return;
    }

    const newAtt: AttachedFile = {
      id: fileId,
      name: file.name,
      size: file.size,
      isText,
      content: '',
      progress: 30,
      status: 'loading',
    };

    setAttachments((prev) => [...prev, newAtt]);

    const reader = new FileReader();

    reader.onprogress = (evt) => {
      if (evt.lengthComputable) {
        const pct = Math.round((evt.loaded / evt.total) * 100);
        setAttachments((prev) =>
          prev.map((a) => (a.id === fileId ? { ...a, progress: pct } : a)),
        );
      }
    };

    if (isText) {
      reader.onload = (event) => {
        const text = event.target?.result as string;
        setAttachments((prev) =>
          prev.map((a) =>
            a.id === fileId
              ? { ...a, content: text, progress: 100, status: 'ready' }
              : a,
          ),
        );
      };
      reader.readAsText(file);
    } else {
      reader.onload = (event) => {
        const dataUrl = event.target?.result as string;
        const b64 = dataUrl ? dataUrl.split(',')[1] || '' : '';
        setAttachments((prev) =>
          prev.map((a) =>
            a.id === fileId
              ? {
                  ...a,
                  content: b64,
                  previewUrl: isImage ? dataUrl : undefined,
                  progress: 100,
                  status: 'ready',
                }
              : a,
          ),
        );
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  // Persist per sessionId (component remounts on session switch via key=)
  useEffect(() => {
    if (!hydrated.current) {
      hydrated.current = true;
    }
    save(chatStorageKey(sessionId), {
      msgs,
      mode,
      envId,
      keyId: envKeyId,
    } satisfies PersistedChat);
  }, [sessionId, msgs, mode, envId, envKeyId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, busy]);

  // Sync mode when header model picker changes session.chatMode / agent
  useEffect(() => {
    const next = modeFromSession();
    setMode(next);
  }, [sessionId]);

  // DT-P2-A7: Sync mode when global session changes (via app tick)
  useEffect(() => {
    setMode((prev) => {
      const next = modeFromSession();
      return prev === next ? prev : next;
    });
  }, [tick]);

  // D3: 切会话/卸载时 abort 旧轮询，并用本会话 id 尽力取消上游 interaction，
  // 避免旧会话轮询继续烧钱最长 30 分钟。
  useEffect(() => {
    return () => {
      agentAbortRef.current?.abort();
      const iid = liveInteractionIdRef.current;
      if (iid) {
        void cancelInteraction(iid, sessionId).catch(() => {});
      }
    };
    // sessionId 在组件生命周期内恒定（App 以 key={sessionId} 重挂载）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const push = (m: Omit<ChatMsg, 'id'> & { id?: string }) => {
    const id = m.id ?? crypto.randomUUID();
    setMsgs((prev) => [
      ...prev,
      {
        ...m,
        id,
        originalContent:
          m.role === 'assistant'
            ? (m.originalContent ?? m.content)
            : m.originalContent,
      },
    ]);
    return id;
  };

  const autosize = () => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  /** Call model with conversation history ending at optional user text override. */
  const callModel = async (
    history: ChatMsg[],
    userText: string | Array<Record<string, unknown>>,
  ): Promise<ChatMsg> => {
    const sess = getSession();
    const effectiveMode = modeFromSession();
    const textOnly =
      typeof userText === 'string'
        ? userText
        : userText
            .filter((p) => p.type === 'text' && typeof p.text === 'string')
            .map((p) => String(p.text))
            .join('\n');
    if (effectiveMode === 'chat') {
      if (typeof userText !== 'string') {
        showToast(
          'Chat 模式不支持图片附件，本次仅发送文字（图片请用 Interactions 模式）',
          'info',
        );
      }
      const openAiHistory = [
        ...history
          .filter((m) => m.role !== 'system')
          .map((m) => ({ role: m.role, content: m.content })),
        { role: 'user' as const, content: textOnly },
      ];
      const modelId = sess.agent;
      agentAbortRef.current?.abort();
      const ac = new AbortController();
      agentAbortRef.current = ac;
      liveInteractionIdRef.current = null;
      setLiveInteractionId(null);
      setAgentStatus('chat');
      const reply = await chatCompletions(openAiHistory, modelId, {
        signal: ac.signal,
      });
      return {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: reply,
        originalContent: reply,
        meta: `chat · ${modelId}`,
      };
    }

    agentAbortRef.current?.abort();
    const ac = new AbortController();
    agentAbortRef.current = ac;
    liveInteractionIdRef.current = null;
    setLiveInteractionId(null);
    setAgentStatus('starting');

    // 当本会话已有历史对话时，100% 连贯保持同一沙盒容器 (forceNewSandbox = false)
    // 只有在空会话的第一条消息或手动清空会话后才创建初始沙盒
    const forceNew = msgs.length === 0;
    // D5 修复：不再把最近 10 轮历史硬塞进 input。网关已按 X-Session-Id 链
    // previous_interaction_id（服务端保持完整上下文），重复注入会双倍计费并加速
    // 官方 ~135k tokens 上下文压缩。此处只发当前消息。
    const agentText = textOnly;
    // D1: 有图片时文本部分只含当前消息，图片保持结构化 part 直发
    const agentInput: string | Array<Record<string, unknown>> =
      typeof userText === 'string'
        ? agentText
        : [
            { type: 'text', text: agentText },
            ...userText.filter((p) => p.type !== 'text'),
          ];

    const { data, headers } = await createInteraction(agentInput, {
      agent: sess.agent,
      forceNewSandbox: forceNew,
      abortSignal: ac.signal,
      onProgress: ({ status, elapsedMs, interactionId, stepSummary }) => {
        liveInteractionIdRef.current = interactionId;
        setLiveInteractionId(interactionId);
        const displayStatus = stepSummary || `${status} (${Math.round(elapsedMs / 1000)}s)`;
        setAgentStatus(displayStatus);
        logger.debug('chat', 'agent progress', {
          status,
          elapsedMs,
          interactionId,
          stepSummary,
        });
      },
    });
    // Keep local sessionId stable (UI remount + localStorage thread key).
    const sid = headers.get('X-Session-Id');
    const iid = headers.get('X-Interaction-Id') ?? data.id;
    const eid = headers.get('X-Environment-Id') ?? data.environment_id ?? null;
    const kid = headers.get('X-Key-Id');
    if (sid && sid !== getSession().sessionId) {
      logger.info('chat', 'gateway session echo differs; keeping local id', {
        local: getSession().sessionId.slice(0, 12),
        remote: sid.slice(0, 12),
      });
    }
    if (eid) {
      setEnvId(eid);
      setCanvasOpen(true);
    }
    if (kid) setEnvKeyId(kid);
    const out = extractOutputText(data);
    return {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: out,
      originalContent: out,
      meta: `agent · ${sess.agent} · status=${data.status ?? data.state ?? '?'} · id=${(iid ?? '-').toString().slice(0, 24)} · env=${eid ?? envId ?? '-'} · ${!forceNew ? '续接沙箱' : '新沙箱'}`,
    };
  };

  /** Stop like normal chat: abort local wait + cancel upstream agent if possible. */
  const stop = async () => {
    const iid = liveInteractionIdRef.current;
    logger.info('chat', 'stop clicked', { interactionId: iid, mode });
    agentAbortRef.current?.abort();
    if (iid && mode === 'interactions') {
      await cancelInteraction(iid, sessionId);
    }
    liveInteractionIdRef.current = null;
    setLiveInteractionId(null);
    setAgentStatus('');
    busyRef.current = false;
    setBusy(false);
    push({
      role: 'system',
      content: iid
        ? `已停止。已请求取消 interaction（${iid.slice(0, 28)}…）。沙箱侧可能仍会再跑一小会儿后结束。`
        : '已停止本地等待。',
    });
  };

  const send = async () => {
    const text = input.trim();
    if ((!text && attachments.length === 0) || busy || busyRef.current) return;
    // D1: FileReader 未读完时 content 还是空的，禁止发送
    if (attachments.some((a) => a.status !== 'ready')) {
      showToast('附件读取中，请稍候', 'info');
      return;
    }
    busyRef.current = true;

    const textFiles = attachments.filter((a) => a.isText);
    const images = attachments.filter((a) => !a.isText);

    let fullInput = text;
    if (textFiles.length > 0) {
      const attachPrompts = textFiles.map(
        (a) =>
          `请在沙盒根目录下新建文件 ${a.name}，内容如下：\n\`\`\`${a.name.split('.').pop() || ''}\n${a.content}\n\`\`\``,
      );
      fullInput = text
        ? `${text}\n\n【附带上传的文件/项目】\n${attachPrompts.join('\n\n')}`
        : `【上传的文件/项目】\n${attachPrompts.join('\n\n')}\n请接收并检查分析上述文件。`;
    }

    // D1: 图片必须走结构化 part（官方 input 模态仅 text + image），不能把 base64 当文本拼进 prompt
    let modelInput: string | Array<Record<string, unknown>> = fullInput;
    if (images.length > 0) {
      modelInput = [
        { type: 'text', text: fullInput || '请接收并解读分析随附的图片。' },
        ...images.map((a) => ({
          type: 'image',
          data: a.content,
          mime_type: imageMimeFromName(a.name),
        })),
      ];
    }

    setInput('');
    setAttachments([]);
    if (taRef.current) taRef.current.style.height = 'auto';

    // D7 修复：失败时可恢复输入框与附件，避免用户整段重打
    const sentText = text;
    const sentAttachments = attachments;

    const userDisplayMsg = text || `📎 上传了 ${attachments.length} 个文件: ${attachments.map((a) => a.name).join(', ')}`;
    const userMsg: ChatMsg = {
      id: crypto.randomUUID(),
      role: 'user',
      content: userDisplayMsg,
    };
    const historySnapshot = [...msgs];
    setMsgs((prev) => [...prev, userMsg]);
    onActivity?.(userDisplayMsg.slice(0, 24));
    setBusy(true);
    logger.info('chat', `send mode=${mode}`, { len: fullInput.length });

    try {
      const assistant = await callModel(historySnapshot, modelInput);
      setMsgs((prev) => [...prev, assistant]);
      // D8: 回复完成，通知沙箱画布增量同步本轮新产物
      setSyncNonce((n) => n + 1);
      logger.info('chat', 'reply ok', {
        chars: assistant.content.length,
        mode,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const aborted =
        (e instanceof ApiError && e.code === 'CANCELLED') ||
        /取消|CANCELLED|499|aborted|AbortError|已停止/i.test(msg);
      if (!aborted) {
        push({ role: 'system', content: humanizeApiError(e) });
        logger.error('chat', 'send failed', { error: msg });
        // D7 修复：发送失败恢复输入框与附件，用户改改即可重发
        if (sentText) setInput(sentText);
        if (sentAttachments.length > 0) setAttachments(sentAttachments);
      } else {
        logger.info('chat', 'send cancelled', { error: msg });
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
      liveInteractionIdRef.current = null;
      setLiveInteractionId(null);
      setAgentStatus('');
    }
  };

  const onEditSave = (id: string, content: string) => {
    setMsgs((prev) =>
      prev.map((m) => (m.id === id ? { ...m, content } : m)),
    );
    logger.info('chat', 'edit save', { id, len: content.length });
  };

  const onReset = (id: string) => {
    setMsgs((prev) =>
      prev.map((m) =>
        m.id === id && m.originalContent != null
          ? { ...m, content: m.originalContent }
          : m,
      ),
    );
    logger.info('chat', 'reset reply', { id });
  };

  const clearLocalThread = () => {
    const iid = liveInteractionIdRef.current;
    agentAbortRef.current?.abort();
    agentAbortRef.current = null;
    if (iid) void cancelInteraction(iid, sessionId);
    liveInteractionIdRef.current = null;
    setLiveInteractionId(null);
    setAgentStatus('');
    busyRef.current = false;
    setBusy(false);
    setMsgs([]);
    setEnvId(null);
    setEnvKeyId(null);
    setCanvasOpen(false);
    save(chatStorageKey(sessionId), {
      msgs: [],
      mode,
      envId: null,
      keyId: null,
    } satisfies PersistedChat);
    logger.info('chat', 'clear local thread', { sessionId });
  };

  /**
   * Regenerate:
   * - If target is assistant: drop this + following, re-answer based on prior user turn
   * - If target is user: drop following messages, re-answer that user prompt
   */
  const onRegenerate = async (id: string) => {
    if (busy) return;
    const idx = msgs.findIndex((m) => m.id === id);
    if (idx < 0) return;

    let userText = '';
    let cutAt = idx;

    if (msgs[idx].role === 'assistant') {
      let u = idx - 1;
      while (u >= 0 && msgs[u].role !== 'user') u--;
      if (u < 0) {
        logger.warn('chat', 'regen: no user message before assistant');
        return;
      }
      userText = msgs[u].content;
      cutAt = u + 1;
    } else if (msgs[idx].role === 'user') {
      userText = msgs[idx].content;
      cutAt = idx + 1;
    } else {
      return;
    }

    const history = msgs.slice(0, cutAt);
    let historyBeforeUser = history;
    if (history.length && history[history.length - 1].role === 'user') {
      historyBeforeUser = history.slice(0, -1);
    }

    setMsgs(history);
    setBusy(true);
    logger.info('chat', 'regenerate', { id, userLen: userText.length });

    try {
      const assistant = await callModel(historyBeforeUser, userText);
      setMsgs((prev) => [...prev, assistant]);
      // D8: 重答完成同样通知画布增量同步
      setSyncNonce((n) => n + 1);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      push({ role: 'system', content: humanizeApiError(e) });
      logger.error('chat', 'regen failed', { error: msg });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        canvasOpen ? 'chat-layout-with-canvas' : 'chat-layout-plain'
      }
    >
      <div className="chat-main-col">
        <div id="msg-container">
          <div className="msg-wrap">
            {msgs.length === 0 && (
              <div className="msg-empty">
                {mode === 'interactions'
                  ? `Agent（${getSession().agent}）：同会话会续接沙箱与对话上下文；「清空」后才新环境。`
                  : `Chat / New API（${getSession().agent}）：带完整消息历史的补全。`}
                <div className="small muted" style={{ marginTop: 8 }}>
                  顶部可刷新模型列表；消息本机持久化。Key 在服务端。Agent
                  产出文件可在右侧「沙箱画布」同步预览。
                </div>
                {envId && (
                  <div className="small muted" style={{ marginTop: 8 }}>
                    当前沙箱 env: {envId}
                  </div>
                )}
              </div>
            )}
            {msgs.length > 200 && !showAllMsgs && (
              <div style={{ textAlign: 'center', padding: '16px 0' }}>
                <button
                  className="btn btn-outline-secondary btn-sm rounded-pill"
                  onClick={() => setShowAllMsgs(true)}
                >
                  显示更早的 {msgs.length - 200} 条历史记录
                </button>
              </div>
            )}
            {(showAllMsgs ? msgs : msgs.slice(-200)).map((m) => (
              <ChatMessage
                key={m.id}
                msg={m}
                busy={busy}
                onEditSave={onEditSave}
                onRegenerate={(id) => void onRegenerate(id)}
                onReset={onReset}
              />
            ))}
            {busy && (
              <div className="msg-row assistant">
                <div className="msg-header">
                  <div className="avatar-dot">AI</div>
                  <span className="msg-nickname">Antigravity</span>
                </div>
                <div className="msg-bubble muted" style={{ borderLeft: '3px solid var(--primary-color, #0d6efd)', paddingLeft: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 }}>
                    <span className="spinner-grow spinner-grow-sm text-primary" role="status" style={{ width: 10, height: 10 }} />
                    <span>{agentStatus || '⚡ 沙盒交互启动中…'}</span>
                  </div>
                  {liveInteractionId && (
                    <div
                      className="small"
                      style={{ marginTop: 4, opacity: 0.6, fontSize: 11 }}
                    >
                      Interaction ID: {liveInteractionId}
                    </div>
                  )}
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        <div id="input-area">
          <div className="input-wrap-outer">
            <div className="input-box" style={{ overflow: 'hidden' }}>
              {attachments.length > 0 && (
                <div
                  className="attachments-preview-bar"
                  style={{
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                    padding: '8px 12px',
                    background: 'var(--bg-tertiary, #f8f9fa)',
                    borderBottom: '1px solid var(--border-color, #eee)',
                  }}
                >
                  {attachments.map((file) => (
                    <div
                      key={file.id}
                      className="attachment-chip"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 10px',
                        background: '#ffffff',
                        border: '1px solid var(--border-color, #e0e0e0)',
                        borderRadius: 16,
                        fontSize: 12,
                        boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                      }}
                    >
                      {file.previewUrl ? (
                        <img
                          src={file.previewUrl}
                          alt={file.name}
                          style={{ width: 18, height: 18, borderRadius: 3, objectFit: 'cover' }}
                        />
                      ) : (
                        <i className={getFileIcon(file.name)} style={{ fontSize: 14, color: '#3b82f6' }} />
                      )}
                      <span
                        style={{
                          fontWeight: 500,
                          maxWidth: 140,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {file.name}
                      </span>
                      <span className="muted" style={{ fontSize: 10 }}>
                        ({(file.size / 1024).toFixed(0)}KB)
                      </span>
                      {file.status === 'loading' ? (
                        <span style={{ fontSize: 10, color: '#f59e0b', fontWeight: 600 }}>{file.progress}%</span>
                      ) : (
                        <button
                          type="button"
                          style={{
                            border: 'none',
                            background: 'none',
                            cursor: 'pointer',
                            padding: 0,
                            marginLeft: 2,
                            color: '#999',
                          }}
                          onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== file.id))}
                          title="移除此附件"
                        >
                          <i className="bi bi-x" style={{ fontSize: 14 }} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="input-row">
                <button
                  type="button"
                  className={`tool-btn${mode === 'interactions' ? ' active' : ''}`}
                  title="Interactions 有状态（需选择 Agent 模型）"
                  onClick={() => {
                    setMode('interactions');
                    setSession({ chatMode: 'interactions' });
                  }}
                >
                  <i className="bi bi-cpu" />
                </button>
                <button
                  type="button"
                  className={`tool-btn${mode === 'chat' ? ' active' : ''}`}
                  title="Chat 无状态（New API 模型）"
                  onClick={() => {
                    setMode('chat');
                    setSession({ chatMode: 'chat' });
                  }}
                >
                  <i className="bi bi-lightning" />
                </button>
                <input
                  type="file"
                  ref={fileInputRef}
                  style={{ display: 'none' }}
                  onChange={handleFileUpload}
                />
                <textarea
                  id="chat-input"
                  ref={taRef}
                  rows={1}
                  placeholder={
                    mode === 'interactions'
                      ? '发送到 /v1beta/interactions（Enter 发送，可点 📎 按钮直接上传项目/文件）'
                      : '发送到 /v1/chat/completions'
                  }
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    autosize();
                  }}
                  onKeyDown={(e) => {
                    // D2: 中文输入法 Enter 上屏候选词时不发送
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <button
                  type="button"
                  className="send-btn upload-btn"
                  style={{ marginRight: 6, background: 'transparent', color: 'var(--text-muted, #888)' }}
                  onClick={() => fileInputRef.current?.click()}
                  title="上传本地代码/数据/项目压缩包到沙盒"
                >
                  <i className="bi bi-paperclip" style={{ fontSize: 18 }} />
                </button>
                {busy ? (
                  <button
                    type="button"
                    className="send-btn stop-btn"
                    onClick={() => void stop()}
                    title="停止生成 / 取消 Agent"
                  >
                    <i className="bi bi-stop-fill" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="send-btn"
                    disabled={busy || (!input.trim() && attachments.length === 0)}
                    onClick={() => void send()}
                    title="发送"
                  >
                    <i className="bi bi-send-fill" />
                  </button>
                )}
              </div>
              <div className="input-tools">
                <button
                  type="button"
                  className={`btn-secondary${mode === 'interactions' ? ' active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: 12, borderRadius: 12 }}
                  onClick={() => {
                    setMode('interactions');
                    setSession({ chatMode: 'interactions' });
                  }}
                >
                  <i className="bi bi-cpu" /> Interactions
                </button>
                <button
                  type="button"
                  className={`btn-secondary${mode === 'chat' ? ' active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: 12, borderRadius: 12 }}
                  onClick={() => {
                    setMode('chat');
                    setSession({ chatMode: 'chat' });
                  }}
                >
                  <i className="bi bi-lightning" /> Chat · New API
                </button>
                <button
                  type="button"
                  className={`btn-secondary${canvasOpen ? ' active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: 12, borderRadius: 12 }}
                  onClick={() => setCanvasOpen((v) => !v)}
                  title="打开/关闭沙箱文件画布（官方 Files API tar 快照）"
                >
                  <i className="bi bi-layout-sidebar-inset-reverse" /> 沙箱画布
                  {envId ? ' · 有 env' : ''}
                </button>
                {msgs.length > 0 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{
                      padding: '4px 10px',
                      fontSize: 12,
                      borderRadius: 12,
                    }}
                    onClick={clearLocalThread}
                    title="清空本会话本地消息"
                  >
                    <i className="bi bi-trash" /> 清空本会话
                  </button>
                )}
                {envId && (
                  <span className="muted small">
                    env: {envId.slice(0, 16)}…
                  </span>
                )}
              </div>
            </div>
            <div className="input-hint">
              沙箱文件经网关 GET /api/v1/environments/:id/snapshot 下载（官方
              Files API）。消息可导出 MD·PNG·PDF · 本地持久化
            </div>
          </div>
        </div>
      </div>

      <SandboxCanvas
        envId={envId}
        keyId={envKeyId}
        open={canvasOpen}
        onClose={() => setCanvasOpen(false)}
        autoSync
        syncNonce={syncNonce}
      />
    </div>
  );
}
