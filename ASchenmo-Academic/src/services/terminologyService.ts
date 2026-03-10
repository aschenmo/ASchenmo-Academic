/**
 * Terminology Service - IPC wrapper for terminology commands
 */

import { ipcInvoke } from './tauri-client';
import type {
  TerminologyResult,
  TranslationResult,
  DefinitionResult,
  TerminologyDetails,
  TerminologySearchOptions,
  TerminologyTranslateOptions,
  TerminologyDefinitionOptions,
  TerminologyDetailsOptions,
} from '../types/terminology';

export class TerminologyError extends Error {
  constructor(
    message: string,
    public code: string,
    public retryable: boolean = false
  ) {
    super(message);
    this.name = 'TerminologyError';
  }
}

/**
 * Search terminology using Wikidata
 */
export async function searchTerminology(
  options: TerminologySearchOptions
): Promise<TerminologyResult[]> {
  try {
    if (!options.query.trim()) {
      throw new TerminologyError('搜索查询不能为空', 'EMPTY_QUERY', false);
    }

    const results = await ipcInvoke<TerminologyResult[]>('search_terminology', {
      query: options.query,
      language: options.language || 'both',
      max_results: options.maxResults || 10,
    });

    return results;
  } catch (err) {
    if (err instanceof TerminologyError) {
      throw err;
    }

    throw new TerminologyError(
      `术语搜索失败: ${err instanceof Error ? err.message : String(err)}`,
      'SEARCH_ERROR',
      true
    );
  }
}

/**
 * Translate terminology between Chinese and English
 */
export async function translateTerminology(
  options: TerminologyTranslateOptions
): Promise<TranslationResult> {
  try {
    if (!options.term.trim()) {
      throw new TerminologyError('术语不能为空', 'EMPTY_TERM', false);
    }

    const result = await ipcInvoke<TranslationResult>('translate_terminology', {
      term: options.term,
      source_lang: options.sourceLang,
      target_lang: options.targetLang,
    });

    return result;
  } catch (err) {
    if (err instanceof TerminologyError) {
      throw err;
    }

    throw new TerminologyError(
      `术语翻译失败: ${err instanceof Error ? err.message : String(err)}`,
      'TRANSLATE_ERROR',
      true
    );
  }
}

/**
 * Get terminology definition from Wikipedia
 */
export async function getTerminologyDefinition(
  options: TerminologyDefinitionOptions
): Promise<DefinitionResult> {
  try {
    if (!options.term.trim()) {
      throw new TerminologyError('术语不能为空', 'EMPTY_TERM', false);
    }

    const result = await ipcInvoke<DefinitionResult>('get_terminology_definition', {
      term: options.term,
      language: options.language,
    });

    return result;
  } catch (err) {
    if (err instanceof TerminologyError) {
      throw err;
    }

    throw new TerminologyError(
      `获取定义失败: ${err instanceof Error ? err.message : String(err)}`,
      'DEFINITION_ERROR',
      true
    );
  }
}

/**
 * Get detailed terminology information by QID
 */
export async function getTerminologyDetails(
  options: TerminologyDetailsOptions
): Promise<TerminologyDetails> {
  try {
    if (!options.qid.trim()) {
      throw new TerminologyError('QID 不能为空', 'EMPTY_QID', false);
    }

    const result = await ipcInvoke<TerminologyDetails>('get_terminology_details', {
      qid: options.qid,
      language: options.language || 'both',
    });

    return result;
  } catch (err) {
    if (err instanceof TerminologyError) {
      throw err;
    }

    throw new TerminologyError(
      `获取详情失败: ${err instanceof Error ? err.message : String(err)}`,
      'DETAILS_ERROR',
      true
    );
  }
}

/**
 * Search and translate in one call (convenience function)
 */
export async function searchAndTranslate(
  term: string,
  sourceLang: 'zh' | 'en' = 'zh'
): Promise<{ results: TerminologyResult[]; translation?: TranslationResult }> {
  const results = await searchTerminology({
    query: term,
    language: sourceLang,
    maxResults: 5,
  });

  if (results.length === 0) {
    return { results };
  }

  try {
    const targetLang = sourceLang === 'zh' ? 'en' : 'zh';
    const translation = await translateTerminology({
      term,
      sourceLang,
      targetLang,
    });

    return { results, translation };
  } catch (err) {
    console.warn('Translation failed, returning search results only:', err);
    return { results };
  }
}

/**
 * Get complete terminology information (search + details + definition)
 */
export async function getCompleteTerminologyInfo(
  term: string,
  language: 'zh' | 'en' = 'zh'
): Promise<{
  search: TerminologyResult[];
  details?: TerminologyDetails;
  definition?: DefinitionResult;
}> {
  const search = await searchTerminology({
    query: term,
    language,
    maxResults: 5,
  });

  if (search.length === 0) {
    return { search };
  }

  const qid = search[0].qid;

  try {
    const [details, definition] = await Promise.allSettled([
      getTerminologyDetails({ qid, language: 'both' }),
      getTerminologyDefinition({ term, language }),
    ]);

    return {
      search,
      details: details.status === 'fulfilled' ? details.value : undefined,
      definition: definition.status === 'fulfilled' ? definition.value : undefined,
    };
  } catch (err) {
    console.warn('Failed to get complete info:', err);
    return { search };
  }
}
