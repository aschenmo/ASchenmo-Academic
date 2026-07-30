import { useEffect, useRef, useState } from 'react';
import {
  copyRendered,
  copyText,
  downloadElementPdf,
  downloadElementPng,
  downloadText,
} from '../lib/export';
import { showToast } from '../lib/toast';
import { logger } from '../lib/logger';
import { extractVizSpecFromMarkdown } from '../lib/vizExtract';
import { publishViz } from '../lib/vizBus';

export type MessageActionsProps = {
  role: 'user' | 'assistant' | 'system';
  rawContent: string;
  bubbleRef: React.RefObject<HTMLElement | null>;
  disabled?: boolean;
  onEdit?: () => void;
  onRegenerate?: () => void;
  onReset?: () => void;
};

export function MessageActions({
  role,
  rawContent,
  bubbleRef,
  disabled,
  onEdit,
  onRegenerate,
  onReset,
}: MessageActionsProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const onDoc = (ev: MouseEvent) => {
      if (!rootRef.current?.contains(ev.target as Node)) setExportOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [exportOpen]);

  const run = async (key: string, fn: () => Promise<void>, okMsg?: string) => {
    if (disabled || busy) return;
    setBusy(key);
    try {
      await fn();
      if (okMsg) showToast(okMsg, 'ok');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      showToast(msg || '操作失败', 'err');
      logger.error('msg-action', key, { error: msg });
    } finally {
      setBusy(null);
      setExportOpen(false);
    }
  };

  return (
    <div className="msg-actions-bar" ref={rootRef}>
      <div className="msg-actions-inner">
        <button
          type="button"
          className="msg-act"
          disabled={!!disabled}
          onClick={() =>
            void run(
              'raw',
              async () => {
                await copyText(rawContent);
              },
              '已复制原文',
            )
          }
        >
          <i className="bi bi-clipboard" />
          原文
        </button>

        <button
          type="button"
          className="msg-act"
          disabled={!!disabled}
          onClick={() =>
            void run(
              'fmt',
              async () => {
                const el = bubbleRef.current;
                const plain = el?.innerText ?? rawContent;
                const html = el?.innerHTML
                  ? `<div>${el.innerHTML}</div>`
                  : `<pre>${rawContent}</pre>`;
                await copyRendered(plain, html);
              },
              '已复制渲染内容',
            )
          }
        >
          <i className="bi bi-clipboard-check" />
          复制
        </button>

        <div className="msg-act-split" />

        <div className="msg-act-dropdown">
          <button
            type="button"
            className={`msg-act${exportOpen ? ' active' : ''}`}
            disabled={!!disabled}
            onClick={() => setExportOpen((v) => !v)}
          >
            <i className="bi bi-download" />
            导出
            <i className="bi bi-chevron-up" style={{ fontSize: 10 }} />
          </button>
          {exportOpen && (
            <div className="msg-act-menu up">
              <button
                type="button"
                onClick={() =>
                  void run(
                    'md',
                    async () => {
                      downloadText(
                        rawContent,
                        `msg-${role}-${Date.now()}.md`,
                        'text/markdown',
                      );
                    },
                    '已导出 Markdown',
                  )
                }
              >
                <i className="bi bi-filetype-md" /> Markdown (.md)
              </button>
              <button
                type="button"
                onClick={() =>
                  void run(
                    'png',
                    async () => {
                      const el = bubbleRef.current;
                      if (!el) throw new Error('无内容可导出');
                      await downloadElementPng(
                        el,
                        `msg-${role}-${Date.now()}.png`,
                        '#FEFCF8',
                      );
                    },
                    '已导出 PNG',
                  )
                }
              >
                <i className="bi bi-image" /> 图片 (.png)
              </button>
              <button
                type="button"
                onClick={() =>
                  void run(
                    'pdf',
                    async () => {
                      const el = bubbleRef.current;
                      if (!el) throw new Error('无内容可导出');
                      await downloadElementPdf(
                        el,
                        `msg-${role}-${Date.now()}.pdf`,
                      );
                    },
                    '已导出 PDF',
                  )
                }
              >
                <i className="bi bi-file-earmark-pdf" /> PDF (.pdf)
              </button>
            </div>
          )}
        </div>

        <div className="msg-act-split" />

        {onEdit && (
          <button
            type="button"
            className="msg-act"
            disabled={!!disabled}
            onClick={() => {
              onEdit();
              showToast('已进入编辑模式', 'info');
            }}
          >
            <i className="bi bi-pencil" />
            编辑
          </button>
        )}

        {(rawContent.includes('【附带上传的文件/项目】') || rawContent.includes('【上传的文件/项目】') || rawContent.includes('📎 上传了')) && (
          <button
            type="button"
            className="msg-act"
            style={{ color: 'var(--primary-color, #3b82f6)', fontWeight: 600 }}
            disabled={!!disabled}
            onClick={() => {
              let text = rawContent;
              const idx = rawContent.indexOf('【');
              if (idx !== -1) {
                text = rawContent.slice(idx);
              }
              const w = window.open('', '_blank', 'width=700,height=600');
              if (w) {
                w.document.write(`
                  <html>
                    <head>
                      <title>发送给大模型的文件/代码内容</title>
                      <style>
                        body { font-family: system-ui, sans-serif; padding: 20px; line-height: 1.6; background: #fafafa; color: #333; }
                        pre { background: #1e1e1e; color: #d4d4d4; padding: 16px; border-radius: 8px; overflow-x: auto; font-family: monospace; }
                        h2 { border-bottom: 1px solid #ddd; padding-bottom: 8px; }
                      </style>
                    </head>
                    <body>
                      <h2>📎 本条消息发送给 Agent 的文件与代码内容</h2>
                      <pre>${text.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>
                    </body>
                  </html>
                `);
                w.document.close();
              }
            }}
            title="点击在新窗口查看当时发送给大模型的文件/代码全文"
          >
            <i className="bi bi-paperclip" />
            已传文件
          </button>
        )}

        {(rawContent.includes('```viz') || rawContent.includes('```plotly') || rawContent.includes('Plotly.newPlot')) && (
          <button
            type="button"
            className="msg-act"
            style={{ color: 'var(--primary-color, #3b82f6)', fontWeight: 600 }}
            disabled={!!disabled}
            onClick={() => {
              const specs = extractVizSpecFromMarkdown(rawContent);
              if (specs.length > 0) {
                specs.forEach(spec => publishViz({ spec, source: 'chat' }));
                showToast(`已提取 ${specs.length} 个图表，即将打开 Viz Studio`, 'ok');
              } else {
                showToast('未提取到合法的图表数据，可能数据过大或格式不正确', 'err');
              }
            }}
          >
            <i className="bi bi-bar-chart-line" />
            📊 在科研图表中打开
          </button>
        )}

        {role === 'assistant' && onReset && (
          <button
            type="button"
            className="msg-act"
            disabled={!!disabled || !!busy}
            onClick={() => {
              onReset();
              showToast('已重置为原始回复', 'ok');
            }}
          >
            <i className="bi bi-arrow-counterclockwise" />
            重置
          </button>
        )}

        {role === 'assistant' && onRegenerate && (
          <button
            type="button"
            className="msg-act primary"
            disabled={!!disabled || !!busy}
            onClick={() => {
              showToast('正在重新生成…', 'info');
              onRegenerate();
            }}
          >
            <i className="bi bi-arrow-repeat" />
            重答
          </button>
        )}

        {busy && <span className="msg-act-busy">处理中…</span>}
      </div>
    </div>
  );
}
