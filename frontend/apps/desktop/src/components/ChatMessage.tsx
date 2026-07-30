import { useRef, useState } from 'react';
import { MarkdownBody, type MarkdownBodyHandle } from './MarkdownBody';
import { MessageActions } from './MessageActions';

export type ChatMsg = {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  /** immutable original model output for reset */
  originalContent?: string;
  meta?: string;
};

type Props = {
  msg: ChatMsg;
  busy?: boolean;
  onEditSave: (id: string, content: string) => void;
  onRegenerate?: (id: string) => void;
  onReset?: (id: string) => void;
};

export function ChatMessage({
  msg,
  busy,
  onEditSave,
  onRegenerate,
  onReset,
}: Props) {
  const bubbleRef = useRef<HTMLDivElement>(null);
  const mdRef = useRef<MarkdownBodyHandle>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(msg.content);

  const startEdit = () => {
    setDraft(msg.content);
    setEditing(true);
  };

  const saveEdit = () => {
    onEditSave(msg.id, draft);
    setEditing(false);
  };

  // For MessageActions: prefer outer bubble (includes padding) for export
  const actionBubbleRef = bubbleRef as React.RefObject<HTMLElement | null>;

  return (
    <div className={`msg-row ${msg.role}`}>
      <div className="msg-header">
        <div className={`avatar-dot${msg.role === 'user' ? ' user' : ''}`}>
          {msg.role === 'user' ? '你' : msg.role === 'system' ? '!' : 'AI'}
        </div>
        <span className="msg-nickname">
          {msg.role === 'user'
            ? '你'
            : msg.role === 'system'
              ? '系统'
              : 'Antigravity'}
        </span>
        {msg.meta && <span className="msg-meta">{msg.meta}</span>}
      </div>

      <div
        ref={bubbleRef}
        className={`msg-bubble${msg.role === 'user' ? ' msg-bubble-user' : ''}${msg.role === 'system' ? ' msg-bubble-system' : ''}`}
      >
        {editing ? (
          <div className="msg-edit-box">
            <textarea
              className="form-textarea msg-edit-ta"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={8}
            />
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setEditing(false)}
              >
                取消
              </button>
              <button type="button" className="btn-primary" onClick={saveEdit}>
                保存
              </button>
              {msg.role === 'user' && onRegenerate && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    onEditSave(msg.id, draft);
                    setEditing(false);
                    // regenerate after this user msg
                    onRegenerate(msg.id);
                  }}
                >
                  保存并重答
                </button>
              )}
            </div>
          </div>
        ) : msg.role === 'user' || msg.role === 'system' ? (
          <MarkdownBody ref={mdRef} content={msg.content} plain />
        ) : (
          <MarkdownBody ref={mdRef} content={msg.content} />
        )}
      </div>

      {!editing && msg.role !== 'system' && (
        <MessageActions
          role={msg.role}
          rawContent={msg.content}
          bubbleRef={actionBubbleRef}
          disabled={busy}
          onEdit={startEdit}
          onRegenerate={
            msg.role === 'assistant' && onRegenerate
              ? () => onRegenerate(msg.id)
              : undefined
          }
          onReset={
            msg.role === 'assistant' && onReset
              ? () => onReset(msg.id)
              : undefined
          }
        />
      )}
    </div>
  );
}
