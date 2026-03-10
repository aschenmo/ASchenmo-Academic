/**
 * Tool Registry — Catalogue of all available tools for the orchestrator.
 *
 * Categories: Trigger (⚡), Control Flow (🔀), Context (📚), Search, Terminology, LLM (Agent), Data.
 * Trigger and Control Flow are placed first as required by LangGraph architecture.
 */

import type { ToolCategory } from '../types/orchestrator';

export const toolCategories: ToolCategory[] = [
    // ━━━ Trigger Nodes (START) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    {
        id: 'trigger',
        name: '触发器',
        icon: 'bi-lightning-charge-fill',
        tools: [
            {
                id: 'trigger_manual',
                name: '手动输入',
                description: '手动输入文本或上传文件启动工作流',
                category: 'trigger',
                icon: 'bi-cursor-text',
                params: [
                    { name: 'input_text', type: 'string', description: '初始输入文本' },
                    { name: 'input_type', type: 'select', options: ['text', 'file', 'url'], default: 'text', description: '输入类型' },
                ],
                returns: 'TriggerInput',
                examples: ['手动输入研究主题', '上传 PDF 文件'],
            },
            {
                id: 'trigger_schedule',
                name: '定时触发',
                description: '按时间计划自动执行（Cron 表达式）',
                category: 'trigger',
                icon: 'bi-clock-history',
                params: [
                    { name: 'cron', type: 'string', required: true, default: '0 9 * * 1', description: 'Cron 表达式' },
                    { name: 'description', type: 'string', default: '每周一 9:00', description: '调度描述' },
                ],
                returns: 'TriggerInput',
                examples: ['每天自动文献综述', '每周一更新知识图谱'],
            },
            {
                id: 'trigger_event',
                name: '事件触发',
                description: '当特定事件发生时自动启动',
                category: 'trigger',
                icon: 'bi-bell-fill',
                params: [
                    { name: 'event_source', type: 'select', options: ['pdf_upload', 'knowledge_update', 'chat_message', 'custom'], required: true, description: '事件来源' },
                    { name: 'event_filter', type: 'string', description: '事件过滤条件' },
                ],
                returns: 'TriggerInput',
                examples: ['新 PDF 上传时自动触发', '知识库更新时触发'],
            },
            {
                id: 'trigger_webhook',
                name: 'Webhook',
                description: '通过 HTTP 请求从外部系统触发',
                category: 'trigger',
                icon: 'bi-link-45deg',
                params: [
                    { name: 'webhook_path', type: 'string', default: '/workflow/trigger', description: '端点路径' },
                    { name: 'auth_required', type: 'boolean', default: true, description: '需要认证' },
                ],
                returns: 'TriggerInput',
                examples: ['从 Zotero 同步', '从 Notion API 触发'],
            },
            {
                id: 'trigger_module',
                name: '模块联动',
                description: '从其他模块（对话/PDF/知识库）直接触发',
                category: 'trigger',
                icon: 'bi-diagram-3-fill',
                params: [
                    { name: 'module_source', type: 'select', options: ['chat', 'pdf_reader', 'knowledge_base', 'terminology'], required: true, description: '来源模块' },
                    { name: 'module_action', type: 'string', description: '触发动作' },
                ],
                returns: 'TriggerInput',
                examples: ['从对话中一键触发研究流', '从 PDF 阅读触发综述'],
            },
        ],
    },
    // ━━━ Control Flow Nodes ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    {
        id: 'control',
        name: '控制流',
        icon: 'bi-signpost-split-fill',
        tools: [
            {
                id: 'condition_branch',
                name: '条件分支',
                description: '根据条件将数据流分为 True/False 两个路径',
                category: 'control',
                icon: 'bi-diamond-fill',
                params: [
                    { name: 'field', type: 'string', required: true, description: '判断字段路径' },
                    { name: 'operator', type: 'select', options: ['equals', 'not_equals', 'contains', 'gt', 'lt', 'is_empty', 'not_empty'], required: true, description: '比较运算符' },
                    { name: 'value', type: 'string', description: '比较值' },
                ],
                returns: 'BranchResult',
                examples: ['论文数 > 10 时走精筛路径', '结果为空时走备选搜索'],
            },
            {
                id: 'loop_foreach',
                name: '循环处理',
                description: '对数组中的每个元素重复执行下游节点',
                category: 'control',
                icon: 'bi-arrow-repeat',
                params: [
                    { name: 'array_field', type: 'string', required: true, description: '要遍历的数组字段' },
                    { name: 'max_iterations', type: 'number', default: 50, description: '最大迭代次数' },
                    { name: 'parallel', type: 'boolean', default: false, description: '并行执行' },
                ],
                returns: 'LoopResults',
                examples: ['逐篇分析搜索到的论文', '批量翻译术语列表'],
            },
            {
                id: 'end_node',
                name: '结束 (END)',
                description: '标记工作流结束，归档输出并发送通知',
                category: 'control',
                icon: 'bi-flag-fill',
                params: [
                    { name: 'output_action', type: 'select', options: ['notify', 'save_knowledge', 'download', 'none'], default: 'notify', description: '完成动作' },
                    { name: 'notify_message', type: 'string', default: '工作流执行完成', description: '通知消息' },
                    { name: 'download_format', type: 'select', options: ['json', 'csv', 'markdown', 'bibtex'], description: '下载格式' },
                ],
                returns: 'void',
                examples: ['完成后通知用户', '结果自动存入知识库'],
            },
            {
                id: 'approval_node',
                name: '人工审批',
                description: '暂停工作流并等待人工审批或输入后再继续',
                category: 'control',
                icon: 'bi-person-check-fill',
                params: [
                    { name: 'approval_prompt', type: 'string', default: '请审批工作流继续执行。', description: '向用户展示的提示信息' },
                    { name: 'require_input', type: 'boolean', default: false, description: '是否需要用户输入额外信息' },
                    { name: 'input_label', type: 'string', description: '输入框标签' },
                ],
                returns: 'ApprovalResult',
                examples: ['高风险操作前的审批', '对搜索结果进行人工筛选'],
            },
        ],
    },
    // ━━━ Context Injection Nodes ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    {
        id: 'context',
        name: '上下文挂载',
        icon: 'bi-box-seam-fill',
        tools: [
            {
                id: 'context_knowledge',
                name: '知识库提取',
                description: '检索 RAG 知识库并提取为 Markdown 内容供 Agent 读取',
                category: 'context',
                icon: 'bi-journal-bookmark-fill',
                params: [
                    { name: 'query', type: 'string', required: true, description: '检索查询' },
                    { name: 'collection_id', type: 'string', description: '知识库集合 ID (留空搜全部)' },
                    { name: 'top_k', type: 'number', default: 5, description: '提取片段数' },
                ],
                returns: 'MarkdownString',
                examples: ['提取量子计算相关段落供大模型做基础资料'],
            },
            {
                id: 'context_pdf',
                name: 'PDF 摘要映射',
                description: '读取 PDF 内容并结构化为文本注入',
                category: 'context',
                icon: 'bi-file-earmark-pdf-fill',
                params: [
                    { name: 'pdf_id', type: 'string', required: true, description: 'PDF 文件 ID 或路径' },
                    { name: 'mode', type: 'select', options: ['full_text', 'summary', 'metadata'], default: 'summary', description: '提取模式' }
                ],
                returns: 'MarkdownString',
                examples: ['读取当前分析的论文摘要用于分类'],
            },
            {
                id: 'context_chat',
                name: '对话历史',
                description: '拉取最新的智能对话记录作为 Agent 的参考上下文',
                category: 'context',
                icon: 'bi-chat-left-text-fill',
                params: [
                    { name: 'message_count', type: 'number', default: 10, description: '拉取最近的 N 条对话' },
                    { name: 'format', type: 'select', options: ['markdown', 'json'], default: 'markdown', description: '输出格式' }
                ],
                returns: 'MarkdownString',
                examples: ['获取刚才与用户的讨论决定工作流怎么执行'],
            },
            {
                id: 'kreuzberg_extract',
                name: 'Kreuzberg 文档智能解析',
                description: '利用本地 Kreuzberg 引擎对 PDF/Office/BibTeX 进行高精度离线解析与 OCR',
                category: 'context',
                icon: 'bi-file-earmark-medical-fill',
                params: [
                    { name: 'file_path', type: 'string', required: true, description: '文件路径 (支持 PDF, Docx, BibTeX, TeX)' },
                    { name: 'ocr', type: 'boolean', default: true, description: '是否开启 OCR 识别' },
                    { name: 'output_format', type: 'select', options: ['markdown', 'json', 'text'], default: 'markdown', description: '输出格式' },
                ],
                returns: 'DocumentExtractionResult',
                examples: ['解析扫描版 PDF 论文', '从 .bib 文件中提取结构化文献信息'],
            }
        ],
    },
    // ━━━ Search Tools ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    {
        id: 'search',
        name: '搜索工具',
        icon: 'bi-search',
        tools: [
            {
                id: 'web_search',
                name: 'Web 搜索',
                description: '使用 Tavily/Brave/Perplexity 搜索网络',
                category: 'search',
                icon: 'bi-globe2',
                params: [
                    { name: 'query', type: 'string', required: true, description: '搜索关键词' },
                    { name: 'provider', type: 'select', options: ['tavily', 'brave', 'perplexity', 'serper'], description: '搜索引擎' },
                    { name: 'max_results', type: 'number', default: 5, description: '最大结果数' },
                ],
                returns: 'SearchResult[]',
                examples: ['搜索最新 AI 新闻', '查找量子计算论文'],
            },
            {
                id: 'academic_search',
                name: '学术搜索',
                description: '搜索学术论文（PubMed, OpenAlex, CORE）',
                category: 'search',
                icon: 'bi-mortarboard',
                params: [
                    { name: 'query', type: 'string', required: true, description: '搜索查询' },
                    { name: 'provider', type: 'select', options: ['pubmed', 'openalex', 'core', 'semantic_scholar'], description: '学术数据库' },
                    { name: 'max_results', type: 'number', default: 20, description: '最大论文数' },
                    { name: 'year_from', type: 'number', description: '起始年份' },
                    { name: 'year_to', type: 'number', description: '截止年份' },
                    { name: 'oa_only', type: 'boolean', default: false, description: '仅开放获取' },
                ],
                returns: 'AcademicPaper[]',
                examples: ['搜索深度学习论文', '查找 COVID-19 研究'],
            },
        ],
    },
    // ━━━ Terminology Tools ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    {
        id: 'terminology',
        name: '术语工具',
        icon: 'bi-book',
        tools: [
            {
                id: 'translate_terminology',
                name: '术语翻译',
                description: '中英文术语互译（Wikidata）',
                category: 'terminology',
                icon: 'bi-translate',
                params: [
                    { name: 'term', type: 'string', required: true, description: '术语' },
                    { name: 'source_lang', type: 'select', options: ['zh', 'en'], description: '源语言' },
                    { name: 'target_lang', type: 'select', options: ['zh', 'en'], description: '目标语言' },
                ],
                returns: 'TranslationResult',
                examples: ['翻译"量子计算"为英文', '翻译"artificial intelligence"为中文'],
            },
            {
                id: 'get_definition',
                name: '获取定义',
                description: '从 Wikipedia 获取术语定义',
                category: 'terminology',
                icon: 'bi-card-text',
                params: [
                    { name: 'term', type: 'string', required: true, description: '术语' },
                    { name: 'language', type: 'select', options: ['zh', 'en'], description: '语言' },
                ],
                returns: 'DefinitionResult',
                examples: ['获取"青霉素"的定义', '获取"CRISPR"的定义'],
            },
            {
                id: 'search_terminology',
                name: '术语搜索',
                description: '在 Wikidata 中搜索术语',
                category: 'terminology',
                icon: 'bi-search',
                params: [
                    { name: 'query', type: 'string', required: true, description: '搜索词' },
                    { name: 'language', type: 'select', options: ['zh', 'en'], description: '语言' },
                    { name: 'limit', type: 'number', default: 10, description: '结果数量' },
                ],
                returns: 'TerminologyResult[]',
                examples: ['搜索"机器学习"相关术语'],
            },
        ],
    },
    // ━━━ Agent / LLM Tools ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    {
        id: 'llm',
        name: 'Agent 智能节点',
        icon: 'bi-robot',
        tools: [
            {
                id: 'agent_processor',
                name: 'Agent 处理器',
                description: '调用大模型执行各种逻辑，支持动态挂载全局上下文、拆解与汇总',
                category: 'llm',
                icon: 'bi-cpu-fill',
                params: [
                    { name: 'model_id', type: 'model_select', required: true, description: '选择提供商和大模型' },
                    { name: 'processing_mode', type: 'select', options: ['sync_single', 'async_batch', 'reduce'], default: 'sync_single', description: '执行模式：单次/批量拆解/多对一汇总' },
                    { name: 'iterator_array', type: 'string', description: '批量处理模式下的数组变量名 (例如: paper_list)' },
                    { name: 'system_prompt', type: 'string', default: '你是一个世界顶尖的学术研究助理。', description: '角色与系统提示词（支持 {{var}}）' },
                    { name: 'prompt', type: 'string', required: true, description: '当前任务指令（支持 {{var}}）' },
                ],
                returns: 'AgentResult',
                examples: ['分析上文提取的 RAG 上下文并输出总结', '并发阅读 10 篇论文并总结发给后续节点'],
            }
        ],
    },
    // ━━━ Data Tools ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    {
        id: 'data',
        name: '数据工具',
        icon: 'bi-database',
        tools: [
            {
                id: 'data_merge',
                name: '数据合并',
                description: '合并多个节点的输出数据',
                category: 'data',
                icon: 'bi-union',
                params: [
                    { name: 'strategy', type: 'select', options: ['concat', 'deduplicate', 'intersect'], description: '合并策略' },
                    { name: 'sort_by', type: 'string', description: '排序字段' },
                ],
                returns: 'MergedData',
                examples: ['合并 PubMed 和 OpenAlex 的搜索结果'],
            },
            {
                id: 'data_filter',
                name: '数据筛选',
                description: '按条件筛选数据',
                category: 'data',
                icon: 'bi-funnel',
                params: [
                    { name: 'field', type: 'string', required: true, description: '筛选字段' },
                    { name: 'operator', type: 'select', options: ['equals', 'contains', 'gt', 'lt', 'gte', 'lte'], description: '运算符' },
                    { name: 'value', type: 'string', required: true, description: '比较值' },
                ],
                returns: 'FilteredData',
                examples: ['筛选引用数 > 100 的论文', '筛选 2023 年后的文献'],
            },
            {
                id: 'data_export',
                name: '数据导出',
                description: '将数据导出为文件',
                category: 'data',
                icon: 'bi-download',
                params: [
                    { name: 'format', type: 'select', options: ['json', 'csv', 'markdown', 'bibtex'], description: '导出格式' },
                    { name: 'filename', type: 'string', default: 'export', description: '文件名' },
                ],
                returns: 'ExportResult',
                examples: ['导出论文列表为 CSV', '导出为 BibTeX 引文格式'],
            },
        ],
    },
];

/**
 * Look up a tool definition by id.
 */
export function getToolById(toolId: string) {
    for (const cat of toolCategories) {
        const found = cat.tools.find(t => t.id === toolId);
        if (found) return found;
    }
    return undefined;
}

/**
 * Get a flat list of all tools.
 */
export function getAllTools() {
    return toolCategories.flatMap(cat => cat.tools);
}

/**
 * Check if a tool is a trigger (START) type.
 */
export function isTriggerTool(toolId: string): boolean {
    return toolId.startsWith('trigger_');
}

/**
 * Check if a tool is an end node.
 */
export function isEndTool(toolId: string): boolean {
    return toolId === 'end_node';
}

/**
 * Check if a tool is a control flow node.
 */
export function isControlFlowTool(toolId: string): boolean {
    return ['condition_branch', 'loop_foreach', 'end_node', 'approval_node'].includes(toolId);
}
