/** Parameters forbidden on Gemini Interactions / Agents (cause 400). */
export const FORBIDDEN_GENERATION_PARAMS = [
  'temperature',
  'top_p',
  'top_k',
  'stop_sequences',
  'max_output_tokens',
  'response_schema',
  'response_mime_type',
] as const;

const MCP_NAME_RE = /^[a-z0-9_-]+$/;

export function stripForbiddenParams<T extends Record<string, unknown>>(
  body: T,
): { cleaned: T; stripped: string[] } {
  const cleaned = { ...body } as Record<string, unknown>;
  const stripped: string[] = [];

  for (const key of FORBIDDEN_GENERATION_PARAMS) {
    if (key in cleaned) {
      delete cleaned[key];
      stripped.push(key);
    }
  }

  // Nested generation_config style
  if (
    cleaned.generation_config &&
    typeof cleaned.generation_config === 'object' &&
    cleaned.generation_config !== null
  ) {
    const gc = { ...(cleaned.generation_config as Record<string, unknown>) };
    for (const key of FORBIDDEN_GENERATION_PARAMS) {
      if (key in gc) {
        delete gc[key];
        stripped.push(`generation_config.${key}`);
      }
    }
    if (Object.keys(gc).length === 0) {
      delete cleaned.generation_config;
    } else {
      cleaned.generation_config = gc;
    }
  }

  return { cleaned: cleaned as T, stripped };
}

export function assertMcpNames(body: Record<string, unknown>): void {
  const tools = body.tools;
  if (!Array.isArray(tools)) return;

  for (const tool of tools) {
    if (!tool || typeof tool !== 'object') continue;
    const t = tool as Record<string, unknown>;
    if (t.type === 'mcp' || t.mcp_server || t.mcp) {
      const name =
        (typeof t.name === 'string' && t.name) ||
        (t.mcp && typeof t.mcp === 'object' && typeof (t.mcp as { name?: string }).name === 'string'
          ? (t.mcp as { name: string }).name
          : undefined);
      if (name && !MCP_NAME_RE.test(name)) {
        throw new Error(
          `Invalid MCP name "${name}": must match ^[a-z0-9_-]+$`,
        );
      }
    }
  }
}

export function assertSourceTargets(body: Record<string, unknown>): void {
  const env = body.environment as Record<string, unknown> | undefined;
  if (!env) return;

  const sources = env.sources ?? body.sources;
  if (!Array.isArray(sources)) return;

  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    const target = (src as { target?: string }).target;
    if (target === '/' || target === '') {
      throw new Error('environment source target must not be "/"');
    }
  }
}

export function assertBackgroundStore(body: Record<string, unknown>): void {
  if (body.background === true && body.store === false) {
    throw new Error('background=true requires store !== false');
  }
}
