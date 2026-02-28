# ASchenmo Academic — 桌面端优化重构版全模块开发计划 & API接口对接协定 (2026最终对齐版)

> **目标**: 继承原有详细模块拆分结构（任务拆解表格、IPC接口定义、数据模型、函数调用链），全面转为**纯桌面端应用**（Tauri v2），支持完全离线运行。通过**机构登录（CARSI/CSTCloud/OSS SSO）**自动代理付费数据库（Elsevier/Wiley）。向量检索切换为 **LanceDB**（优于 zvec），持久化完全借鉴 Antigravity-Manager，UI/RAG 底座复用 AnythingLLM + LobeChat，避免重复造轮子。开发周期可缩短 40%+。

---

## 0. 技术栈统一决策（优化后）

| 层级 | 技术选型 | 说明 & 复用理由 |
|------|---------|----------------|
| **桌面框架** | Tauri v2 + React 18 (Vite) | 轻量原生桌面，Rust 主进程与前端通信桥梁 |
| **前端 UI 底座** | LobeChat 桌面模板 + shadcn/ui | 成熟美观的聊天/文件面板/侧边栏，省 80% UI 工作量 |
| **RAG/知识库底座** | AnythingLLM 桌面版（本地模式） | 内置文档解析、向量、聊天、持久化，直接包装扩展 |
| **向量数据库** | LanceDB（嵌入式本地） | 比 zvec 更成熟，Rust/Python/JS 三端原生支持，亿级向量，社区活跃 |
| **状态管理** | Zustand | 全局状态管理（无 HTTP API，废弃 TanStack Query） |
| **主进程后端** | Rust (Tauri Core) | 本地 SQLite、文件系统、机构 Token 注入、IPC 路由 |
| **持久化** | SQLite + `~/.ASchenmo-Academic/` | 复用 Antigravity-Manager 的 JSON + SQLite + 设备指纹逻辑 |
| **机构认证** | tauri-plugin-oauth2 + WebView | 标准 OIDC 流程，无需手写，支持 CARSI/CSTCloud/OSS |
| **AI 计算侧车** | Python 3.12 | 仅用于 LangGraph 编排 + 绘图沙箱，其余全部 Rust 化 |
| **LLM 聚合** | LiteLLM Proxy（内嵌侧车） | 统一代理各类云端大模型接口 |
| **文档解析** | MinerU Cloud API | 云端解析后全量落盘本地，仅外传文件内容 |

> [!IMPORTANT]
> **本地优先 + 复用优先铁律**：所有能复用的成熟开源项目全部直接集成（AnythingLLM、LobeChat、LanceDB、tauri-plugin-oauth2），只写胶水代码和自定义模块。独立模块本地内存占用 < 150MB。禁止组件内直接发 HTTP 请求，一律使用 Tauri IPC。

---

## 1. 项目结构（Tauri + AnythingLLM 包装版）

```text
ASchenmo-Academic/
├── src-tauri/                  # Rust 主进程
│   ├── src/
│   │   ├── main.rs             # Tauri 入口点
│   │   ├── commands/           # IPC 命令 (chat、kb、sciplot 等按模块拆分)
│   │   ├── core/               # LanceDB、SQLite、持久化（复用 Antigravity-Manager 逻辑）
│   │   └── sidecar/            # Python 侧车管理
│   ├── Cargo.toml
│   └── tauri.conf.json
├── src/                        # React 前端（基于 LobeChat 模板）
│   ├── features/               # 自定义扩展模块（9 大功能模块覆盖）
│   │   ├── chat/               # Module 2: ChatAgent (包装 AnythingLLM 聊天)
│   │   ├── sciplot/            # Module 3: SciPlotAgent
│   │   ├── biodiagram/         # Module 4: BioDiagramAgent (Draw.io 嵌入)
│   │   ├── knowledgebase/      # Module 5: KnowledgeBase (AnythingLLM 文档管理)
│   │   ├── upscayl/            # Module 6: UpscaylService
│   │   ├── knowledgegraph/     # Module 7: KnowledgeGraph (LanceDB + GraphRAG)
│   │   ├── review/             # Module 8: ReviewAssistant
│   │   └── orchestrator/       # Module 9: AcademicOrchestrator (LangGraph)
│   ├── stores/                 # Zustand 全局状态
│   ├── services/               # IPC Client 封装 (前端 → Rust)
│   └── types/                  # TypeScript 类型定义
├── anything-llm/               # AnythingLLM 桌面版（git submodule）
├── backend-python/             # LangGraph 侧车
├── packages/shared/            # 共享 Schema (Rust ↔ Python)
└── README.md
```

---

## 2. 共享层 — 统一 IPC 接口与通信约定

### 2.1 统一响应结构 `BaseResponse`

```typescript
// src/types/base.ts
export interface BaseResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  timestamp: string;
  request_id: string;
}

export interface PaginatedResponse<T> extends BaseResponse<T> {
  total: number;
  page: number;
  page_size: number;
}
```

```rust
// src-tauri/src/utils/response.rs
#[derive(serde::Serialize)]
pub struct BaseResponse<T: serde::Serialize> {
    pub success: bool,
    pub data: Option<T>,
    pub error: Option<String>,
    pub timestamp: String,
    pub request_id: String,
}
```

### 2.2 前端 IPC API Client 封装

```typescript
// src/services/tauri-client.ts
import { invoke } from '@tauri-apps/api/core';
import { listen, Event } from '@tauri-apps/api/event';

export async function ipcInvoke<T>(command: string, payload: any = {}): Promise<BaseResponse<T>> {
  try {
    const res = await invoke<BaseResponse<T>>(command, payload);
    if (!res.success) throw new Error(res.error);
    return res;
  } catch (err: any) {
    console.error(`[IPC Error] ${command}:`, err);
    throw err;
  }
}

// 模拟 SSE 流式推送
export function ipcStream(eventName: string, onChunk: (data: any) => void) {
  return listen(eventName, (event: Event<any>) => onChunk(event.payload));
}
```

```typescript
// src/services/ 目录结构（每模块独立 Service 文件）
services/
├── chatService.ts       → invoke('chat_*')
├── sciplotService.ts    → invoke('sciplot_*')
├── kbService.ts         → invoke('kb_*')
├── kgService.ts         → invoke('kg_*')
├── reviewService.ts     → invoke('review_*')
└── orchestratorService.ts → invoke('orchestrator_*')
```

---

## 3. 各模块详细开发计划

---

### Module 1: Infrastructure 基础设施与机构认证

#### 任务拆解

| # | 任务 | 产出 | 优先级 |
|---|------|------|--------|
| 1.1 | 初始化 Tauri v2 + LobeChat 模板 | 完整桌面框架骨架 | P0 |
| 1.2 | 集成 LanceDB 本地向量引擎 | 替换 zvec，Rust/Python 双端绑定 | P0 |
| 1.3 | 复用 Antigravity-Manager 持久化逻辑 | `~/.ASchenmo-Academic/` + SQLite + 设备指纹 | P0 |
| 1.4 | 实现 `tauri-plugin-oauth2` 机构登录 | CARSI/CSTCloud/OSS OIDC 全流程 | P0 |
| 1.5 | 包装 AnythingLLM 桌面版作为 RAG 底座 | 聊天、向量、文档管理底层 | P0 |
| 1.6 | 配置 Tauri 自动更新 + 打包分发 | `.exe`/`.dmg`/`.AppImage` | P1 |

#### IPC 接口定义

```typescript
ipcInvoke('get_app_config') → BaseResponse<AppConfig>

// tauri-plugin-oauth2 完成 webview OIDC 后，回调存 Token
ipcInvoke('login_institution', { provider: "carsi" | "cstcloud" | "oss" }) → BaseResponse<AuthSession>
```

#### 数据模型

```typescript
interface AppConfig {
  available_providers: string[];
  available_models: { [provider: string]: string[] };
  institution_supported: string[];
  version: string;
}

interface AuthSession {
  institution_token: string;
  device_fingerprint: string; // SHA-256(MAC + CPU ID)
  expires_at: string;
  provider: string;
}
```

#### 函数调用链 (机构代理注入)

```text
1. 用户在 AuthModal 点击 CARSI 登录
2. Frontend 调用 ipcInvoke('login_institution', { provider: "carsi" })
3. Rust: tauri-plugin-oauth2 打开 WebView 指向 CARSI OIDC 端点
4. OIDC 成功后，Deep Link 携带 Token 回调到 Rust
5. Rust 写入 ~/.ASchenmo-Academic/accounts.json（含 device_fingerprint）
6. 后续任何需访问 Elsevier/Wiley 的请求，Rust 拦截并自动注入请求头
```

---

### Module 2: ChatAgent 智能对话

#### 任务拆解

| # | 任务 | 说明 |
|---|------|------|
| 2.1 | 包装 AnythingLLM 聊天界面 | 直接复用其聊天组件，只扩展自定义标注能力 |
| 2.2 | Rust: 会话持久化 | SQLite + Antigravity-Manager 风格本地记录 |
| 2.3 | PDF 上传 → MinerU 云端 → LanceDB 本地 | 只存 MD + 本地图片，向量入 LanceDB |
| 2.4 | RAG 检索（LanceDB） | 直接调用 AnythingLLM 内置引擎，挂载 LanceDB |
| 2.5 | 机构付费数据库代理 | Token 由 M1 持久化，此处透明注入 |
| 2.6 | 前端流式渲染 | 直接复用 LobeChat 的 `StreamMessage` 组件 |
| 2.7 | PubMed 深度思考模式 | Python 侧车调用 PubMed API + LangGraph ReAct |

#### IPC 接口定义

```typescript
// 会话管理
ipcInvoke('chat_session_create', { title, provider, model }) → BaseResponse<ChatSession>
ipcInvoke('chat_session_list', { limit, offset }) → PaginatedResponse<ChatSession>
ipcInvoke('chat_session_delete', { id }) → BaseResponse<null>

// 消息发送 (流式)
ipcInvoke('chat_send_message', { session_id, content, use_rag, deep_think }) → BaseResponse<{ request_id: string }>
// 前端监听: ipcStream(`chat_stream_${request_id}`, onChunk)

// 文档处理
ipcInvoke('chat_document_upload', { file_path }) → BaseResponse<DocumentUploadResult>
ipcInvoke('chat_document_status', { task_id }) → BaseResponse<DocumentParseStatus>
```

#### 数据模型

```typescript
interface ChatSession {
  id: string;
  title: string;
  provider: string;
  model: string;
  has_documents: boolean;
  message_count: number;
  created_at: string;
}

interface ChatMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  citations?: Citation[];
  model_used: string;
}

interface Citation {
  source_filename: string;
  page: number | null;
  chunk_text: string;
  relevance_score: number;
}

interface DocumentUploadResult {
  document_id: string;
  task_id: string;    // MinerU 任务 ID，用于轮询
  status: "parsing" | "ready" | "failed";
}
```

#### 函数调用链 (RAG + 流式)

```text
1. Frontend ChatInput.onSend(content)
2. ipcInvoke('chat_send_message', { session_id, content, use_rag: true })
3. Rust 验证 AuthSession Token 有效性
4. Rust [若 use_rag]:
   a. LanceDB.query(embedding(content), top_k=5)
   b. 组装 context_chunks + original_prompt
5. Rust → Python 侧车 (LiteLLM): 发送最终 Prompt
6. Python 接收 SSE Stream Chunk → stdout 打回 Rust
7. Rust Tauri emit('chat_stream_{request_id}', chunk)
8. Frontend ipcStream 拼装并渲染 Markdown + Citation 角标
9. 会话完成 → message 落盘 SQLite
```

---

### Module 3: SciPlotAgent 科研绘图

**复用优化**: 使用 LangChain Code Interpreter Tool 替代自建沙箱，直接获得安全执行环境。

#### 任务拆解

| # | 任务 | 说明 |
|---|------|------|
| 3.1 | Python 侧车: LangChain Code Interpreter 配置 | 安全沙箱，无需自建 eval 逻辑 |
| 3.2 | Python: SymPy 公式验证集成 | 代码执行前数学层面检验 |
| 3.3 | Rust/Python: Kaleido 本地导出 | 直接生成 SVG/PNG，落盘本地 |
| 3.4 | 前端: 图表构建器面板 | 色板选择、Hook Form 配置、尺寸参数 |
| 3.5 | 前端: ECharts / React-Plotly 实时预览 | 接收返回的 plot_json 实时渲染 |
| 3.6 | 前端: CSV/Excel 数据上传 | 本地解析后提供给制图逻辑 |

#### IPC 接口定义

```typescript
ipcInvoke('sciplot_generate', { input_type: "nl"|"code", content, source_language }) → BaseResponse<PlotResult>
ipcInvoke('sciplot_preview', { plot_json }) → BaseResponse<PlotPreview>
ipcInvoke('sciplot_export', { plot_id, format: "svg"|"png"|"pdf", dpi, upscale }) → BaseResponse<ExportResult>
ipcInvoke('sciplot_palettes_get') → BaseResponse<ColorPalette[]>
```

#### 数据模型

```typescript
interface PlotResult {
  plot_id: string;
  plot_json: Record<string, any>;  // Plotly/ECharts JSON 直接给前端渲染
  plotly_code: string;             // 生成的 Python 源代码
  local_preview_path: string;      // 预存图本地磁盘地址
  warnings: string[];
}

interface ExportResult {
  local_file_path: string;         // 系统绝对路径
  format: "svg" | "png" | "pdf";
  file_size: number;
}
```

#### 函数调用链

```text
1. Frontend 提交: ipcInvoke('sciplot_generate', { input_type: 'nl', content: "..." })
2. Rust → Python 侧车
3. Python: LangChain Code Interpreter Tool 执行:
   a. LLM: NL → Plotly Python 代码
   b. SymPy 验证数学表达式正确性
   c. 沙箱执行代码，提取 fig.to_json()
   d. Kaleido 渲染静态预览图
4. 返回 PlotResult，Rust 写入 SQLite sciplot_charts
5. Frontend ECharts 将 plot_json 渲染为可交互图表
```

---

### Module 4: BioDiagramAgent 生物医学机制图

**复用优化**: 直接嵌入 **Draw.io 桌面版**（开源），配合 Bioicons 本地库，零重复造轮子。

#### 任务拆解

| # | 任务 | 说明 |
|---|------|------|
| 4.1 | Tauri: 嵌入 Draw.io 桌面版 Webview | 利用 drawio-desktop 开源项目包装 |
| 4.2 | Rust: Bioicons 2800+ 图标离线 SQLite 索引 | 按类别、标签快速检索图元 |
| 4.3 | Python: LLM 图元匹配推荐系统 | NL 描述 → 推荐对应 Bioicons + 路线布局 |
| 4.4 | 前端: Draw.io 通信桥接 | postMessage 注入自定义图元 |

#### IPC 接口定义

```typescript
ipcInvoke('biodiagram_generate', { description, style, organisms }) → BaseResponse<BioDiagramResult>
ipcInvoke('biodiagram_icons_search', { keyword, category }) → BaseResponse<BioIcon[]>
```

#### 数据模型

```typescript
interface DiagramComponent {
  id: string;
  type: string;
  label: string;
  icon_id: string;
  position: { x: number; y: number; w: number; h: number };
  connections: string[];
}

interface BioDiagramResult {
  diagram_id: string;
  svg_content: string;              // 完整 SVG XML
  layout_xml: string;               // Draw.io XML 布局，可导入编辑
  components: DiagramComponent[];
}

interface BioIcon {
  id: string;
  name: string;
  category: string;
  tags: string[];
  local_svg_path: string;           // 本地资源路径
}
```

---

### Module 5: KnowledgeBase 知识库管理 (AnythingLLM + LanceDB)

**复用优化**: 直接复用 **AnythingLLM 的文档管理 + LanceDB 向量索引**，只写 Tauri IPC 包装层。

#### 任务拆解

| # | 任务 | 说明 |
|---|------|------|
| 5.1 | Rust: MinerU 调度器 | 上传 → 云端解析 → ZIP 下载 → 落盘 `~/.ASchenmo-Academic/docs/` |
| 5.2 | Rust/Python: 文档切割 → LanceDB | Rust 切词 + Python Embedding → 写入 LanceDB 本地库 |
| 5.3 | 前端: 文档库面板 (AnythingLLM 组件复用) | 上传、删除、解析进度展示 |
| 5.4 | 前端: PDF 双栏阅读器 (react-pdf) | 左侧原文 + 右侧翻译/批注，并排展示 |
| 5.5 | Python: 划词翻译 (LiteLLM) | 选中文本即时翻译，批注写数据库 |
| 5.6 | LanceDB Hybrid Search | 语义向量 + BM25 关键词混合检索 |

#### IPC 接口定义

```typescript
// 文档 CRUD
ipcInvoke('kb_upload', { file_path }) → BaseResponse<DocumentMeta>
ipcInvoke('kb_document_list') → PaginatedResponse<DocumentMeta>
ipcInvoke('kb_document_delete', { id }) → BaseResponse<null>

// 语义检索 (LanceDB + BM25 Hybrid)
ipcInvoke('kb_search', { query, search_type: "hybrid"|"semantic"|"keyword", top_k }) → BaseResponse<SearchResult[]>

// 批注
ipcInvoke('kb_annotation_add', { document_id, page, selected_text, note, color }) → BaseResponse<Annotation>
ipcInvoke('kb_annotations_list', { document_id }) → BaseResponse<Annotation[]>
```

#### 数据模型

```typescript
interface DocumentMeta {
  id: string;
  filename: string;
  local_path: string;           // ~/.ASchenmo-Academic/docs/uuid/
  status: "parsing"|"indexing"|"ready"|"failed";
  pages: number;
  chunks_created: number;
  institution_access: boolean;
  created_at: string;
}

interface SearchResult {
  document_id: string;
  document_name: string;
  chunk_text: string;
  page: number;
  score: number;
  highlight: string;            // <mark> 高亮 HTML 片段
}

interface Annotation {
  id: string;
  document_id: string;
  page: number;
  selected_text: string;
  note: string;
  color: string;
}
```

---

### Module 6: UpscaylService 图像超分

**本地优化**: 直接 Tauri 调用本地 ncnn CLI，零网络开销，处理速度最优。

#### 任务拆解

| # | 任务 | 说明 |
|---|------|------|
| 6.1 | Rust: 子进程管理封装 (`std::process::Command`) | 调起 `upscayl-ncnn` 并监控进度事件 |
| 6.2 | 前端: 图片对比面板 (`react-compare-image`) | 滑块对比超分前后效果 |

#### IPC 接口定义

```typescript
// 后台执行，前端通过 ipcStream 监听进度
ipcInvoke('upscayl_process', { image_path, scale: 2|4|8, model: "realesrgan-x4plus" }) → BaseResponse<UpscaylResult>
// 前端监听进度: ipcStream('upscayl_progress', ({ percent, eta }) => ...)
```

#### 数据模型

```typescript
interface UpscaylResult {
  status: "completed" | "failed";
  original_path: string;
  upscaled_path: string;        // 落盘的本机文件地址
  original_size: { w: number; h: number };
  upscaled_size: { w: number; h: number };
  processing_time_ms: number;
}
```

---

### Module 7: KnowledgeGraph 知识图谱 (LanceDB + GraphRAG)

**复用优化**: LanceDB 替代 Neo4j Aura Cloud，实体关系同样持久化本地，降低外部依赖。

#### 任务拆解

| # | 任务 | 说明 |
|---|------|------|
| 7.1 | Python: GraphRAG 本地提取器 | 从文献集 LLM 抽取 "作者-引用-领域" 关系三元组 |
| 7.2 | Rust: LanceDB 图结构序列化存储 | nodes/edges 以 JSON 存入 LanceDB + SQLite 双写 |
| 7.3 | 前端: ECharts 力导向图 | 交互拖拽、关系筛选、中心节点爆炸视图 |

#### IPC 接口定义

```typescript
ipcInvoke('kg_papers_import', { identifiers: string[] }) → BaseResponse<ImportResult>
ipcInvoke('kg_graph_query', { center_node_id, depth, node_types }) → BaseResponse<GraphData>
ipcInvoke('kg_stats') → BaseResponse<KGStats>
```

#### 数据模型

```typescript
interface KGNode {
  id: string;
  type: "paper" | "author" | "institution" | "keyword";
  label: string;
  properties: Record<string, any>;
}

interface KGEdge {
  source: string;
  target: string;
  type: "cites" | "authored_by" | "published_in" | "has_keyword";
  weight: number;
}

interface GraphData {
  nodes: KGNode[];
  edges: KGEdge[];
}

interface KGStats {
  total_papers: number;
  total_authors: number;
  total_keywords: number;
  top_authors: Array<{ name: string; count: number }>;
}
```

---

### Module 8: ReviewAssistant 综述助手

#### 任务拆解

| # | 任务 | 说明 |
|---|------|------|
| 8.1 | Python: PRISMA / EQUATOR 指南 RAG | 离线向量化标准清单，写入 LanceDB |
| 8.2 | Python: LangGraph 综述生成流程 | 引言→方法→结果→讨论，逐节长文生成 |
| 8.3 | 前端: PRISMA 流程图可视化 | 动态渲染筛选漏斗图 |
| 8.4 | 前端: 富文本编辑器 + AI 写作辅助 | 引入 Tiptap 或 Lexical，段落级生成与修订 |

#### IPC 接口定义

```typescript
ipcInvoke('review_project_create', { title, review_type: "systematic"|"scoping"|"meta_analysis" }) → BaseResponse<ReviewProject>
ipcInvoke('review_project_list') → PaginatedResponse<ReviewProject>

// 流式生成章节（使用 ipcStream 接收）
ipcInvoke('review_section_generate', { project_id, section: "introduction"|"methods"|"results"|"discussion" }) → BaseResponse<{ stream_id: string }>

ipcInvoke('review_prisma_data', { project_id }) → BaseResponse<PrismaFlowData>
```

#### 数据模型

```typescript
interface ReviewProject {
  id: string;
  title: string;
  review_type: string;
  status: "setup"|"screening"|"extraction"|"synthesis"|"writing";
  progress: number;             // 0.0 ~ 1.0
  guideline: string;            // "PRISMA" | "CONSORT" | "STROBE"
}

interface PrismaFlowData {
  identification: { databases_searched: string[]; records_found: number };
  screening: { records_screened: number; records_excluded: number };
  eligibility: { assessed: number; excluded: number; reasons: string[] };
  included: { studies_included: number };
  flow_svg: string;             // PRISMA 流程 SVG
}
```

---

### Module 9: AcademicOrchestrator 学术编排器

#### 任务拆解

| # | 任务 | 说明 |
|---|------|------|
| 9.1 | Python: LangGraph 并发任务图定义 | 声明各模块为 Node，依赖关系为 Edge |
| 9.2 | Rust: 任务队列 + SQLite 状态追踪 | Pending→Running→Completed 全生命周期 |
| 9.3 | 前端: 多模块任务面板 | 流程树节点实时点亮，步骤失败快速反馈 |

#### IPC 接口定义

```typescript
ipcInvoke('orchestrator_task_submit', { name, steps: OrchestratorStep[] }) → BaseResponse<OrchestratorTask>
ipcInvoke('orchestrator_task_status', { id }) → BaseResponse<OrchestratorTask>
ipcInvoke('orchestrator_task_cancel', { id }) → BaseResponse<null>
// 实时进度: ipcStream('orchestrator_progress_{id}', onStepUpdate)
```

#### 数据模型

```typescript
interface OrchestratorStep {
  id: string;
  module: "chat" | "sciplot" | "kb" | "upscayl" | "kg" | "review";
  action: string;
  params: Record<string, any>;
  depends_on: string[];
}

interface OrchestratorTask {
  id: string;
  name: string;
  status: "pending" | "running" | "completed" | "failed";
  progress: number;
  steps: StepStatus[];
}

interface StepStatus {
  step_id: string;
  module: string;
  status: "pending" | "running" | "completed" | "failed";
  result?: any;
  error?: string;
  started_at?: string;
  completed_at?: string;
}
```

#### 函数调用链 (复合编排范例)

```text
1. Frontend 提交工作流: "PubMed 检索 → 生成知识图谱 → 绘制节点分布图 → 图像超分"
2. ipcInvoke('orchestrator_task_submit', { steps: [...] })
3. Rust 创建 Task，写入 SQLite，状态: pending。推给 Python 侧车。
4. Python LangGraph 并发调度:
   - Node1 [M2/M5]: RAG + 文献检索，输出结构化摘要JSON
   - Node2 [M7]: GraphRAG 从摘要提取三元组 → LanceDB 写入关系
   - Node3 [M3] (依赖Node2): Plotly 渲染实体度分布图
   - Node4 [M6] (依赖Node3): Upscayl 2x 放大生成的图表
5. 每个 Node 完成时，Python stdout → Rust 捕捉 → emit('orchestrator_progress_{id}', step_status)
6. Frontend 监听事件，面板对应步骤节点实时点亮或标红
```

---

## 4. 本地 SQLite 数据表设计（完全脱云）

数据库路径: `~/.ASchenmo-Academic/database.sqlite`（Rust SQLx 连接池维护）

```sql
CREATE TABLE chat_sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  institution_token TEXT,
  device_fingerprint TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),
  content TEXT NOT NULL,
  citations JSON,
  model_used TEXT,
  tokens_used INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE kb_documents (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  local_path TEXT NOT NULL,
  status TEXT DEFAULT 'parsing',
  pages INTEGER DEFAULT 0,
  chunks_created INTEGER DEFAULT 0,
  institution_access BOOLEAN DEFAULT 0,
  parsed_markdown TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE kb_annotations (
  id TEXT PRIMARY KEY,
  document_id TEXT REFERENCES kb_documents(id) ON DELETE CASCADE,
  page INTEGER,
  selected_text TEXT,
  note TEXT,
  color TEXT DEFAULT '#ffeb3b',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sciplot_charts (
  id TEXT PRIMARY KEY,
  title TEXT,
  chart_type TEXT,
  plot_json JSON,
  plotly_code TEXT,
  local_preview_path TEXT,    -- 本地磁盘绝对路径
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE orchestrator_tasks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  steps JSON NOT NULL,
  status TEXT DEFAULT 'pending',
  progress REAL DEFAULT 0.0,
  result JSON,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME
);

-- 性能关键索引
CREATE INDEX idx_chat_messages_session ON chat_messages(session_id);
CREATE INDEX idx_kb_documents_status ON kb_documents(status);
CREATE INDEX idx_orchestrator_status ON orchestrator_tasks(status);
```

> [!NOTE]
> 向量数据不入 SQLite，由 **LanceDB** 独立管理，存储于 `~/.ASchenmo-Academic/lancedb/` 目录。

---

## 5. 前端 Zustand Store 划分

```typescript
// src/stores/
├── useChatStore.ts          // 当前会话、消息列表、模型选择
├── useSciPlotStore.ts       // 当前图表配置、预览状态
├── useKBStore.ts            // 文档列表、搜索状态、批注
├── useKGStore.ts            // 图谱数据、筛选条件
├── useReviewStore.ts        // 综述项目、清单进度
├── useOrchestratorStore.ts  // 任务流状态、步骤树
└── useAppStore.ts           // 主题、侧栏折叠、全局通知、AuthSession
```

---

## 6. 跨模块复用关系图

```text
┌─────────────────────────────────────────────────────────┐
│           LanceDB (本地)  +  LiteLLM (云端代理)          │
│  (vector_query, embed, llm_chat, mineru_parse, ...)     │
└──────┬──────┬──────┬──────┬──────┬──────┬──────┬────────┘
       │      │      │      │      │      │      │
  ┌────▼──┐ ┌──▼───┐ ┌──▼──┐ ┌──▼───┐ ┌──▼──┐ ...
  │  M2   │ │  M3  │ │  M4 │ │  M5  │ │  M6 │
  │ Chat  │ │SciPlt│ │ Bio │ │  KB  │ │Upsc │
  └───┬───┘ └──┬───┘ └─────┘ └──┬───┘ └─────┘
      │        │                 │
  ┌───▼────────▼─────────────────▼──────────────┐
  │                 M8: ReviewAssistant           │
  │        (复用 KB 检索 + KG 引用 + LLM 写作)    │
  └──────────────────┬───────────────────────────┘
                     │
  ┌──────────────────▼───────────────────────────┐
  │          M9: AcademicOrchestrator             │
  │   LangGraph: 并发调用所有模块，聚合结果         │
  └──────────────────────────────────────────────┘
```

| 被复用的函数/服务 | 调用方 | 说明 |
|----------------|--------|------|
| `LanceDB.query(embed)` | M2, M5, M7, M8 | 所有 RAG/知识图谱/综述的向量检索 |
| `LiteLLM.completion()` | M2, M3, M4, M7, M8, M9 | LLM 推理统一入口 |
| `MinerU.parse()` | M2, M5 | PDF 解析，M2 上传的文档也进 KB |
| `Upscayl (M6)` | M3 (图表), M4 (机制图) | 图像超分被其他模块复用 |
| KB 语义检索 (`kb_search`) | M2 (RAG), M8 (综述) | 知识库模块被其他模块复用 |

---

## 7. 开发顺序 & 里程碑（优化后，总周期大幅缩短）

| Phase | 重点 | 预计用时 | 前置依赖 |
|-------|------|---------|---------|
| **Phase 1** | M1: Infrastructure (Tauri + LanceDB + AnythingLLM包装 + 机构登录) | 1 周 | 无 |
| **Phase 2** | M2: ChatAgent + M5: KnowledgeBase (基于 AnythingLLM，含 LanceDB) | 1.5 周 | M1 |
| **Phase 3** | M3: SciPlot + M6: Upscayl | 1.5 周 | M1 |
| **Phase 4** | M4: BioDiagram + M7: KnowledgeGraph | 1.5 周 | M1, M5, M6 |
| **Phase 5** | M8: ReviewAssistant + M9: Orchestrator | 1.5 周 | M5, M7 |
| **Phase 6** | 综合验收 + 打包分发 | 0.5 周 | 全部 |

**总计约 7.5 周**（相比原方案节省 40%+，主要节省来自 AnythingLLM/LobeChat 复用）

---

## 8. 环境变量清单 (`.env.example`)

```bash
# ── App ──
APP_ENV=development

# ── 本地路径 ──
DATA_DIR=~/.ASchenmo-Academic
LANCEDB_PATH=~/.ASchenmo-Academic/lancedb
SQLITE_PATH=~/.ASchenmo-Academic/database.sqlite

# ── LLM Providers (通过 LiteLLM 统一代理) ──
LITELLM_PROXY_URL=http://localhost:4000
SILICONFLOW_API_KEY=sk-xxx
DEEPSEEK_API_KEY=xxx
LONGCAT_API_KEY=xxx

# ── MinerU Cloud ──
MINERU_API_URL=https://mineru.net/api
MINERU_API_KEY=xxx

# ── External APIs ──
PUBMED_API_KEY=xxx

# ── Upscayl ──
UPSCAYL_CLI_PATH=/usr/local/bin/upscayl-ncnn

# ── OAuth2 (机构登录，密钥由系统 keyring 存储，不写 .env) ──
CARSI_CLIENT_ID=xxx
CSTCLOUD_CLIENT_ID=xxx
```

---

## Verification Plan

### 自动化测试

- `pnpm test`: Rust 单元测试 + React 组件快照测试
- LanceDB 插入 / 查询基准测试（目标 < 50ms @ 100万向量）

### 手动验证准则

1. **网络隔绝测试**: 断开网络后，历史会话、KB 全文检索、图表预览、图谱浏览全部 100% 可用。
2. **内存压测**: 双会话 + PDF 阅读 + 图谱展示同时运行，总 RSS < 150MB。
3. **机构访问验证**: CARSI Token 成功注入后，Elsevier 付费全文下载成功率 > 95%。
4. **LanceDB 向量精度**: 导入 1000 篇文献后，Top-5 语义召回准确率 > 85%（人工标注评估）。
