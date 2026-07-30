/** SSE response headers — never buffer the full body. */
export const SSE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
};

export function pipeUpstreamSse(
  upstream: Response,
  extraHeaders?: Record<string, string>,
): Response {
  if (!upstream.body) {
    return new Response(null, {
      status: upstream.status,
      headers: { ...SSE_HEADERS, ...extraHeaders },
    });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      ...SSE_HEADERS,
      ...extraHeaders,
    },
  });
}

export function formatSseEvent(opts: {
  id?: string;
  event?: string;
  data: string;
}): string {
  const lines: string[] = [];
  if (opts.id) lines.push(`id: ${opts.id}`);
  if (opts.event) lines.push(`event: ${opts.event}`);
  for (const line of opts.data.split('\n')) {
    lines.push(`data: ${line}`);
  }
  lines.push('');
  lines.push('');
  return lines.join('\n');
}
