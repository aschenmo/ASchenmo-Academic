import { getConfig } from '../stores/session';

export type SseHandlers = {
  onEvent?: (event: string, data: unknown, id?: string) => void;
  onError?: (err: unknown) => void;
  onDone?: () => void;
};

/**
 * Subscribe to task SSE with Last-Event-ID resume support.
 * Uses fetch + ReadableStream (works with Authorization header; EventSource cannot).
 */
export async function subscribeTaskEvents(
  taskId: string,
  handlers: SseHandlers,
  opts?: { lastEventId?: string; signal?: AbortSignal },
): Promise<void> {
  const cfg = getConfig();
  const url = `${cfg.baseUrl.replace(/\/$/, '')}/api/v1/tasks/${taskId}/events`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.token}`,
    Accept: 'text/event-stream',
  };
  if (opts?.lastEventId) headers['Last-Event-ID'] = opts.lastEventId;

  const res = await fetch(url, { headers, signal: opts?.signal });
  if (!res.ok || !res.body) {
    handlers.onError?.(new Error(`SSE HTTP ${res.status}`));
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventName = 'message';
  let eventId = '';
  let dataLines: string[] = [];

  const flush = () => {
    if (!dataLines.length) {
      eventName = 'message';
      eventId = '';
      return;
    }
    const raw = dataLines.join('\n');
    dataLines = [];
    let parsed: unknown = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // keep string
    }
    handlers.onEvent?.(eventName, parsed, eventId || undefined);
    eventName = 'message';
    eventId = '';
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line === '') {
          flush();
          continue;
        }
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('id:')) {
          eventId = line.slice(3).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
    }
    flush();
    handlers.onDone?.();
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') {
      handlers.onDone?.();
      return;
    }
    handlers.onError?.(e);
  }
}
