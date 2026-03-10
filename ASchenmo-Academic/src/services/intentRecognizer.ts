/**
 * Intent Recognizer - Analyzes user input to determine which tools to call.
 *
 * Recognizes three categories of intent:
 *  1. Terminology query  (definitions, explanations)
 *  2. Academic search    (papers, research, studies)
 *  3. Web search         (news, recent events, real-time info)
 *
 * Uses pattern matching – zero latency, no LLM cost.
 */

// ─── Types ────────────────────────────────────────────────────────────

export interface Intent {
    /** User needs a terminology definition / explanation */
    needsTerminology: boolean;
    /** User wants academic papers / research literature */
    needsAcademicSearch: boolean;
    /** User wants real-time / recent web information */
    needsWebSearch: boolean;
    /** Extracted key entities (terms, topics) */
    entities: string[];
    /** Detected primary language of the input */
    language: 'zh' | 'en';
    /** Confidence score 0-1 for the overall detection */
    confidence: number;
}

// ─── Language Detection ───────────────────────────────────────────────

const CJK_RANGE = /[\u4e00-\u9fff\u3400-\u4dbf]/;

/** Heuristic: does the text contain enough CJK characters to count as Chinese? */
export function detectLanguage(text: string): 'zh' | 'en' {
    let cjkCount = 0;
    for (const ch of text) {
        if (CJK_RANGE.test(ch)) cjkCount++;
    }
    return cjkCount / Math.max(text.length, 1) > 0.15 ? 'zh' : 'en';
}

// ─── Pattern Definitions ─────────────────────────────────────────────

/** Patterns that indicate a terminology / definition query */
const TERMINOLOGY_PATTERNS: { pattern: RegExp; entityGroup: number }[] = [
    // Chinese
    { pattern: /什么是(.+?)[？?。！!]*$/, entityGroup: 1 },
    { pattern: /(.+?)是什么[？?。！!]*$/, entityGroup: 1 },
    { pattern: /(.+?)的定义[是]?[？?。！!]*$/, entityGroup: 1 },
    { pattern: /(.+?)的含义[是]?[？?。！!]*$/, entityGroup: 1 },
    { pattern: /解释[一下]?(.+?)[？?。！!]*$/, entityGroup: 1 },
    { pattern: /(.+?)是指什么[？?。！!]*$/, entityGroup: 1 },
    { pattern: /(.+?)指的是什么[？?。！!]*$/, entityGroup: 1 },
    { pattern: /介绍[一下]?(.+?)[？?。！!]*$/, entityGroup: 1 },
    // English
    { pattern: /what (?:is|are) (.+?)\??$/i, entityGroup: 1 },
    { pattern: /define (.+?)\??$/i, entityGroup: 1 },
    { pattern: /(?:the )?definition of (.+?)\??$/i, entityGroup: 1 },
    { pattern: /(?:the )?meaning of (.+?)\??$/i, entityGroup: 1 },
    { pattern: /explain (.+?)\??$/i, entityGroup: 1 },
    { pattern: /tell me about (.+?)\??$/i, entityGroup: 1 },
];

/** Patterns that indicate an academic / literature search intent */
const ACADEMIC_PATTERNS: { pattern: RegExp; entityGroups: number[] }[] = [
    // Chinese
    { pattern: /(.+?)的(?:最新)?研究/, entityGroups: [1] },
    { pattern: /(.+?)的(?:学术)?论文/, entityGroups: [1] },
    { pattern: /(.+?)的文献/, entityGroups: [1] },
    { pattern: /(.+?)(?:相关|有关)(?:的)?(?:研究|论文|文献)/, entityGroups: [1] },
    { pattern: /(?:搜索|查找|检索|查阅)(.+?)(?:的)?(?:论文|文献|研究)/, entityGroups: [1] },
    { pattern: /关于(.+?)的(?:论文|文献|研究|综述)/, entityGroups: [1] },
    { pattern: /(.+?)领域的(?:研究|进展|综述)/, entityGroups: [1] },
    { pattern: /文献综述[：:]?\s*(.+)/, entityGroups: [1] },
    // English
    { pattern: /(?:research|studies|papers?) (?:on|about|regarding) (.+)/i, entityGroups: [1] },
    { pattern: /(?:find|search|look for) (?:papers?|articles?|studies|literature) (?:on|about) (.+)/i, entityGroups: [1] },
    { pattern: /literature review (?:on|about|for) (.+)/i, entityGroups: [1] },
    { pattern: /(.+?) (?:research|studies|papers?|literature)/i, entityGroups: [1] },
];

/** Keywords that indicate a need for real-time web search */
const WEB_SEARCH_KEYWORDS_ZH = [
    '最新', '最近', '今天', '昨天', '本周', '这周', '上周',
    '新闻', '消息', '动态', '发生了什么', '热点', '趋势',
    '现在', '目前', '当前', '今年',
];

const WEB_SEARCH_KEYWORDS_EN = [
    'latest', 'recent', 'today', 'yesterday', 'this week', 'last week',
    'news', 'current', 'trending', 'happening', 'update',
    'now', 'right now', 'this year',
];

// ─── Core Recognition Function ───────────────────────────────────────

/**
 * Analyze user input and determine which tools should be invoked.
 *
 * The function is pure (no side-effects) and synchronous.
 */
export function recognizeIntent(userInput: string): Intent {
    const trimmed = userInput.trim();
    const language = detectLanguage(trimmed);

    const intent: Intent = {
        needsTerminology: false,
        needsAcademicSearch: false,
        needsWebSearch: false,
        entities: [],
        language,
        confidence: 0,
    };

    if (trimmed.length < 2) return intent;

    // --- Terminology detection ---
    for (const { pattern, entityGroup } of TERMINOLOGY_PATTERNS) {
        const match = trimmed.match(pattern);
        if (match && match[entityGroup]) {
            intent.needsTerminology = true;
            const entity = match[entityGroup].trim();
            if (entity && !intent.entities.includes(entity)) {
                intent.entities.push(entity);
            }
            intent.confidence = Math.max(intent.confidence, 0.9);
            break; // one match is enough
        }
    }

    // --- Academic search detection ---
    for (const { pattern, entityGroups } of ACADEMIC_PATTERNS) {
        const match = trimmed.match(pattern);
        if (match) {
            intent.needsAcademicSearch = true;
            for (const g of entityGroups) {
                const entity = match[g]?.trim();
                if (entity && !intent.entities.includes(entity)) {
                    intent.entities.push(entity);
                }
            }
            intent.confidence = Math.max(intent.confidence, 0.85);
            break;
        }
    }

    // --- Web search detection ---
    const webKeywords = language === 'zh' ? WEB_SEARCH_KEYWORDS_ZH : WEB_SEARCH_KEYWORDS_EN;
    const lowerInput = trimmed.toLowerCase();
    for (const kw of webKeywords) {
        if (lowerInput.includes(kw)) {
            intent.needsWebSearch = true;
            intent.confidence = Math.max(intent.confidence, 0.8);
            break;
        }
    }

    // --- Fallback entity extraction ---
    // If we detected an intent but couldn't extract a named entity, use the
    // full input (with common filler words removed) as the entity.
    if ((intent.needsTerminology || intent.needsAcademicSearch || intent.needsWebSearch)
        && intent.entities.length === 0) {
        const stripped = trimmed
            .replace(/^(请问|请|帮我|麻烦|我想知道|告诉我|能不能|可以|查一下|搜索一下|搜一下|查找|了解|介绍)[，、：:]?\s*/g, '')
            .replace(/[？?！!。.]+$/g, '')
            .trim();
        if (stripped.length >= 2) {
            intent.entities.push(stripped);
        }
    }

    return intent;
}
