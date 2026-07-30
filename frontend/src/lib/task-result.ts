/**
 * Helpers shared by Workflow + inline task runners.
 */

export function extractUpstreamOutput(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const p = payload as Record<string, unknown>;

  if (typeof p.output_text === 'string' && p.output_text.trim()) {
    return p.output_text.trim();
  }

  const parts: string[] = [];
  const steps = p.steps;
  if (Array.isArray(steps)) {
    for (const step of steps) {
      if (!step || typeof step !== 'object') continue;
      const s = step as Record<string, unknown>;
      if (s.type === 'model_output' || s.type === 'text') {
        const content = s.content;
        if (Array.isArray(content)) {
          for (const c of content) {
            if (
              c &&
              typeof c === 'object' &&
              (c as { type?: string }).type === 'text' &&
              typeof (c as { text?: string }).text === 'string'
            ) {
              parts.push((c as { text: string }).text);
            }
          }
        }
        if (typeof s.text === 'string') parts.push(s.text);
      }
      // Deep Research sometimes nests outputs
      if (typeof s.summary === 'string') parts.push(s.summary);
      if (Array.isArray(s.summary)) {
        for (const item of s.summary) {
          if (
            item &&
            typeof item === 'object' &&
            typeof (item as { text?: string }).text === 'string'
          ) {
            parts.push((item as { text: string }).text);
          }
        }
      }
    }
  }

  if (parts.length) return parts.join('\n\n').trim();

  // last resort: short JSON
  try {
    return JSON.stringify(p, null, 2).slice(0, 8000);
  } catch {
    return '';
  }
}

export function isTerminalUpstreamStatus(status: string): boolean {
  return ['completed', 'succeeded', 'failed', 'cancelled', 'error'].includes(
    status.toLowerCase(),
  );
}

export function isSuccessUpstreamStatus(status: string): boolean {
  return ['completed', 'succeeded'].includes(status.toLowerCase());
}
