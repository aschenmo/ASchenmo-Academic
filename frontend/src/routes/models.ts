import { Hono } from 'hono';
import type { Env, AppVariables } from '../env';
import { ProviderRouter } from '../services/provider-router';
import { MODEL_CHAINS } from '../lib/model-policy';
import {
  AGENT_ANTIGRAVITY,
  AGENT_DEEP_RESEARCH,
  AGENT_DEEP_RESEARCH_MAX,
} from '../adapters/gemini-interactions';

const models = new Hono<{ Bindings: Env; Variables: AppVariables }>();

export type CatalogModel = {
  id: string;
  object: 'model';
  created: number;
  owned_by: string;
  /** chat | agent | embedding | web */
  kind: 'chat' | 'agent' | 'embedding' | 'web';
  /** new-api | gateway | static */
  provider: string;
  /** short UI label */
  label?: string;
  /** free-tier hint */
  note?: string;
};

const STATIC_AGENTS: CatalogModel[] = [
  {
    id: AGENT_ANTIGRAVITY,
    object: 'model',
    created: 0,
    owned_by: 'google-managed-agents',
    kind: 'agent',
    provider: 'gateway',
    label: 'Antigravity（沙箱 Agent）',
    note: 'Interactions · 代码/文件/网页 · 不经 New API chat',
  },
  {
    id: AGENT_DEEP_RESEARCH,
    object: 'model',
    created: 0,
    owned_by: 'google-managed-agents',
    kind: 'agent',
    provider: 'gateway',
    label: 'Deep Research',
    note: '长时调研 Agent · 建议走长任务',
  },
  {
    id: AGENT_DEEP_RESEARCH_MAX,
    object: 'model',
    created: 0,
    owned_by: 'google-managed-agents',
    kind: 'agent',
    provider: 'gateway',
    label: 'Deep Research Max',
    note: '更深调研 · 更耗 token',
  },
];

function classifyNewApiId(id: string): CatalogModel['kind'] {
  const low = id.toLowerCase();
  if (low.includes('embed')) return 'embedding';
  if (low.includes('2.5-flash') && !low.includes('image') && !low.includes('tts')) {
    return 'web';
  }
  // agents mistakenly listed on New API should not be chat
  if (low.includes('deep-research') || low.includes('antigravity')) {
    return 'agent';
  }
  return 'chat';
}

function noteFor(id: string, kind: CatalogModel['kind']): string | undefined {
  if (kind === 'embedding') return 'Embedding · 默认 gemini-embedding-2';
  if (kind === 'web') return '联网向 · 较低 RPM（约 5）';
  if (kind === 'chat' && id.includes('3.1-flash-lite')) {
    return '日常对话默认 · RPM≈15 / RPD≈500';
  }
  if (kind === 'agent') return 'Managed Agent';
  return undefined;
}

/**
 * GET /v1/models — OpenAI-compatible list (Cherry-style pull).
 * Merges: Managed Agents (gateway) + New API catalog (+ policy chains as fallback).
 */
models.get('/', async (c) => {
  const router = new ProviderRouter(c.env);
  const created = Math.floor(Date.now() / 1000);
  const byId = new Map<string, CatalogModel>();

  // 1) Always include gateway agents first (stable)
  for (const a of STATIC_AGENTS) {
    byId.set(a.id, { ...a, created });
  }

  // 2) Pull from New API when configured
  const newApi = router.newApiRoute();
  let newApiOk = false;
  let newApiError: string | undefined;
  if (newApi) {
    try {
      const url = `${newApi.baseUrl.replace(/\/$/, '')}/models`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${newApi.apiKey}` },
      });
      if (!res.ok) {
        const t = await res.text().catch(() => '');
        newApiError = `New API models ${res.status}: ${t.slice(0, 120)}`;
      } else {
        const json = (await res.json()) as {
          data?: Array<{ id?: string; owned_by?: string; created?: number }>;
        };
        for (const m of json.data ?? []) {
          const id = (m.id ?? '').trim();
          if (!id) continue;
          // Skip agents if New API still lists them — we already add gateway agents
          if (
            id.includes('antigravity') ||
            id.includes('deep-research')
          ) {
            continue;
          }
          const kind = classifyNewApiId(id);
          byId.set(id, {
            id,
            object: 'model',
            created: m.created ?? created,
            owned_by: m.owned_by ?? 'new-api',
            kind,
            provider: 'new-api',
            label: id,
            note: noteFor(id, kind),
          });
        }
        newApiOk = true;
      }
    } catch (e) {
      newApiError = e instanceof Error ? e.message : String(e);
    }
  }

  // 3) Ensure policy defaults exist even if New API omitted them
  for (const id of MODEL_CHAINS.chat) {
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        object: 'model',
        created,
        owned_by: 'policy',
        kind: 'chat',
        provider: newApiOk ? 'new-api' : 'static',
        label: id,
        note: noteFor(id, 'chat'),
      });
    }
  }
  for (const id of MODEL_CHAINS.web) {
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        object: 'model',
        created,
        owned_by: 'policy',
        kind: 'web',
        provider: newApiOk ? 'new-api' : 'static',
        label: id,
        note: noteFor(id, 'web'),
      });
    }
  }
  for (const id of MODEL_CHAINS.embedding) {
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        object: 'model',
        created,
        owned_by: 'policy',
        kind: 'embedding',
        provider: newApiOk ? 'new-api' : 'static',
        label: id,
        note: noteFor(id, 'embedding'),
      });
    }
  }

  // Sort: agents → chat defaults → rest chat → web → embedding
  const rank = (m: CatalogModel) => {
    if (m.kind === 'agent') return 0;
    if (m.id === 'gemini-3.1-flash-lite' || m.id === 'gemini-3.1-flash-lite-preview')
      return 1;
    if (m.kind === 'chat') return 2;
    if (m.kind === 'web') return 3;
    if (m.kind === 'embedding') return 4;
    return 5;
  };

  const data = [...byId.values()].sort((a, b) => {
    const d = rank(a) - rank(b);
    if (d !== 0) return d;
    return a.id.localeCompare(b.id);
  });

  // OpenAI-compatible body + extra meta for desktop
  return c.json({
    object: 'list',
    data,
    meta: {
      new_api: newApiOk,
      new_api_base: c.env.NEW_API_BASE_URL?.replace(/\/$/, '') ?? null,
      new_api_error: newApiError,
      default_chat: router.defaultChatModel(
        newApiOk ? 'new-api' : 'gemini',
      ),
      default_agent: AGENT_ANTIGRAVITY,
      default_embedding: router.defaultEmbeddingModel(),
      count: data.length,
    },
  });
});

export default models;
