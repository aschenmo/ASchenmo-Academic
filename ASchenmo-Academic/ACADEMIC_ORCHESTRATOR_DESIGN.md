# 学术编排器 (Academic Orchestrator) - 完整设计方案

## 🎯 核心理念

> "自然语言提出需求 → 大模型拆解流程 → 可视化节点显示 → 用户修改优化 → 执行得出结果"

---

## 📋 功能定位

### 问答界面 (ChatView)
- **定位**: 普适性、问答型
- **场景**: 快速问答、简单查询、日常对话
- **特点**: 轻量、快速、自动化
- **工具**: 基础搜索、简单术语查询

### 学术编排器 (OrchestratorView)
- **定位**: 复杂学术流程、研究工作流
- **场景**: 文献综述、数据分析、论文写作、知识图谱构建
- **特点**: 可视化、可编辑、可复用、可调试
- **工具**: 完整的搜索、术语、MCP、Skills、规则、工作流

---

## 🏗️ 架构设计

### 整体架构

```
┌─────────────────────────────────────────────────────────────┐
│                    前端 UI 层 (React)                         │
├─────────────────────────────────────────────────────────────┤
│  OrchestratorView (学术编排器)                                │
│    ├─ WorkflowCanvas (可视化画布)                             │
│    ├─ NodeEditor (节点编辑器)                                 │
│    ├─ ToolPalette (工具面板)                                  │
│    └─ ExecutionMonitor (执行监控)                             │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       ↓ Tauri IPC / HTTP
┌─────────────────────────────────────────────────────────────┐
│                    Python 后端层 (FastAPI)                    │
├─────────────────────────────────────────────────────────────┤
│  LangGraph Orchestrator Engine                              │
│    ├─ Workflow Parser (工作流解析器)                          │
│    ├─ Node Executor (节点执行器)                              │
│    ├─ State Manager (状态管理器)                              │
│    └─ Result Aggregator (结果聚合器)                          │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       ↓
┌─────────────────────────────────────────────────────────────┐
│                    工具层 (Tools)                             │
├─────────────────────────────────────────────────────────────┤
│  ├─ Search Tools (搜索工具)                                   │
│  │   ├─ Web Search (Tavily, Brave, Perplexity, Serper)     │
│  │   └─ Academic Search (PubMed, OpenAlex, CORE, etc.)     │
│  ├─ Terminology Tools (术语工具)                              │
│  │   ├─ Search, Translate, Definition, Details             │
│  │   └─ Wikidata/Wikipedia Integration                      │
│  ├─ MCP Tools (Model Context Protocol)                      │
│  │   └─ 用户自定义的 MCP 服务器工具                            │
│  ├─ Skills (技能库)                                           │
│  │   └─ 用户自定义的技能脚本                                   │
│  └─ Custom Tools (自定义工具)                                 │
│      └─ 用户通过 UI 创建的工具                                 │
└─────────────────────────────────────────────────────────────┘
```

---

## 🎨 用户交互流程

### 流程 1: 自然语言创建工作流

```
用户输入: "我想研究量子计算在密码学中的应用，帮我做一个完整的文献综述"
    ↓
[LLM 分析意图]
  - 主题: 量子计算 + 密码学
  - 任务: 文献综述
  - 步骤拆解:
    1. 术语翻译（中文 → 英文）
    2. 学术搜索（PubMed + OpenAlex）
    3. 论文筛选（按引用数、年份）
    4. 摘要提取和分析
    5. 知识图谱构建
    6. 综述草稿生成
    ↓
[生成可视化工作流]
  显示 6 个节点，连接关系清晰
    ↓
[用户编辑优化]
  - 修改节点参数（如：搜索数量改为 50 篇）
  - 添加新节点（如：添加引文分析）
  - 删除不需要的节点
  - 调整执行顺序
    ↓
[执行工作流]
  实时显示每个节点的执行状态和结果
    ↓
[导出结果]
  - Markdown 综述草稿
  - 知识图谱可视化
  - 参考文献列表
  - 工作流模板（可复用）
```

### 流程 2: 从模板创建工作流

```
用户选择: "文献综合分析" 模板
    ↓
[加载模板]
  显示预定义的工作流节点
    ↓
[填写参数]
  - 研究主题: "深度学习"
  - 搜索数量: 30
  - 年份范围: 2020-2025
    ↓
[执行工作流]
  自动运行所有节点
    ↓
[查看结果]
  每个节点的输出都可以查看和导出
```

---

## 🧩 核心组件设计

### 1. WorkflowCanvas (可视化画布)

**功能**:
- 拖拽式节点编辑
- 节点连接线（支持一对多、多对一）
- 缩放和平移
- 自动布局
- 数据流向可视化

**技术栈**:
- React Flow / Xyflow（推荐，功能强大）
- 或 Cytoscape.js

**节点类型**:
```typescript
interface WorkflowNode {
  id: string;
  type: 'tool' | 'condition' | 'loop' | 'merge' | 'parallel' | 'llm';
  name: string;
  tool?: string;  // 工具名称（如 'translate_terminology'）
  params: Record<string, any>;  // 工具参数
  position: { x: number; y: number };
  
  // 🆕 执行配置
  execution: {
    mode: 'sync' | 'async';  // 同步/异步执行
    timeout?: number;  // 超时时间（秒）
    retries?: number;  // 重试次数
    model?: string;  // 指定模型（如 'gpt-4o', 'claude-3-opus'）
    concurrency?: number;  // 并发数（用于批处理）
    rateLimit?: {  // 速率限制
      requests: number;  // 请求数
      period: number;  // 时间窗口（秒）
    };
  };
  
  // 🆕 输出配置
  output: {
    format: 'json' | 'text' | 'markdown' | 'table' | 'chart';
    display: 'inline' | 'panel' | 'modal' | 'download';
    transform?: string;  // 输出转换脚本（JavaScript）
  };
  
  // 执行状态
  status: 'pending' | 'running' | 'success' | 'error' | 'skipped';
  result?: any;  // 执行结果
  error?: string;  // 错误信息
  startTime?: number;
  endTime?: number;
  duration?: number;
}

interface WorkflowEdge {
  id: string;
  source: string;  // 源节点 ID
  target: string;  // 目标节点 ID
  sourceHandle?: string;  // 源节点的输出端口（支持多输出）
  targetHandle?: string;  // 目标节点的输入端口（支持多输入）
  
  // 🆕 条件和数据映射
  condition?: {
    type: 'always' | 'success' | 'error' | 'custom';
    expression?: string;  // 自定义条件表达式（JavaScript）
  };
  dataMapping?: {
    // 数据映射规则：source.output.field → target.input.field
    [targetField: string]: string;  // 例如: "query" → "{{source.output.translation.target}}"
  };
  
  // 🆕 边的类型
  edgeType: 'data' | 'control';  // 数据流 or 控制流
  label?: string;  // 边的标签
}

interface Workflow {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  
  // 🆕 全局配置
  config: {
    defaultModel: string;  // 默认模型
    maxConcurrency: number;  // 最大并发数
    timeout: number;  // 全局超时
    errorHandling: 'stop' | 'continue' | 'retry';  // 错误处理策略
  };
  
  createdAt: string;
  updatedAt: string;
  version: number;  // 版本号
}
```

**节点连接模式**:

```typescript
// 一对一（最常见）
Node A → Node B

// 一对多（并行执行）
         ┌→ Node B1
Node A ──┼→ Node B2
         └→ Node B3

// 多对一（聚合结果）
Node A1 ─┐
Node A2 ─┼→ Node B
Node A3 ─┘

// 条件分支
         ┌→ Node B (if success)
Node A ──┤
         └→ Node C (if error)

// 循环
Node A → Node B → Node C
   ↑__________________|
```

### 2. NodeEditor (节点编辑器)

**功能**:
- 编辑节点参数
- 查看节点输出
- 测试单个节点
- 查看节点文档
- 🆕 AI 辅助编辑
- 🆕 执行配置
- 🆕 输出格式配置

**UI 示例**:
```
┌─────────────────────────────────────────────────────────────┐
│ 节点: 术语翻译                                                │
├─────────────────────────────────────────────────────────────┤
│ 工具: translate_terminology                                 │
│                                                             │
│ ┌─ 基础参数 ─────────────────────────────────────────────┐ │
│ │ term: [量子计算]                                         │ │
│ │ source_lang: [zh ▼]                                     │ │
│ │ target_lang: [en ▼]                                     │ │
│ └─────────────────────────────────────────────────────────┘ │
│                                                             │
│ ┌─ 🆕 执行配置 ─────────────────────────────────────────┐ │
│ │ 执行模式: [● 同步  ○ 异步]                              │ │
│ │ 指定模型: [gpt-4o ▼]  [更换模型]                        │ │
│ │   提示: 使用更智能的模型以提高翻译准确性                  │ │
│ │ 超时时间: [30] 秒                                        │ │
│ │ 重试次数: [3] 次                                         │ │
│ │ 速率限制: [10] 请求 / [60] 秒                           │ │
│ └─────────────────────────────────────────────────────────┘ │
│                                                             │
│ ┌─ 🆕 输出配置 ─────────────────────────────────────────┐ │
│ │ 输出格式: [JSON ▼]  (JSON/Text/Markdown/Table)         │ │
│ │ 显示位置: [内联 ▼]  (内联/面板/弹窗/下载)               │ │
│ │ 数据转换: [编辑脚本...]                                  │ │
│ │   // JavaScript 转换脚本                                │ │
│ │   return {                                              │ │
│ │     translation: output.target,                         │ │
│ │     confidence: output.confidence                       │ │
│ │   };                                                    │ │
│ └─────────────────────────────────────────────────────────┘ │
│                                                             │
│ ┌─ 输出预览 ────────────────────────────────────────────┐ │
│ │ {                                                       │ │
│ │   "source": "量子计算",                                 │ │
│ │   "target": "quantum computing",                        │ │
│ │   "qid": "Q105583",                                     │ │
│ │   "confidence": "high"                                  │ │
│ │ }                                                       │ │
│ └─────────────────────────────────────────────────────────┘ │
│                                                             │
│ ┌─ 🆕 AI 助手 ──────────────────────────────────────────┐ │
│ │ 💬 "这个节点是做什么的？"                                │ │
│ │ 🤖 这个节点使用 Wikidata API 将中文术语翻译为英文。     │ │
│ │    它会返回翻译结果、QID 和置信度。                      │ │
│ │                                                         │ │
│ │ 💬 "帮我优化这个节点的参数"                              │ │
│ │ 🤖 建议:                                                │ │
│ │    1. 使用 gpt-4o 模型以提高翻译准确性                  │ │
│ │    2. 设置重试次数为 3 以应对网络问题                   │ │
│ │    3. 添加速率限制避免 API 限流                         │ │
│ │                                                         │ │
│ │ [输入问题...] [应用建议]                                │ │
│ └─────────────────────────────────────────────────────────┘ │
│                                                             │
│ [测试节点] [保存] [取消] [查看文档] [AI 优化]               │
└─────────────────────────────────────────────────────────────┘
```

**AI 辅助功能**:

```typescript
interface AIAssistant {
  // 解释节点功能
  explainNode(node: WorkflowNode): Promise<string>;
  
  // 优化节点参数
  optimizeParams(node: WorkflowNode): Promise<{
    suggestions: Array<{
      field: string;
      currentValue: any;
      suggestedValue: any;
      reason: string;
    }>;
  }>;
  
  // 修复节点错误
  fixError(node: WorkflowNode, error: string): Promise<{
    diagnosis: string;
    fixes: Array<{
      description: string;
      changes: Record<string, any>;
    }>;
  }>;
  
  // 生成测试数据
  generateTestData(node: WorkflowNode): Promise<Record<string, any>>;
}
```

### 3. ToolPalette (工具面板)

**功能**:
- 显示所有可用工具
- 分类浏览（搜索、术语、MCP、Skills）
- 拖拽添加到画布
- 搜索工具

**工具分类**:
```typescript
interface ToolCategory {
  id: string;
  name: string;
  icon: string;
  tools: Tool[];
}

interface Tool {
  id: string;
  name: string;
  description: string;
  category: string;
  params: ToolParam[];
  returns: string;
  examples: string[];
}

const toolCategories: ToolCategory[] = [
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
        params: [
          { name: 'query', type: 'string', required: true },
          { name: 'provider', type: 'select', options: ['tavily', 'brave', 'perplexity'] },
          { name: 'max_results', type: 'number', default: 5 },
        ],
        returns: 'SearchResult[]',
        examples: ['搜索最新 AI 新闻', '查找量子计算论文'],
      },
      {
        id: 'academic_search',
        name: '学术搜索',
        description: '搜索学术论文（PubMed, OpenAlex, CORE）',
        category: 'search',
        params: [
          { name: 'query', type: 'string', required: true },
          { name: 'provider', type: 'select', options: ['pubmed', 'openalex', 'core'] },
          { name: 'use_mesh', type: 'boolean', default: true },
          { name: 'max_results', type: 'number', default: 20 },
        ],
        returns: 'AcademicPaper[]',
        examples: ['搜索深度学习论文', '查找 COVID-19 研究'],
      },
    ],
  },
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
        params: [
          { name: 'term', type: 'string', required: true },
          { name: 'source_lang', type: 'select', options: ['zh', 'en'] },
          { name: 'target_lang', type: 'select', options: ['zh', 'en'] },
        ],
        returns: 'TranslationResult',
        examples: ['翻译"量子计算"', '翻译"artificial intelligence"'],
      },
      // ... 其他术语工具
    ],
  },
  {
    id: 'mcp',
    name: 'MCP 工具',
    icon: 'bi-plugin',
    tools: [
      // 动态加载用户配置的 MCP 工具
    ],
  },
  {
    id: 'skills',
    name: '技能库',
    icon: 'bi-lightning',
    tools: [
      // 动态加载用户自定义的 Skills
    ],
  },
];
```

### 4. ExecutionMonitor (执行监控)

**功能**:
- 实时显示执行进度
- 查看每个节点的输出
- 错误提示和调试
- 执行日志
- 🆕 并发执行可视化
- 🆕 性能监控
- 🆕 结果展示面板

**UI 示例**:
```
┌─────────────────────────────────────────────────────────────────────┐
│ 执行监控                                                              │
├─────────────────────────────────────────────────────────────────────┤
│ 工作流: 文献综合分析                                                   │
│ 状态: 运行中 (3/6 完成)                                               │
│ 进度: ████████████░░░░░░░░ 50%                                      │
│ 总耗时: 18.3s  |  预计剩余: ~20s                                      │
│                                                                     │
│ ┌─ 🆕 并发执行视图 ────────────────────────────────────────────┐   │
│ │                                                               │   │
│ │ Timeline:                                                     │   │
│ │ 0s    5s    10s   15s   20s   25s   30s                      │   │
│ │ ├─────┼─────┼─────┼─────┼─────┼─────┼                        │   │
│ │ │ Node1: 术语翻译 ████                                        │   │
│ │ │ Node2: 学术搜索      ████████████                           │   │
│ │ │ Node3: 论文筛选                  ████████ (运行中)          │   │
│ │ │ Node4: 摘要提取                          ░░░░░░ (等待)      │   │
│ │ │ Node5: 知识图谱                                ░░░░░ (等待) │   │
│ │ │ Node6: 综述生成                                      ░░░░░ │   │
│ │                                                               │   │
│ │ 🔵 运行中  ✅ 完成  ⏳ 等待  ❌ 错误                           │   │
│ └───────────────────────────────────────────────────────────────┘   │
│                                                                     │
│ ┌─ 节点执行历史 ──────────────────────────────────────────────┐   │
│ │                                                               │   │
│ │ ✅ Node1: 术语翻译 (2.3s) [gpt-4o]                            │   │
│ │    输入: "量子计算"                                            │   │
│ │    输出: "quantum computing" (QID: Q105583)                   │   │
│ │    [查看详情] [重新执行]                                       │   │
│ │                                                               │   │
│ │ ✅ Node2: 学术搜索 (15.7s) [PubMed]                           │   │
│ │    输入: "quantum computing"                                  │   │
│ │    输出: 找到 50 篇论文                                        │   │
│ │    性能: API 调用 3 次, 缓存命中 0 次                          │   │
│ │    [查看论文列表] [导出 CSV]                                   │   │
│ │                                                               │   │
│ │ 🔵 Node3: 论文筛选 (运行中... 8.2s)                            │   │
│ │    输入: 50 篇论文                                             │   │
│ │    进度: 处理中 (23/50) ████████████░░░░░░░░ 46%             │   │
│ │    当前: 正在分析引用数和相关性...                              │   │
│ │    [暂停] [跳过]                                               │   │
│ │                                                               │   │
│ │ ⏳ Node4: 摘要提取 (等待中)                                    │   │
│ │    依赖: Node3                                                │   │
│ │                                                               │   │
│ │ ⏳ Node5: 知识图谱构建 (等待中)                                │   │
│ │    依赖: Node4                                                │   │
│ │                                                               │   │
│ │ ⏳ Node6: 综述生成 (等待中)                                    │   │
│ │    依赖: Node5                                                │   │
│ │                                                               │   │
│ └───────────────────────────────────────────────────────────────┘   │
│                                                                     │
│ ┌─ 🆕 性能监控 ────────────────────────────────────────────────┐   │
│ │ CPU: ████████░░ 80%  |  内存: ████░░░░░░ 40%                 │   │
│ │ API 调用: 15 次  |  缓存命中率: 60%                            │   │
│ │ 总 Token 消耗: 12,450  |  预计成本: $0.15                     │   │
│ └───────────────────────────────────────────────────────────────┘   │
│                                                                     │
│ ┌─ 🆕 结果展示 ────────────────────────────────────────────────┐   │
│ │                                                               │   │
│ │ [论文列表 (50)] [知识图谱] [综述草稿] [执行日志]              │   │
│ │                                                               │   │
│ │ 📄 论文列表 (50 篇):                                          │   │
│ │ ┌─────────────────────────────────────────────────────────┐ │   │
│ │ │ 1. Quantum Computing for Cryptography                   │ │   │
│ │ │    Authors: Smith et al. | Year: 2024 | Citations: 156 │ │   │
│ │ │    [查看摘要] [下载 PDF] [添加到综述]                    │ │   │
│ │ │                                                         │ │   │
│ │ │ 2. Post-Quantum Cryptography: A Survey                  │ │   │
│ │ │    Authors: Johnson et al. | Year: 2023 | Citations: 89│ │   │
│ │ │    [查看摘要] [下载 PDF] [添加到综述]                    │ │   │
│ │ │                                                         │ │   │
│ │ │ ... (显示前 10 篇，滚动查看更多)                         │ │   │
│ │ └─────────────────────────────────────────────────────────┘ │   │
│ │                                                               │   │
│ │ [导出全部] [筛选] [排序]                                       │   │
│ │                                                               │   │
│ └───────────────────────────────────────────────────────────────┘   │
│                                                                     │
│ [暂停工作流] [停止工作流] [导出结果] [保存为模板]                    │
└─────────────────────────────────────────────────────────────────────┘
```

**结果展示格式**:

```typescript
interface ResultDisplay {
  // 内联显示（在节点下方）
  inline: {
    maxHeight: number;  // 最大高度
    collapsible: boolean;  // 可折叠
  };
  
  // 面板显示（右侧面板）
  panel: {
    width: number;  // 面板宽度
    tabs: Array<{
      id: string;
      label: string;
      content: React.ReactNode;
    }>;
  };
  
  // 弹窗显示（模态框）
  modal: {
    width: number;
    height: number;
    title: string;
  };
  
  // 下载（文件导出）
  download: {
    filename: string;
    format: 'json' | 'csv' | 'xlsx' | 'pdf' | 'markdown';
  };
}
```

---

## 🚀 高级特性详解

### 1. 同步 vs 异步执行

**同步执行** (Sync):
- 节点按顺序执行，前一个完成后才执行下一个
- 适用场景：数据依赖强、需要保证顺序
- 示例：术语翻译 → 学术搜索（搜索依赖翻译结果）

**异步执行** (Async):
- 节点可以并行执行，不等待前置节点完成
- 适用场景：独立任务、批量处理
- 示例：同时搜索 PubMed、OpenAlex、CORE

**实现**:
```python
# backend-python/orchestrator/execution_engine.py

class ExecutionEngine:
    async def execute_node(self, node: WorkflowNode, state: WorkflowState):
        """执行单个节点"""
        if node.execution.mode == 'sync':
            # 同步执行：等待完成
            result = await self._execute_tool(node)
            state.nodes_output[node.id] = result
        else:
            # 异步执行：创建任务但不等待
            task = asyncio.create_task(self._execute_tool(node))
            state.pending_tasks[node.id] = task
    
    async def execute_parallel_nodes(self, nodes: List[WorkflowNode]):
        """并行执行多个节点"""
        tasks = [self._execute_tool(node) for node in nodes]
        results = await asyncio.gather(*tasks, return_exceptions=True)
        
        for node, result in zip(nodes, results):
            if isinstance(result, Exception):
                node.status = 'error'
                node.error = str(result)
            else:
                node.status = 'success'
                node.result = result
```

**前端可视化**:
```typescript
// 并行执行的节点会同时显示"运行中"状态
// Timeline 视图会显示重叠的执行时间段
```

---

### 2. 模型选择与并发控制

**每个节点可以指定不同的模型**:

```typescript
interface NodeExecution {
  model: string;  // 'gpt-4o', 'claude-3-opus', 'deepseek-v3', etc.
  
  // 模型配置
  modelConfig: {
    temperature: number;
    maxTokens: number;
    topP: number;
  };
  
  // 并发控制
  concurrency: number;  // 最大并发数
  rateLimit: {
    requests: number;  // 请求数
    period: number;  // 时间窗口（秒）
  };
}
```

**使用场景**:

1. **智能性要求高的节点** → 使用 GPT-4o / Claude-3-Opus
   - 综述生成
   - 复杂推理
   - 创意写作

2. **指令遵循性要求高的节点** → 使用 GPT-4o-mini / Claude-3-Haiku
   - 数据提取
   - 格式转换
   - 简单分类

3. **成本敏感的节点** → 使用 DeepSeek-V3 / Qwen
   - 批量处理
   - 简单查询
   - 数据清洗

**实现**:
```python
class ModelManager:
    def __init__(self):
        self.models = {
            'gpt-4o': {'provider': 'openai', 'rpm': 500, 'tpm': 150000},
            'claude-3-opus': {'provider': 'anthropic', 'rpm': 50, 'tpm': 40000},
            'deepseek-v3': {'provider': 'deepseek', 'rpm': 1000, 'tpm': 500000},
        }
        self.rate_limiters = {}  # 每个模型的速率限制器
    
    async def call_model(self, model: str, messages: List, node_id: str):
        """调用指定模型，自动处理速率限制"""
        # 获取或创建速率限制器
        if model not in self.rate_limiters:
            config = self.models[model]
            self.rate_limiters[model] = RateLimiter(
                requests=config['rpm'],
                period=60
            )
        
        # 等待速率限制
        await self.rate_limiters[model].acquire()
        
        # 调用模型
        try:
            response = await self._call_llm(model, messages)
            return response
        except Exception as e:
            # 处理错误（重试、降级等）
            return await self._handle_error(model, messages, e)
```

**前端 UI**:
```typescript
// 节点编辑器中的模型选择器
<select value={node.execution.model} onChange={handleModelChange}>
  <optgroup label="高智能（适合复杂任务）">
    <option value="gpt-4o">GPT-4o ($0.005/1K tokens)</option>
    <option value="claude-3-opus">Claude-3-Opus ($0.015/1K tokens)</option>
  </optgroup>
  <optgroup label="平衡（适合一般任务）">
    <option value="gpt-4o-mini">GPT-4o-mini ($0.0001/1K tokens)</option>
    <option value="claude-3-haiku">Claude-3-Haiku ($0.0008/1K tokens)</option>
  </optgroup>
  <optgroup label="经济（适合批量任务）">
    <option value="deepseek-v3">DeepSeek-V3 ($0.00014/1K tokens)</option>
    <option value="qwen-max">Qwen-Max ($0.0002/1K tokens)</option>
  </optgroup>
</select>

// 显示模型建议
<div className="model-suggestion">
  💡 建议: 此节点涉及复杂推理，推荐使用 GPT-4o 或 Claude-3-Opus
</div>
```

---

### 3. AI 辅助节点编辑

**功能**:
1. 解释节点功能
2. 优化节点参数
3. 修复节点错误
4. 生成测试数据
5. 推荐最佳模型

**实现**:
```python
# backend-python/orchestrator/ai_assistant.py

class NodeAIAssistant:
    def __init__(self, llm):
        self.llm = llm
    
    async def explain_node(self, node: WorkflowNode) -> str:
        """解释节点功能"""
        tool = get_tool(node.tool)
        
        prompt = f"""请用简单的语言解释这个工作流节点的功能：

节点名称: {node.name}
工具: {node.tool}
工具文档: {tool.__doc__}
参数: {json.dumps(node.params, indent=2)}

请解释：
1. 这个节点做什么？
2. 输入是什么？
3. 输出是什么？
4. 适用场景是什么？

用 2-3 句话简洁说明。"""
        
        response = await self.llm.ainvoke([HumanMessage(content=prompt)])
        return response.content
    
    async def optimize_params(self, node: WorkflowNode) -> List[Suggestion]:
        """优化节点参数"""
        tool = get_tool(node.tool)
        
        prompt = f"""请分析这个工作流节点的参数配置，并提供优化建议：

节点: {node.name}
工具: {node.tool}
当前参数: {json.dumps(node.params, indent=2)}
当前执行配置: {json.dumps(node.execution, indent=2)}

请提供优化建议，包括：
1. 参数值是否合理？
2. 是否缺少重要参数？
3. 执行配置是否最优？
4. 模型选择是否合适？

返回 JSON 格式的建议列表。"""
        
        response = await self.llm.ainvoke([HumanMessage(content=prompt)])
        suggestions = json.loads(response.content)
        return suggestions
    
    async def fix_error(self, node: WorkflowNode, error: str) -> List[Fix]:
        """修复节点错误"""
        prompt = f"""节点执行失败，请诊断问题并提供修复方案：

节点: {node.name}
工具: {node.tool}
参数: {json.dumps(node.params, indent=2)}
错误信息: {error}

请提供：
1. 错误原因诊断
2. 具体修复步骤
3. 修改后的参数配置

返回 JSON 格式。"""
        
        response = await self.llm.ainvoke([HumanMessage(content=prompt)])
        fixes = json.loads(response.content)
        return fixes
    
    async def recommend_model(self, node: WorkflowNode) -> str:
        """推荐最佳模型"""
        prompt = f"""请为这个工作流节点推荐最合适的 LLM 模型：

节点: {node.name}
工具: {node.tool}
任务描述: {node.params.get('description', '')}

可选模型:
- GPT-4o: 高智能，适合复杂推理，$0.005/1K tokens
- Claude-3-Opus: 高智能，适合创意写作，$0.015/1K tokens
- GPT-4o-mini: 平衡，适合一般任务，$0.0001/1K tokens
- DeepSeek-V3: 经济，适合批量任务，$0.00014/1K tokens

请推荐最合适的模型，并说明理由。"""
        
        response = await self.llm.ainvoke([HumanMessage(content=prompt)])
        return response.content
```

**前端集成**:
```typescript
// src/features/orchestrator/components/AIAssistantPanel.tsx

function AIAssistantPanel({ node }: { node: WorkflowNode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  
  const handleAsk = async () => {
    // 发送问题到后端
    const response = await fetch('/api/orchestrator/ai-assistant', {
      method: 'POST',
      body: JSON.stringify({
        node_id: node.id,
        question: input,
      }),
    });
    
    const answer = await response.json();
    setMessages([...messages, { role: 'user', content: input }, { role: 'assistant', content: answer }]);
  };
  
  return (
    <div className="ai-assistant-panel">
      <div className="messages">
        {messages.map((msg, i) => (
          <div key={i} className={`message ${msg.role}`}>
            {msg.content}
          </div>
        ))}
      </div>
      
      <div className="quick-actions">
        <button onClick={() => handleQuickAction('explain')}>
          解释这个节点
        </button>
        <button onClick={() => handleQuickAction('optimize')}>
          优化参数
        </button>
        <button onClick={() => handleQuickAction('recommend-model')}>
          推荐模型
        </button>
      </div>
      
      <input
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="问我任何关于这个节点的问题..."
      />
    </div>
  );
}
```

---

### 4. 数据流向与连接逻辑

**一对多（Fan-out）**:
```python
# 场景：并行搜索多个数据库
Node_Search_Query
    ├─> Node_PubMed_Search
    ├─> Node_OpenAlex_Search
    └─> Node_CORE_Search

# 实现
class FanOutNode:
    async def execute(self, input_data):
        # 将输入数据复制到所有子节点
        tasks = []
        for child in self.children:
            tasks.append(child.execute(input_data))
        
        # 并行执行
        results = await asyncio.gather(*tasks)
        return results
```

**多对一（Fan-in / Merge）**:
```python
# 场景：聚合多个搜索结果
Node_PubMed_Search ─┐
Node_OpenAlex_Search─┼─> Node_Merge_Results
Node_CORE_Search ────┘

# 实现
class MergeNode:
    async def execute(self, *inputs):
        # 等待所有输入完成
        all_results = []
        for input_data in inputs:
            all_results.extend(input_data)
        
        # 去重、排序、合并
        merged = self.merge_strategy(all_results)
        return merged
```

**条件分支（Conditional）**:
```python
# 场景：根据结果决定下一步
Node_Search
    ├─> Node_Process_Results (if results > 0)
    └─> Node_Fallback_Search (if results == 0)

# 实现
class ConditionalNode:
    async def execute(self, input_data):
        condition_result = self.evaluate_condition(input_data)
        
        if condition_result:
            return await self.true_branch.execute(input_data)
        else:
            return await self.false_branch.execute(input_data)
```

**循环（Loop）**:
```python
# 场景：迭代优化
Node_Generate_Query
    ↓
Node_Search
    ↓
Node_Evaluate_Results
    ↓ (if not satisfied)
    └─> Node_Refine_Query ─> (back to Node_Search)

# 实现
class LoopNode:
    async def execute(self, input_data):
        max_iterations = self.config.get('max_iterations', 10)
        
        for i in range(max_iterations):
            result = await self.body.execute(input_data)
            
            # 检查退出条件
            if self.should_exit(result):
                return result
            
            # 更新输入数据
            input_data = self.transform_input(result)
        
        return result
```

**数据映射**:
```typescript
// 前端配置数据映射
interface DataMapping {
  // 源节点.输出字段 → 目标节点.输入字段
  mappings: Array<{
    source: string;  // "node1.output.translation.target"
    target: string;  // "query"
    transform?: string;  // 可选的转换函数
  }>;
}

// 示例
const edge: WorkflowEdge = {
  source: 'node1',  // 术语翻译节点
  target: 'node2',  // 学术搜索节点
  dataMapping: {
    'query': '{{node1.output.target}}',  // 使用翻译结果作为搜索查询
    'provider': 'pubmed',  // 固定值
    'use_mesh': true,  // 固定值
  },
};
```

---

### 5. 输出结果展示

**多种展示格式**:

```typescript
interface OutputFormat {
  // JSON（默认）
  json: {
    pretty: boolean;  // 格式化
    collapsible: boolean;  // 可折叠
  };
  
  // 表格
  table: {
    columns: string[];  // 显示的列
    sortable: boolean;  // 可排序
    filterable: boolean;  // 可筛选
    exportable: boolean;  // 可导出
  };
  
  // Markdown
  markdown: {
    syntax: 'gfm' | 'commonmark';
    renderMath: boolean;  // 渲染数学公式
  };
  
  // 图表
  chart: {
    type: 'bar' | 'line' | 'pie' | 'scatter' | 'network';
    config: Record<string, any>;  // 图表配置
  };
  
  // 自定义（React 组件）
  custom: {
    component: string;  // 组件名称
    props: Record<string, any>;  // 组件属性
  };
}
```

**展示位置**:

1. **内联（Inline）**: 在节点下方直接显示
   - 适合：简短结果、快速预览
   - 示例：翻译结果、单个数值

2. **面板（Panel）**: 右侧滑出面板
   - 适合：中等长度结果、需要详细查看
   - 示例：论文列表、搜索结果

3. **弹窗（Modal）**: 模态对话框
   - 适合：重要结果、需要用户确认
   - 示例：错误信息、警告提示

4. **下载（Download）**: 导出文件
   - 适合：大量数据、需要离线查看
   - 示例：完整论文列表、知识图谱数据

**实现示例**:
```typescript
// src/features/orchestrator/components/ResultDisplay.tsx

function ResultDisplay({ node, result }: { node: WorkflowNode; result: any }) {
  const format = node.output.format;
  const display = node.output.display;
  
  // 根据格式渲染
  const renderContent = () => {
    switch (format) {
      case 'json':
        return <JSONViewer data={result} />;
      case 'table':
        return <DataTable data={result} columns={node.output.columns} />;
      case 'markdown':
        return <MarkdownRenderer content={result} />;
      case 'chart':
        return <ChartRenderer data={result} config={node.output.chartConfig} />;
      default:
        return <pre>{JSON.stringify(result, null, 2)}</pre>;
    }
  };
  
  // 根据显示位置渲染
  switch (display) {
    case 'inline':
      return (
        <div className="result-inline">
          {renderContent()}
        </div>
      );
    case 'panel':
      return (
        <ResultPanel>
          {renderContent()}
        </ResultPanel>
      );
    case 'modal':
      return (
        <Modal>
          {renderContent()}
        </Modal>
      );
    case 'download':
      return (
        <DownloadButton
          data={result}
          filename={`${node.name}_result.${format}`}
        />
      );
  }
}
```

---

## 🔧 后端实现

### 1. LangGraph Workflow Engine

```python
# backend-python/orchestrator/workflow_engine.py

from typing import Dict, List, Any
from langgraph.graph import StateGraph, END
from langchain_core.messages import HumanMessage, AIMessage

class WorkflowEngine:
    """
    LangGraph 工作流引擎
    """
    
    def __init__(self):
        self.tools = self._load_all_tools()
        self.workflows = {}
    
    def _load_all_tools(self) -> Dict[str, Any]:
        """加载所有可用工具"""
        from tools.search_tools import web_search, academic_search
        from tools.terminology_tools import (
            search_terminology,
            translate_terminology,
            get_terminology_definition,
            get_terminology_details,
        )
        
        return {
            'web_search': web_search,
            'academic_search': academic_search,
            'search_terminology': search_terminology,
            'translate_terminology': translate_terminology,
            'get_terminology_definition': get_terminology_definition,
            'get_terminology_details': get_terminology_details,
            # ... 加载 MCP 工具
            # ... 加载 Skills
        }
    
    def parse_workflow_from_nl(self, user_input: str) -> Dict:
        """
        从自然语言解析工作流
        
        使用 LLM 分析用户输入，生成工作流定义
        """
        from langchain_openai import ChatOpenAI
        
        llm = ChatOpenAI(model="gpt-4o", temperature=0)
        
        prompt = f"""你是一个学术工作流设计专家。用户描述了一个研究任务，请将其拆解为具体的工作流步骤。

用户输入: {user_input}

可用工具:
{self._format_tool_list()}

请生成一个 JSON 格式的工作流定义，包含以下字段:
- name: 工作流名称
- description: 工作流描述
- nodes: 节点列表，每个节点包含:
  - id: 节点 ID
  - type: 节点类型 (tool/condition/loop/merge/llm)
  - name: 节点名称
  - tool: 工具名称（如果 type='tool'）
  - params: 工具参数
- edges: 边列表，每个边包含:
  - source: 源节点 ID
  - target: 目标节点 ID

示例:
{{
  "name": "文献综合分析",
  "description": "自动检索、解析、分析学术文献",
  "nodes": [
    {{
      "id": "node1",
      "type": "tool",
      "name": "术语翻译",
      "tool": "translate_terminology",
      "params": {{
        "term": "量子计算",
        "source_lang": "zh",
        "target_lang": "en"
      }}
    }},
    {{
      "id": "node2",
      "type": "tool",
      "name": "学术搜索",
      "tool": "academic_search",
      "params": {{
        "query": "{{{{node1.output.target}}}}",
        "provider": "pubmed",
        "use_mesh": true,
        "max_results": 50
      }}
    }}
  ],
  "edges": [
    {{"source": "node1", "target": "node2"}}
  ]
}}

请生成工作流定义:"""
        
        response = llm.invoke([HumanMessage(content=prompt)])
        
        import json
        workflow_def = json.loads(response.content)
        
        return workflow_def
    
    def build_langgraph(self, workflow_def: Dict) -> StateGraph:
        """
        从工作流定义构建 LangGraph
        """
        from typing import TypedDict, Annotated
        
        # 定义状态
        class WorkflowState(TypedDict):
            nodes_output: Dict[str, Any]
            current_node: str
            error: str
        
        # 创建图
        graph = StateGraph(WorkflowState)
        
        # 添加节点
        for node in workflow_def['nodes']:
            if node['type'] == 'tool':
                # 创建工具节点
                def create_tool_node(node_def):
                    def tool_node(state: WorkflowState) -> WorkflowState:
                        tool = self.tools[node_def['tool']]
                        
                        # 解析参数（支持引用其他节点的输出）
                        params = self._resolve_params(
                            node_def['params'],
                            state['nodes_output']
                        )
                        
                        # 调用工具
                        try:
                            result = tool.invoke(params)
                            state['nodes_output'][node_def['id']] = result
                        except Exception as e:
                            state['error'] = str(e)
                        
                        return state
                    
                    return tool_node
                
                graph.add_node(node['id'], create_tool_node(node))
        
        # 添加边
        for edge in workflow_def['edges']:
            graph.add_edge(edge['source'], edge['target'])
        
        # 设置入口和出口
        graph.set_entry_point(workflow_def['nodes'][0]['id'])
        graph.add_edge(workflow_def['nodes'][-1]['id'], END)
        
        return graph.compile()
    
    def execute_workflow(
        self,
        workflow_id: str,
        on_node_start: callable = None,
        on_node_complete: callable = None,
        on_node_error: callable = None,
    ) -> Dict:
        """
        执行工作流
        
        Args:
            workflow_id: 工作流 ID
            on_node_start: 节点开始回调
            on_node_complete: 节点完成回调
            on_node_error: 节点错误回调
        
        Returns:
            执行结果
        """
        workflow = self.workflows[workflow_id]
        graph = workflow['graph']
        
        # 执行
        result = graph.invoke({
            'nodes_output': {},
            'current_node': '',
            'error': '',
        })
        
        return result
    
    def _resolve_params(self, params: Dict, nodes_output: Dict) -> Dict:
        """
        解析参数，支持引用其他节点的输出
        
        例如: "{{node1.output.target}}" → nodes_output['node1']['target']
        """
        import re
        
        resolved = {}
        for key, value in params.items():
            if isinstance(value, str) and '{{' in value:
                # 解析引用
                pattern = r'\{\{([^}]+)\}\}'
                matches = re.findall(pattern, value)
                
                for match in matches:
                    parts = match.split('.')
                    node_id = parts[0]
                    path = parts[1:]
                    
                    # 获取引用的值
                    ref_value = nodes_output.get(node_id, {})
                    for p in path:
                        ref_value = ref_value.get(p, '')
                    
                    # 替换
                    value = value.replace(f'{{{{{match}}}}}', str(ref_value))
            
            resolved[key] = value
        
        return resolved
    
    def _format_tool_list(self) -> str:
        """格式化工具列表"""
        lines = []
        for name, tool in self.tools.items():
            lines.append(f"- {name}: {tool.__doc__}")
        return '\n'.join(lines)
```

### 2. FastAPI 端点

```python
# backend-python/orchestrator/api.py

from fastapi import FastAPI, WebSocket
from pydantic import BaseModel
from typing import Dict, Any
import json

app = FastAPI()
engine = WorkflowEngine()

class WorkflowCreateRequest(BaseModel):
    user_input: str

class WorkflowExecuteRequest(BaseModel):
    workflow_id: str

@app.post("/api/orchestrator/parse")
async def parse_workflow(request: WorkflowCreateRequest):
    """
    从自然语言解析工作流
    """
    try:
        workflow_def = engine.parse_workflow_from_nl(request.user_input)
        
        # 保存工作流
        workflow_id = str(uuid.uuid4())
        graph = engine.build_langgraph(workflow_def)
        engine.workflows[workflow_id] = {
            'definition': workflow_def,
            'graph': graph,
        }
        
        return {
            'workflow_id': workflow_id,
            'definition': workflow_def,
        }
    except Exception as e:
        return {'error': str(e)}

@app.websocket("/api/orchestrator/execute/{workflow_id}")
async def execute_workflow(websocket: WebSocket, workflow_id: str):
    """
    执行工作流（WebSocket 流式返回）
    """
    await websocket.accept()
    
    try:
        def on_node_start(node_id: str, node_name: str):
            websocket.send_json({
                'type': 'node_start',
                'node_id': node_id,
                'node_name': node_name,
            })
        
        def on_node_complete(node_id: str, output: Any):
            websocket.send_json({
                'type': 'node_complete',
                'node_id': node_id,
                'output': output,
            })
        
        def on_node_error(node_id: str, error: str):
            websocket.send_json({
                'type': 'node_error',
                'node_id': node_id,
                'error': error,
            })
        
        result = engine.execute_workflow(
            workflow_id,
            on_node_start=on_node_start,
            on_node_complete=on_node_complete,
            on_node_error=on_node_error,
        )
        
        await websocket.send_json({
            'type': 'workflow_complete',
            'result': result,
        })
    except Exception as e:
        await websocket.send_json({
            'type': 'error',
            'error': str(e),
        })
    finally:
        await websocket.close()
```

---

## 📦 实现计划

### Phase 1: 基础架构（1-2 周）
- [ ] 创建 WorkflowCanvas 组件（React Flow）
- [ ] 创建 NodeEditor 组件
- [ ] 创建 ToolPalette 组件
- [ ] 创建 ExecutionMonitor 组件
- [ ] Python WorkflowEngine 基础实现

### Phase 2: 工具集成（1 周）
- [ ] 集成所有搜索工具
- [ ] 集成所有术语工具
- [ ] 集成 MCP 工具（动态加载）
- [ ] 集成 Skills（动态加载）

### Phase 3: 自然语言解析（1 周）
- [ ] 实现 `parse_workflow_from_nl()`
- [ ] 优化提示词
- [ ] 测试各种场景

### Phase 4: 执行引擎（1 周）
- [ ] 实现 `build_langgraph()`
- [ ] 实现 `execute_workflow()`
- [ ] WebSocket 流式返回
- [ ] 错误处理和重试

### Phase 5: 高级功能（1-2 周）
- [ ] 工作流模板库
- [ ] 工作流导入/导出
- [ ] 工作流版本控制
- [ ] 工作流分享

---

## ✅ 总结

这个设计方案将学术编排器打造成一个**强大的可视化工作流编排平台**，具备：

1. **自然语言创建**: 用户用自然语言描述需求，LLM 自动生成工作流
2. **可视化编辑**: 拖拽式节点编辑，直观清晰
3. **完整工具集**: 搜索、术语、MCP、Skills 全部集成
4. **实时执行**: WebSocket 流式返回，实时监控
5. **可复用**: 工作流可保存为模板，一键复用

问答界面保持轻量，学术编排器承载复杂流程，**各司其职，完美分工**！

需要我开始实现吗？
