/**
 * Search Service - IPC wrapper for search commands
 */

import { ipcInvoke } from './tauri-client';
import type {
  SearchResult,
  AcademicPaper,
  SearchOptions,
  AcademicSearchOptions,
  ConnectionTestResult,
  WebSearchEngine,
} from '../types/search';

export class SearchError extends Error {
  constructor(
    message: string,
    public code: string,
    public provider: string,
    public retryable: boolean = false
  ) {
    super(message);
    this.name = 'SearchError';
  }
}

/**
 * Search web using a specific provider
 */
export async function searchWeb(
  query: string,
  provider: string,
  options?: Partial<SearchOptions>
): Promise<SearchResult[]> {
  try {
    if (!query.trim()) {
      throw new SearchError('搜索查询不能为空', 'EMPTY_QUERY', provider, false);
    }

    const results = await ipcInvoke<SearchResult[]>('search_web', {
      query,
      provider,
      options: options || {},
    });

    return results;
  } catch (err) {
    if (err instanceof SearchError) {
      throw err;
    }

    // Network error
    if (err instanceof TypeError && err.message.includes('fetch')) {
      throw new SearchError(
        '网络连接失败，请检查网络设置',
        'NETWORK_ERROR',
        provider,
        true
      );
    }

    // Unknown error
    throw new SearchError(
      `搜索失败: ${err instanceof Error ? err.message : String(err)}`,
      'UNKNOWN_ERROR',
      provider,
      true
    );
  }
}

/**
 * Search academic papers using a specific provider
 */
export async function searchAcademic(
  query: string,
  provider: string,
  options?: Partial<AcademicSearchOptions>
): Promise<AcademicPaper[]> {
  try {
    if (!query.trim()) {
      throw new SearchError('搜索查询不能为空', 'EMPTY_QUERY', provider, false);
    }

    const results = await ipcInvoke<AcademicPaper[]>('search_academic', {
      query,
      provider,
      options: options || {},
    });

    return results;
  } catch (err) {
    if (err instanceof SearchError) {
      throw err;
    }

    throw new SearchError(
      `学术检索失败: ${err instanceof Error ? err.message : String(err)}`,
      'UNKNOWN_ERROR',
      provider,
      true
    );
  }
}

/**
 * Test search engine connection
 */
export async function testSearchConnection(
  provider: string,
  apiKey: string,
  baseUrl: string
): Promise<ConnectionTestResult> {
  return ipcInvoke<ConnectionTestResult>('test_search_connection', {
    provider,
    apiKey,
    baseUrl,
  });
}

/**
 * Search with automatic failover to backup engines
 */
export async function searchWithFailover(
  query: string,
  engines: WebSearchEngine[]
): Promise<SearchResult[]> {
  // Sort by priority and filter enabled engines with API keys
  const sorted = engines
    .filter(e => e.enabled && e.apiKey)
    .sort((a, b) => a.priority - b.priority);

  const errors: Array<{ engine: string; error: string }> = [];

  for (const engine of sorted) {
    try {
      console.info(`[SearchService] Trying ${engine.name}...`);
      const results = await searchWeb(query, engine.id);

      if (results.length > 0) {
        console.info(`[SearchService] ✅ ${engine.name} returned ${results.length} results`);
        return results;
      }

      console.warn(`[SearchService] ${engine.name} returned 0 results, trying next...`);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error(`[SearchService] ❌ ${engine.name} failed: ${errorMsg}`);
      errors.push({ engine: engine.name, error: errorMsg });

      // Don't retry on non-retryable errors
      if (err instanceof SearchError && !err.retryable) {
        continue;
      }
    }
  }

  // All engines failed
  throw new Error(
    `所有搜索引擎均失败:\n${errors.map(e => `- ${e.engine}: ${e.error}`).join('\n')}`
  );
}

/**
 * Get or set search API key
 */
export async function getSearchApiKey(provider: string): Promise<string> {
  return ipcInvoke<string>('get_search_api_key', { provider });
}

export async function setSearchApiKey(provider: string, apiKey: string): Promise<void> {
  return ipcInvoke<void>('set_search_api_key', { provider, apiKey });
}
