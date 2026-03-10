/**
 * Auto Tool Caller - Automatically invokes the right tools based on intent.
 *
 * Orchestrates parallel calls to terminology, academic search, and web search
 * services, returning a unified result that ChatView can inject into the LLM
 * context.
 */

import { recognizeIntent, type Intent } from './intentRecognizer';
import {
    translateTerminology,
    getTerminologyDefinition,
} from './terminologyService';
import { searchAcademic } from './searchService';
import type { SearchResult, AcademicPaper } from '../types/search';
import type { DefinitionResult, TranslationResult } from '../types/terminology';

// ─── Types ────────────────────────────────────────────────────────────

export interface TerminologyToolResult {
    definition?: DefinitionResult;
    translation?: TranslationResult;
}

export interface ToolCallResult {
    /** Detected intent (for debugging / UI display) */
    intent: Intent;
    /** Terminology definition + translation (if applicable) */
    terminology?: TerminologyToolResult;
    /** Web search results (if applicable) */
    webSearch?: SearchResult[];
    /** Academic paper results (if applicable) */
    academicPapers?: AcademicPaper[];
    /** Whether any tool was actually invoked */
    anyToolCalled: boolean;
    /** Total duration in ms */
    durationMs: number;
}

export interface AutoToolCallerOptions {
    /**
     * External web search function. We accept this as a parameter so that
     * ChatView can pass its existing `performWebSearch` implementation
     * (which handles multi-engine failover).
     */
    performWebSearch?: (query: string) => Promise<SearchResult[]>;
    /** Default academic search provider */
    academicProvider?: string;
    /** Max academic results */
    academicMaxResults?: number;
}

// ─── Main Function ───────────────────────────────────────────────────

/**
 * Analyze user input and automatically call the appropriate tools.
 *
 * All tool calls run in parallel via `Promise.allSettled` so that a
 * single failure does not block other results.
 */
export async function autoCallTools(
    userInput: string,
    options: AutoToolCallerOptions = {},
): Promise<ToolCallResult> {
    const start = performance.now();
    const intent = recognizeIntent(userInput);

    const result: ToolCallResult = {
        intent,
        anyToolCalled: false,
        durationMs: 0,
    };

    // Nothing to do
    if (!intent.needsTerminology && !intent.needsAcademicSearch && !intent.needsWebSearch) {
        result.durationMs = performance.now() - start;
        return result;
    }

    console.info('[AutoToolCaller] Intent detected:', {
        terminology: intent.needsTerminology,
        academic: intent.needsAcademicSearch,
        web: intent.needsWebSearch,
        entities: intent.entities,
        language: intent.language,
        confidence: intent.confidence,
    });

    const tasks: Promise<void>[] = [];

    // ── Terminology ────────────────────────────────────────────────────
    if (intent.needsTerminology && intent.entities.length > 0) {
        const entity = intent.entities[0];
        result.anyToolCalled = true;

        tasks.push(
            (async () => {
                try {
                    const subtasks: [
                        Promise<DefinitionResult>,
                        Promise<TranslationResult | null>,
                    ] = [
                            getTerminologyDefinition({ term: entity, language: intent.language }),
                            intent.language === 'zh'
                                ? translateTerminology({ term: entity, sourceLang: 'zh', targetLang: 'en' })
                                : intent.language === 'en'
                                    ? translateTerminology({ term: entity, sourceLang: 'en', targetLang: 'zh' })
                                    : Promise.resolve(null),
                        ];

                    const [definition, translation] = await Promise.allSettled(subtasks);

                    result.terminology = {
                        definition: definition.status === 'fulfilled' ? definition.value : undefined,
                        translation: translation.status === 'fulfilled' && translation.value
                            ? translation.value
                            : undefined,
                    };

                    console.info('[AutoToolCaller] ✅ Terminology query completed for "%s"', entity);
                } catch (err) {
                    console.error('[AutoToolCaller] ❌ Terminology query failed:', err);
                }
            })(),
        );
    }

    // ── Academic Search ────────────────────────────────────────────────
    if (intent.needsAcademicSearch && intent.entities.length > 0) {
        result.anyToolCalled = true;

        tasks.push(
            (async () => {
                try {
                    let searchQuery = intent.entities[0];

                    // If the query is in Chinese, translate to English first
                    if (intent.language === 'zh') {
                        try {
                            const trans = await translateTerminology({
                                term: searchQuery,
                                sourceLang: 'zh',
                                targetLang: 'en',
                            });
                            if (trans.target) {
                                searchQuery = trans.target;
                                console.info('[AutoToolCaller] Translated "%s" → "%s"', intent.entities[0], searchQuery);
                            }
                        } catch {
                            // Translation failed – use the original Chinese query
                            console.warn('[AutoToolCaller] Translation failed, using original query');
                        }
                    }

                    const papers = await searchAcademic(
                        searchQuery,
                        options.academicProvider || 'openalex',
                        { maxResults: options.academicMaxResults || 10 },
                    );

                    result.academicPapers = papers;
                    console.info('[AutoToolCaller] ✅ Academic search completed: %d papers', papers.length);
                } catch (err) {
                    console.error('[AutoToolCaller] ❌ Academic search failed:', err);
                }
            })(),
        );
    }

    // ── Web Search ─────────────────────────────────────────────────────
    if (intent.needsWebSearch && options.performWebSearch) {
        result.anyToolCalled = true;

        tasks.push(
            (async () => {
                try {
                    const webResults = await options.performWebSearch!(userInput);
                    result.webSearch = webResults;
                    console.info('[AutoToolCaller] ✅ Web search completed: %d results', webResults.length);
                } catch (err) {
                    console.error('[AutoToolCaller] ❌ Web search failed:', err);
                }
            })(),
        );
    }

    // Wait for all parallel tasks
    await Promise.allSettled(tasks);

    result.durationMs = Math.round(performance.now() - start);
    console.info('[AutoToolCaller] All tools finished in %dms', result.durationMs);

    return result;
}

// ─── Context Builder ─────────────────────────────────────────────────

/**
 * Build LLM system-message content from tool-call results.
 *
 * Returns an array of `{ role: 'system', content: string }` messages
 * ready to be injected into the LLM conversation.
 */
export function buildToolContext(
    toolResult: ToolCallResult,
): Array<{ role: 'system'; content: string }> {
    const messages: Array<{ role: 'system'; content: string }> = [];

    // Terminology context
    if (toolResult.terminology) {
        const { definition, translation } = toolResult.terminology;
        let ctx = '';

        if (definition) {
            ctx += `【术语定义】\n`;
            ctx += `术语: ${definition.term}\n`;
            ctx += `定义: ${definition.summary}\n`;
            ctx += `来源: ${definition.url}\n\n`;
        }

        if (translation) {
            ctx += `【术语翻译】\n`;
            ctx += `原文: ${translation.source}\n`;
            ctx += `译文: ${translation.target}\n`;
            ctx += `Wikidata QID: ${translation.qid}\n`;
            if (translation.description) {
                ctx += `描述: ${translation.description}\n`;
            }
            ctx += `置信度: ${translation.confidence}\n\n`;
        }

        if (ctx) {
            messages.push({
                role: 'system',
                content: ctx + '请基于以上术语信息回答用户问题，并在回答中自然地引用来源。',
            });
        }
    }

    // Academic papers context
    if (toolResult.academicPapers && toolResult.academicPapers.length > 0) {
        const papers = toolResult.academicPapers;
        const academicContext = papers.map((p, i) =>
            `[论文${i + 1}] ${p.title}\n作者: ${p.authors.join(', ')}\n期刊: ${p.journal || '未知'} (${p.year})${p.doi ? `\nDOI: ${p.doi}` : ''}${p.abstractText ? `\n摘要: ${p.abstractText.slice(0, 300)}...` : ''}\n引用数: ${p.citationCount || 0} · OA: ${p.isOA ? '是' : '否'}`
        ).join('\n\n');

        messages.push({
            role: 'system',
            content: `【学术检索结果】以下是自动检索到的学术论文。请基于这些文献回答用户问题，引用论文时使用 [论文1]、[论文2] 等编号标注。\n\n${academicContext}`,
        });
    }

    // Web search context
    if (toolResult.webSearch && toolResult.webSearch.length > 0) {
        const webContext = toolResult.webSearch.map((r, i) =>
            `[${i + 1}] ${r.title} (${r.url})\n${r.content}`
        ).join('\n\n');

        messages.push({
            role: 'system',
            content: `【联网搜索结果】以下是实时网络搜索结果。请基于这些结果回答用户问题，确保答案准确、时效性强。引用来源时使用 [1]、[2] 等编号标注。\n\n${webContext}\n\n请基于以上搜索结果回答用户问题，不要声称无法联网。`,
        });
    }

    return messages;
}
