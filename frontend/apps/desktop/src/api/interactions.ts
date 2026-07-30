import { apiFetch, apiJson, ApiError } from './client';
import { getSession } from '../stores/session';
import { logger } from '../lib/logger';

export type InteractionResult = {
  id?: string;
  status?: string;
  state?: string;
  environment_id?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
    summary?: Array<{ type?: string; text?: string }>;
  }>;
  output_text?: string;
  error?: unknown;
  [key: string]: unknown;
};

const TERMINAL = new Set([
  'completed',
  'succeeded',
  'failed',
  'cancelled',
  'error',
  'complete',
]);

export function extractOutputText(payload: InteractionResult): string {
  if (typeof payload.output_text === 'string' && payload.output_text) {
    return payload.output_text;
  }
  const parts: string[] = [];
  for (const step of payload.steps ?? []) {
    if (step.type === 'model_output') {
      for (const c of step.content ?? []) {
        if (c.type === 'text' && c.text) parts.push(c.text);
      }
    }
  }
  if (parts.length) return parts.join('\n');
  if (payload.error) {
    try {
      return typeof payload.error === 'string'
        ? payload.error
        : JSON.stringify(payload.error, null, 2);
    } catch {
      /* fallthrough */
    }
  }
  return JSON.stringify(payload, null, 2).slice(0, 4000);
}

function interactionStatus(data: InteractionResult): string {
  return String(data.status ?? data.state ?? 'unknown').toLowerCase();
}

function isTerminal(status: string): boolean {
  return TERMINAL.has(status.toLowerCase());
}

function isSuccess(status: string): boolean {
  const s = status.toLowerCase();
  return s === 'completed' || s === 'succeeded' || s === 'complete';
}

export function looksLikeLongAgentJob(input: string): boolean {
  const t = input.toLowerCase();
  return (
    t.includes('sleep 600') ||
    t.includes('sleep600') ||
    /sleep\s+[3-9]\d{2,}/.test(t) ||
    /睡眠\s*\d+\s*秒/.test(input) ||
    t.includes('disktest') ||
    t.includes('写入测试') ||
    t.includes('直到失败或写满') ||
    t.includes('10gb') ||
    /count=1024/.test(t) ||
    t.includes('压力测试') ||
    t.includes('完整原始输出')
  );
}

async function getInteraction(
  id: string,
  ownerKeyId?: string | null,
  sessionId?: string,
): Promise<InteractionResult> {
  const headers: Record<string, string> = {};
  if (ownerKeyId) {
    headers['X-Interaction-Key-Id'] = ownerKeyId;
    headers['X-Key-Id'] = ownerKeyId;
  }
  return apiJson<InteractionResult>(
    `/v1beta/interactions/${encodeURIComponent(id)}`,
    { method: 'GET', session: true, headers, sessionId },
  );
}

/**
 * Create agent interaction with background + poll.
 * Pass abortSignal to cancel polling when user clears / re-sends.
 * forceNewSandbox: never chain previous in_progress interaction.
 */
export async function createInteraction(
  input: string | Array<Record<string, unknown>>,
  opts?: {
    stream?: boolean;
    agent?: string;
    sync?: boolean;
    pollMs?: number;
    maxWaitMs?: number;
    /** Start fresh sandbox (avoid Precondition when previous job still running) */
    forceNewSandbox?: boolean;
    abortSignal?: AbortSignal;
    onProgress?: (info: {
      status: string;
      elapsedMs: number;
      interactionId: string;
      stepSummary?: string;
    }) => void;
  },
): Promise<{ data: InteractionResult; headers: Headers }> {
  const session = getSession();
  // D3: 固定本次会话 id —— 轮询期间用户切换会话时，旧轮询不得携带新会话的 X-Session-Id
  const pinnedSessionId = session.sessionId;
  const agent = opts?.agent ?? session.agent;
  // D1: input 可能是结构化 part 数组（text + image），长任务探测只看文本部分
  const inputText =
    typeof input === 'string'
      ? input
      : input
          .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
          .map((p) => String(p.text))
          .join('\n');
  const longJob = looksLikeLongAgentJob(inputText);
  const useBackground = opts?.sync !== true;
  // Default false: continue previous_interaction + same sandbox when gateway allows.
  // Pass forceNewSandbox:true after「清空」or when previous job still running caused issues.
  const forceNew = opts?.forceNewSandbox === true;

  const body: Record<string, unknown> = {
    agent,
    input,
    stream: opts?.stream === true,
    // Let gateway inject environment_id when continuing; only force remote when forceNew
    ...(forceNew ? { environment: 'remote', force_new_sandbox: true } : {}),
  };

  if (useBackground) {
    body.background = true;
    body.store = true;
  }

  logger.info('chat', 'interactions create', {
    agent,
    background: useBackground,
    longJob,
    forceNew,
    len: inputText.length,
    parts: typeof input === 'string' ? 1 : input.length,
  });

  if (opts?.abortSignal?.aborted) {
    throw new ApiError(499, 'CANCELLED', '已取消');
  }

  const res = await apiFetch('/v1beta/interactions', {
    method: 'POST',
    body,
    session: true,
    sessionId: pinnedSessionId,
    signal: opts?.abortSignal,
    headers: forceNew ? { 'X-Force-New-Sandbox': '1' } : undefined,
  });

  // Note: gateway still auto-falls back to fresh sandbox if previous is in_progress

  if (!res.ok) {
    const text = await res.text();
    let msg = text;
    let details: unknown;
    try {
      const j = JSON.parse(text) as {
        error?: { message?: string; code?: string; details?: unknown };
      };
      msg = j.error?.message ?? text;
      details = j.error?.details;
      if (/precondition/i.test(msg)) {
        msg =
          `${msg}\n\n原因：上一次 Agent 任务还在跑（in_progress），不能串到同一会话。` +
          `请等当前任务结束，或点「清空本会话」后等 1 秒再发（会强制新沙箱）。`;
      }
      if (res.status === 502 || res.status === 503 || /unavailable/i.test(msg)) {
        msg =
          `${msg}\n\n提示：长脚本请保持后台轮询；或改用「长任务」页 agent_run。`;
      }
      throw new ApiError(
        res.status,
        j.error?.code ?? 'HTTP_ERROR',
        msg,
        details,
      );
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(res.status, 'HTTP_ERROR', msg);
    }
  }

  let data = (await res.json()) as InteractionResult;
  const headers = res.headers;
  const ownerKeyId = headers.get('X-Key-Id');
  const interactionId =
    headers.get('X-Interaction-Id') ??
    (typeof data.id === 'string' ? data.id : undefined) ??
    (typeof data.interaction_id === 'string'
      ? String(data.interaction_id)
      : undefined);

  if (!useBackground || !interactionId) {
    return { data, headers };
  }

  let status = interactionStatus(data);
  if (isTerminal(status)) {
    return { data, headers };
  }

  const pollMs = opts?.pollMs ?? (longJob ? 8000 : 4000);
  const maxWaitMs = opts?.maxWaitMs ?? (longJob ? 30 * 60_000 : 12 * 60_000);
  const t0 = Date.now();
  let notFoundStreak = 0;
  // Background jobs often 404 for a few seconds before becoming readable
  const soft404WindowMs = 45_000;

  logger.info('chat', 'interactions poll start', {
    interactionId,
    ownerKeyId,
    status,
    maxWaitMs,
  });
  // Expose id immediately for Stop button
  opts?.onProgress?.({ status, elapsedMs: 0, interactionId });

  // brief settle before first poll
  await new Promise((r) => setTimeout(r, 1500));

  while (Date.now() - t0 < maxWaitMs) {
    if (opts?.abortSignal?.aborted) {
      throw new ApiError(499, 'CANCELLED', '已停止', {
        interaction_id: interactionId,
      });
    }
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => resolve(), pollMs);
      opts?.abortSignal?.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          reject(
            new ApiError(499, 'CANCELLED', '轮询已取消', {
              interaction_id: interactionId,
            }),
          );
        },
        { once: true },
      );
    });

    try {
      data = await getInteraction(interactionId, ownerKeyId, pinnedSessionId);
      notFoundStreak = 0;
      status = interactionStatus(data);

      let stepSummary = '';
      if (Array.isArray(data.steps) && data.steps.length > 0) {
        const lastStep = data.steps[data.steps.length - 1] as Record<string, any>;
        const stepNum = data.steps.length;
        const toolName = lastStep.tool_call?.name || lastStep.name || (lastStep.type !== 'thought' ? lastStep.type : undefined);
        if (toolName) {
          stepSummary = `⚙️ [步骤 ${stepNum}] 正在执行工具: ${toolName}`;
        } else {
          stepSummary = `🧠 [步骤 ${stepNum}] 思考分析与代码推导中...`;
        }
      } else if (status === 'in_progress' || status === 'working') {
        stepSummary = `⚡ 沙盒容器运行中 (${Math.round((Date.now() - t0) / 1000)}s)...`;
      }

      opts?.onProgress?.({
        status,
        elapsedMs: Date.now() - t0,
        interactionId,
        stepSummary,
      });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CANCELLED') throw e;
      const msg = e instanceof Error ? e.message : String(e);
      const is404 =
        (e instanceof ApiError && e.status === 404) ||
        /not found|NOT_FOUND/i.test(msg);
      if (is404) {
        notFoundStreak += 1;
        const elapsed = Date.now() - t0;
        logger.warn('chat', 'poll 404', {
          notFoundStreak,
          elapsed,
          ownerKeyId,
          error: msg,
        });
        // Soft window: background create may not be queryable yet
        if (elapsed < soft404WindowMs) {
          continue;
        }
        // After settle window: fail after 5 hard 404s
        if (notFoundStreak >= 5) {
          throw new ApiError(
            404,
            'UPSTREAM_ERROR',
            `Interaction 轮询 404（${notFoundStreak} 次）。id=${interactionId}` +
              (ownerKeyId ? ` key=${ownerKeyId}` : '') +
              `\n可能原因：后台任务未落库、Key 不匹配、或上游已删除。请点停止后「新建会话」重试。`,
            { interaction_id: interactionId, key_id: ownerKeyId },
          );
        }
        continue;
      }
      logger.warn('chat', 'poll error, retry', { error: msg });
      continue;
    }
    status = interactionStatus(data);
    const elapsedMs = Date.now() - t0;
    opts?.onProgress?.({ status, elapsedMs, interactionId });
    logger.debug('chat', 'interactions poll', { status, elapsedMs });

    if (isTerminal(status)) {
      if (!isSuccess(status)) {
        const detail = extractOutputText(data);
        throw new ApiError(
          502,
          'UPSTREAM_ERROR',
          `Agent 结束状态=${status}\n${detail.slice(0, 1500)}`,
          { interaction_id: interactionId, status },
        );
      }
      const h = new Headers(headers);
      if (data.environment_id) {
        h.set('X-Environment-Id', String(data.environment_id));
      }
      h.set('X-Interaction-Id', interactionId);
      if (ownerKeyId) h.set('X-Key-Id', ownerKeyId);
      return { data, headers: h };
    }
  }

  throw new ApiError(
    504,
    'UPSTREAM_ERROR',
    `Agent 后台任务超时（>${Math.round(maxWaitMs / 1000)}s）。interaction_id=${interactionId}`,
    { interaction_id: interactionId, status },
  );
}

/** Best-effort cancel upstream agent job (background interaction). */
export async function cancelInteraction(
  interactionId: string,
  sessionId?: string,
): Promise<void> {
  if (!interactionId) return;
  try {
    await apiJson(`/v1beta/interactions/${encodeURIComponent(interactionId)}/cancel`, {
      method: 'POST',
      body: {},
      session: true,
      sessionId,
    });
    logger.info('chat', 'interaction cancelled', { interactionId });
  } catch (e) {
    // Upstream may already be done / cancel unsupported — still stop UI poll
    logger.warn('chat', 'cancel request failed', {
      interactionId,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

export async function chatCompletions(
  messages: Array<{ role: string; content: string }>,
  model?: string,
  opts?: { signal?: AbortSignal },
): Promise<string> {
  const mid = model ?? getSession().agent ?? 'gemini-3.1-flash-lite';
  const data = await apiJson<{
    choices?: Array<{ message?: { content?: string } }>;
  }>('/v1/chat/completions', {
    method: 'POST',
    body: { model: mid, messages, stream: false },
    session: false,
    signal: opts?.signal,
  });
  return data.choices?.[0]?.message?.content ?? JSON.stringify(data);
}

