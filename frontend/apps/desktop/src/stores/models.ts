import { load, save } from '../lib/storage';
import { listModels, type CatalogModel, type ModelsResponse } from '../api/models';
import { logger } from '../lib/logger';

const CACHE_KEY = 'models_catalog';

export type ModelsCache = {
  fetchedAt: string;
  data: CatalogModel[];
  meta?: ModelsResponse['meta'];
};

const FALLBACK: CatalogModel[] = [
  {
    id: 'antigravity-preview-05-2026',
    kind: 'agent',
    provider: 'gateway',
    label: 'Antigravity（沙箱 Agent）',
  },
  {
    id: 'deep-research-preview-04-2026',
    kind: 'agent',
    provider: 'gateway',
    label: 'Deep Research',
  },
  {
    id: 'gemini-3.1-flash-lite',
    kind: 'chat',
    provider: 'new-api',
    label: 'gemini-3.1-flash-lite',
    note: '日常对话默认',
  },
  {
    id: 'gemini-embedding-2',
    kind: 'embedding',
    provider: 'new-api',
    label: 'gemini-embedding-2',
  },
];

export function getCachedModels(): ModelsCache {
  return load<ModelsCache>(CACHE_KEY, {
    fetchedAt: '',
    data: FALLBACK,
  });
}

export function setCachedModels(cache: ModelsCache): void {
  save(CACHE_KEY, cache);
}

/** Pull from gateway; on failure keep cache/fallback. */
export async function refreshModels(): Promise<ModelsCache> {
  try {
    const res = await listModels();
    const data = (res.data ?? []).map((m) => ({
      ...m,
      kind: m.kind ?? 'chat',
      provider: m.provider ?? 'unknown',
    }));
    const cache: ModelsCache = {
      fetchedAt: new Date().toISOString(),
      data: data.length ? data : FALLBACK,
      meta: res.meta,
    };
    setCachedModels(cache);
    logger.info('models', 'refreshed', {
      count: cache.data.length,
      new_api: res.meta?.new_api,
    });
    return cache;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.error('models', 'refresh failed', { error: msg });
    const prev = getCachedModels();
    if (prev.data.length) return prev;
    return { fetchedAt: '', data: FALLBACK, meta: { new_api_error: msg } };
  }
}

export function findModel(
  id: string,
  list?: CatalogModel[],
): CatalogModel | undefined {
  const data = list ?? getCachedModels().data;
  return data.find((m) => m.id === id);
}
