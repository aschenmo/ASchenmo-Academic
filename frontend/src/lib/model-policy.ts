/**
 * Model roles aligned with free-tier Gemini quotas (user-confirmed):
 *
 * - chat (default): Gemini 3.1 Flash Lite — RPM 15 / TPM 250K / RPD 500
 * - web:            Gemini 2.5 Flash / Flash Lite — RPM 5 / TPM 250K / RPD 20
 * - embedding:      Gemini Embedding 2 — RPM 100 / TPM 30K / RPD 1K
 *
 * Key rotation across multiple free keys is New API's job.
 * When a *model* is rate-limited / unavailable (429/503), the gateway
 * retries alternate models in the same role chain.
 */

export type ModelRole = 'chat' | 'web' | 'embedding';

/** Preferred official OpenAI-compat IDs as registered in New API. */
export const MODEL_CHAINS: Record<ModelRole, string[]> = {
  chat: [
    'gemini-3.1-flash-lite',
    'gemini-3.1-flash-lite-preview',
    'gemini-flash-lite-latest',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash',
    'gemini-3.5-flash',
  ],
  web: [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-flash-latest',
    'gemini-3.1-flash-lite',
  ],
  embedding: [
    'gemini-embedding-2',
    'gemini-embedding-2-preview',
    'gemini-embedding-001',
  ],
};

export function defaultModel(role: ModelRole): string {
  return MODEL_CHAINS[role][0];
}

/** Resolve a requested model into an ordered retry chain (requested first). */
export function modelRetryChain(
  requested: string | undefined | null,
  role: ModelRole = 'chat',
): string[] {
  const chain = MODEL_CHAINS[role];
  const req = (requested ?? '').trim();
  if (!req) return [...chain];

  // Role hints in model name
  const low = req.toLowerCase();
  let base = chain;
  if (
    low.includes('embed') ||
    role === 'embedding'
  ) {
    base = MODEL_CHAINS.embedding;
  } else if (
    low.includes('2.5-flash') ||
    low === 'web' ||
    low.endsWith(':web') ||
    role === 'web'
  ) {
    base = MODEL_CHAINS.web;
  }

  // Strip role suffixes like ":web"
  const clean = req.replace(/:web$/i, '').trim() || base[0];
  const rest = base.filter((m) => m !== clean);
  return [clean, ...rest];
}

export function isRetryableUpstreamStatus(status: number): boolean {
  return status === 429 || status === 503 || status === 502;
}

/** Detect New API / Gemini "no channel / rate limit / high demand" bodies. */
export function isRetryableUpstreamBody(body: string): boolean {
  const t = body.toLowerCase();
  return (
    t.includes('rate') ||
    t.includes('quota') ||
    t.includes('high demand') ||
    t.includes('unavailable') ||
    t.includes('no available channel') ||
    t.includes('resource_exhausted') ||
    t.includes('overloaded') ||
    t.includes('429') ||
    t.includes('503')
  );
}
