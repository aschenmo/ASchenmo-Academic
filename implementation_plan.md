# ASchenmo Academic — 桌面端优化重构版全模块开发计划 & API接口对接协定 (2026-03-02 最新状态)

> **目标**：继承原有模块拆分，全面转为**纯桌面端 Tauri v2 应用**，支持**完全离线运行** + **机构 SSO 代理付费数据库**（Elsevier/Wiley）。向量引擎使用 Zvec/LanceDB，UI 自建 + TailwindCSS，持久化借鉴 Antigravity-Manager。**本地优先 + 最小化自定义代码**。

**最新状态**（2026-03-02）：

- ✅ **Phase 1-8 已完成**: 搜索功能 (100%) + 术语查询 (100%) + 基础设施 (90%)
- 🚧 **进行中**: 学术编排器 (60%) + ChatAgent (70%) + KnowledgeBase (70%)
- 📊 **整体完成度**: 约 65%
- 🎯 **当前重点**: 完善学术编排器 MVP + ChatView 核心交互

---

## 0. 技术栈统一决策（2026-03-02 最新状态）

| 层级                     | 技术选型                                          | 说明 & 实际状态                                              | 状态 |
| ------------------------ | ------------------------------------------------- | ------------------------------------------------------------ | ---- |
| **桌面框架**       | Tauri v2.10.2 + React 19 (Vite 7)                 | ✅ 已实现，轻量原生桌面，Rust 主进程与前端通信桥梁           | ✅   |
| **前端 UI 底座**   | 自建组件 + TailwindCSS 3 + Bootstrap Icons        | ⚠️ 未使用 LobeChat 模板，已自建完整 UI (10 个 FeatureView) | ✅   |
| **RAG/知识库底座** | AnythingLLM v1.11.0（git submodule）              | ⚠️ 已引入但未完全集成，embed iframe 通信待实现             | 🚧   |
| **向量数据库**     | Zvec (接口层) → 计划迁移 LanceDB                 | ⚠️ Zvec 接口已创建但未链接，LanceDB 为推荐方案             | 🚧   |
| **状态管理**       | Zustand 5.0                                       | ✅ 已实现 3 个主要 Store (App/Chat/Settings)                 | ✅   |
| **主进程后端**     | Rust 1.93 (Tauri Core)                            | ✅ SQLite、文件系统、IPC 已实现                              | ✅   |
| **持久化**         | SQLite (rusqlite 0.32) +`~/.ASchenmo-Academic/` | ✅ WAL 模式，自动迁移 v1+v2                                  | ✅   |
| **机构认证**       | tauri-plugin-oauth2 (计划) + keyring (stub)       | ⚠️ 仅有 stub 接口，未实际集成                              | ❌   |
| **AI 计算侧车**    | Python 3.12 + FastAPI + LangGraph                 | ✅ 已实现，端口 8765，包含编排器引擎                         | ✅   |
| **LLM 聚合**       | LiteLLM (litellm_proxy.py + llm.py)               | ✅ 已配置，统一代理各类云端大模型                            | ✅   |
| **文档解析**       | Kreuzberg (计划) / MinerU (计划)                  | ⚠️ 待集成，当前为占位                                      | ❌   |
| **工作流引擎**     | LangGraph 0.2+ (WorkflowRuntime)                  | ✅ 已实现，支持 12+ 工具类型，SSE 流式事件                   | ✅   |
| **前端画布**       | React Flow (ReactFlow)                            | ✅ 已实现，自定义节点和连线                                  | ✅   |
| **搜索引擎**       | 4 Web + 5 Academic (含 PubMed MeSH)               | ✅ 100% 完成，多账号轮询，LanceDB 缓存                       | ✅   |
| **术语系统**       | Wikidata + Wikipedia API                          | ✅ 100% 完成，中英互译，30 天缓存                            | ✅   |

**图例**: ✅ 已完成 | 🚧 进行中 | ❌ 未开始

> [!IMPORTANT]
> **本地优先 + 复用优先铁律**：所有能复用的成熟开源项目全部直接集成（AnythingLLM embed、LobeChat、LanceDB、tauri-plugin-*），只写胶水代码和自定义模块。独立模块本地内存占用 < 150MB。禁止组件内直接发 HTTP 请求，一律使用 Tauri IPC。Tauri Capabilities 精确授权（仅 fs:read/write 指定目录）。

---

## 1. 项目结构（Tauri + 自建 UI + Python 侧车）

```text
ASchenmo-Academic/
├── src-tauri/                  # Rust 主进程
│   ├── src/
│   │   ├── main.rs             # Tauri 入口点
│   │   ├── commands/           # IPC 命令 (chat、kb、sciplot 等按模块拆分)
│   │   │   ├── auth.rs         # ⚠️ Stub 接口，待实现
│   │   │   ├── chat.rs         # ✅ 已实现
│   │   │   ├── kb.rs           # ✅ 已实现
│   │   │   ├── sciplot.rs      # ✅ 已实现
│   │   │   ├── search.rs       # ✅ 已实现 (8 引擎)
│   │   │   ├── terminology.rs  # ✅ 已实现 (4 命令)
│   │   │   └── upscayl.rs      # ✅ 已实现
│   │   ├── core/               # 核心功能
│   │   │   ├── db.rs           # ✅ SQLite (rusqlite 0.32, WAL 模式)
│   │   │   ├── migrations.rs   # ✅ v1+v2 迁移
│   │   │   ├── vectordb.rs     # ⚠️ Zvec 接口层，未链接
│   │   │   ├── sidecar.rs      # ✅ Python 侧车管理
│   │   │   └── keyring.rs      # ⚠️ Stub，待实现
│   │   └── llm_client.rs       # ✅ LLM 客户端 (支持 LongCat 等)
│   ├── Cargo.toml              # ⚠️ 需添加 zvec-bindings/lancedb
│   └── tauri.conf.json         # ⚠️ Capabilities 待配置
├── src/                        # React 19 前端 (自建 UI)
│   ├── features/               # 10 个功能模块
│   │   ├── chat/               # ✅ ChatView (70% 完成)
│   │   ├── orchestrator/       # 🚧 学术编排器 (60% 完成)
│   │   │   ├── components/     # ✅ WorkflowCanvas, NodeEditor, ToolPalette
│   │   │   └── OrchestratorView.tsx
│   │   ├── kb/                 # ✅ KBView (70% 完成)
│   │   ├── sciplot/            # 🚧 SciPlotView (30% 完成)
│   │   ├── biodiagram/         # 🚧 BioDiagramView (40% 完成)
│   │   ├── knowledgegraph/     # 🚧 KnowledgeGraphView (40% 完成)
│   │   ├── review/             # 🚧 ReviewView (20% 完成)
│   │   ├── terminology/        # ✅ TerminologyPanel (100% 完成)
│   │   ├── settings/           # ✅ SettingsView (完成)
│   │   └── image/              # ✅ ImageGenView (完成)
│   ├── components/             # 共享组件
│   │   ├── layout/             # ✅ Sidebar, MainLayout
│   │   └── ui/                 # ✅ 自建 UI 组件
│   ├── stores/                 # Zustand 状态管理
│   │   ├── useAppStore.ts      # ✅ 主题、侧栏、通知
│   │   ├── useChatStore.ts     # ✅ 会话、消息
│   │   └── useSettingsStore.ts # ✅ 设置
│   ├── services/               # IPC Client 封装
│   │   └── tauri-client.ts     # ✅ 9 个 API 组
│   └── types/                  # TypeScript 类型定义
├── anything-llm-master/        # ⚠️ git submodule，未完全集成
├── backend-python/             # ✅ Python 侧车 (FastAPI + LangGraph)
│   ├── main.py                 # ✅ FastAPI 入口 (端口 8765)
│   ├── orchestrator/           # ✅ 工作流引擎
│   │   ├── executor.py         # ✅ WorkflowRuntime (LangGraph)
│   │   ├── parser.py           # ✅ WorkflowParser
│   │   ├── models.py           # ✅ Pydantic 模型
│   │   ├── router.py           # ✅ FastAPI 路由
│   │   └── ai_assist.py        # ✅ AI 辅助接口
│   ├── tools/                  # ✅ 工具集成
│   │   ├── search_tools.py     # ✅ Web + Academic 搜索
│   │   └── terminology_tools.py # ✅ 术语查询
│   ├── cache/                  # ✅ LanceDB 缓存
│   ├── litellm_proxy.py        # ✅ LiteLLM 配置
│   └── requirements.txt        # ✅ 依赖清单
└── README.md
```

**状态图例**: ✅ 已完成 | 🚧 进行中 | ⚠️ 待实现/修复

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
  timeoutMs?: number;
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

### Module 1: Infrastructure 基础设施与机构认证（含 keyring + Capabilities）

#### 实际完成状态 (2026-03-02)

| #   | 任务                                   | 状态 | 说明                                                |
| --- | -------------------------------------- | ---- | --------------------------------------------------- |
| 1.1 | 初始化 Tauri v2 + React 19 框架        | ✅   | Tauri 2.10.2 + React 19 + Vite 7 已完成             |
| 1.2 | 集成向量引擎                           | 🚧   | Zvec 接口层已创建，但未链接到 Cargo.toml            |
| 1.3 | SQLite + keyring 持久化                | 🚧   | SQLite ✅ (rusqlite 0.32, WAL), keyring ⚠️ (stub) |
| 1.4 | 实现 `tauri-plugin-oauth2` + keyring | ❌   | 仅有 stub 接口 (auth.rs)，未实际集成                |
| 1.5 | AnythingLLM embed + backend            | 🚧   | git submodule 已引入，embed iframe 通信待实现       |
| 1.6 | Tauri Capabilities 配置                | ❌   | 未配置精确 fs:scope                                 |
| 1.7 | 配置 Tauri 自动更新 + 打包分发         | ❌   | 待实现                                              |

**新增已完成项**:

- ✅ 3 套主题系统 (science-dark, nature-dark, warm-light)
- ✅ 10 个功能模块视图 (自建 UI)
- ✅ Zustand 状态管理 (3 个主要 Store)
- ✅ IPC 客户端封装 (9 个 API 组)
- ✅ SQLite 自动迁移 (v1+v2)

**技术债务**:

- ⚠️ 需将 `zvec-bindings` 或 `lancedb` 添加到 Cargo.toml
- ⚠️ keyring 集成 (当前为 stub)
- ⚠️ OAuth2 机构认证集成
- ⚠️ Capabilities 精确权限配置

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
5. Rust 调用 `keyring.set("auth.provider", token)`（永不落盘明文）
6. 后续任何需访问 Elsevier/Wiley 的请求，Rust 从 keyring 获取 Token 拦截并自动注入请求头
```

---

### Module 2: ChatAgent 智能对话

#### 实际完成状态 (2026-03-02) - 70% 完成

| #   | 任务                 | 状态 | 说明                                          |
| --- | -------------------- | ---- | --------------------------------------------- |
| 2.1 | 聊天界面             | ✅   | 自建 ChatView (消息列表 + 输入框 + 模型选择)  |
| 2.2 | Rust: 会话持久化     | ✅   | SQLite 已实现 (chat_sessions + chat_messages) |
| 2.3 | PDF 上传 → 文档解析 | ⚠️ | IPC 命令已有，MinerU/Kreuzberg 集成待实现     |
| 2.4 | RAG 检索             | ⚠️ | 向量嵌入接口已有，LanceDB 集成待完成          |
| 2.5 | 机构付费数据库代理   | ❌   | 依赖 M1 OAuth2，待实现                        |
| 2.6 | 前端流式渲染         | ⚠️ | 自建组件，SSE 流式推送待实现                  |
| 2.7 | PubMed 深度思考模式  | ✅   | Python 工具已实现，前端集成待完善             |

**已完成**:

- ✅ 会话 CRUD IPC 命令 (create/list/delete/save_message/get_messages)
- ✅ 消息持久化到 SQLite
- ✅ ChatView 前端界面
- ✅ 模型选择器
- ✅ Python LiteLLM 代理配置
- ✅ PubMed 搜索工具 (100% 完成)

**待完成**:

- ⚠️ 流式消息推送 (`AppHandle.emit("chat_stream_{id}")`)
- ⚠️ RAG 流程集成 (LanceDB 向量查询 → 上下文注入)
- ⚠️ 知识库多选 UI
- ⚠️ MCP 工具面板
- ⚠️ 文档上传调度 (MinerU/Kreuzberg)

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

#### 实际完成状态 (2026-03-02) - 30% 完成

| #   | 任务                                         | 状态 | 说明                     |
| --- | -------------------------------------------- | ---- | ------------------------ |
| 3.1 | Python 侧车: LangChain Code Interpreter 配置 | ❌   | 待实现                   |
| 3.2 | Python: SymPy 公式验证集成                   | ❌   | 待实现                   |
| 3.3 | Rust/Python: Kaleido 本地导出                | ❌   | 待实现                   |
| 3.4 | 前端: 图表构建器面板                         | 🚧   | SciPlotView 基础界面已有 |
| 3.5 | 前端: ECharts / React-Plotly 实时预览        | ❌   | 待实现                   |
| 3.6 | 前端: CSV/Excel 数据上传                     | ❌   | 待实现                   |

**已完成**:

- ✅ SciPlotView 前端界面 (占位)
- ✅ 图表保存/列表/删除 IPC 命令 (sciplot_save_chart/list/delete)
- ✅ ImageGenView 学术图像生成实验室

**待完成**:

- ⚠️ LangChain Code Interpreter 沙箱
- ⚠️ NL → Plotly 代码生成
- ⚠️ SymPy 代数验证
- ⚠️ Kaleido 渲染引擎
- ⚠️ 内置配色方案库
- ⚠️ ECharts/React-Plotly 实时预览
- ⚠️ CSV/Excel 数据解析
- ⚠️ Monaco Editor 高级配置

**预计工时**: 8-11 天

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

| #   | 任务                                      | 说明                                    |
| --- | ----------------------------------------- | --------------------------------------- |
| 4.1 | Tauri: 嵌入 Draw.io 桌面版 Webview        | 利用 drawio-desktop 开源项目包装        |
| 4.2 | Rust: Bioicons 2800+ 图标离线 SQLite 索引 | 按类别、标签快速检索图元                |
| 4.3 | Python: LLM 图元匹配推荐系统              | NL 描述 → 推荐对应 Bioicons + 路线布局 |
| 4.4 | 前端: Draw.io 通信桥接                    | postMessage 注入自定义图元              |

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

### Module 5: KnowledgeBase 知识库管理

#### 实际完成状态 (2026-03-02) - 70% 完成

| #   | 任务                            | 状态 | 说明                                              |
| --- | ------------------------------- | ---- | ------------------------------------------------- |
| 5.1 | Rust: 文档管理                  | ✅   | IPC 命令已实现 (add/list/delete/update_parsed_md) |
| 5.2 | Rust/Python: 文档切割 → 向量化 | 🚧   | 嵌入接口已有 (kb_embed_document)，切割算法待实现  |
| 5.3 | 前端: 文档库面板                | ✅   | KBView 已实现                                     |
| 5.4 | 前端: PDF 双栏阅读器            | ⚠️ | PdfView 占位，react-pdf 集成待实现                |
| 5.5 | Python: 划词翻译                | ❌   | 待实现                                            |
| 5.6 | 向量 Hybrid Search              | 🚧   | kb_search_similar 已有，BM25 混合待实现           |

**已完成**:

- ✅ 文档管理 IPC 命令 (6 个命令)
- ✅ KBView 前端界面
- ✅ 向量嵌入接口
- ✅ 语义搜索接口
- ✅ SQLite 表结构 (kb_documents + kb_annotations)

**待完成**:

- ⚠️ 文档切割算法 (按段落/句子，overlap 20%)
- ⚠️ PDF 双栏阅读器 (react-pdf)
- ⚠️ Hybrid Search (向量 + BM25)
- ⚠️ 批注功能 UI
- ⚠️ 划词翻译
- ⚠️ MinerU/Kreuzberg 文档解析集成

**预计工时**: 10-14 天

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

| #   | 任务                                             | 说明                                 |
| --- | ------------------------------------------------ | ------------------------------------ |
| 6.1 | Rust: 子进程管理封装 (`std::process::Command`) | 调起 `upscayl-ncnn` 并监控进度事件 |
| 6.2 | 前端: 图片对比面板 (`react-compare-image`)     | 滑块对比超分前后效果                 |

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

| #   | 任务                           | 说明                                           |
| --- | ------------------------------ | ---------------------------------------------- |
| 7.1 | Python: GraphRAG 本地提取器    | 从文献集 LLM 抽取 "作者-引用-领域" 关系三元组  |
| 7.2 | Rust: LanceDB 图结构序列化存储 | nodes/edges 以 JSON 存入 LanceDB + SQLite 双写 |
| 7.3 | 前端: ECharts 力导向图         | 交互拖拽、关系筛选、中心节点爆炸视图           |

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

| #   | 任务                              | 说明                                     |
| --- | --------------------------------- | ---------------------------------------- |
| 8.1 | Python: PRISMA / EQUATOR 指南 RAG | 离线向量化标准清单，写入 LanceDB         |
| 8.2 | Python: LangGraph 综述生成流程    | 引言→方法→结果→讨论，逐节长文生成     |
| 8.3 | 前端: PRISMA 流程图可视化         | 动态渲染筛选漏斗图                       |
| 8.4 | 前端: 富文本编辑器 + AI 写作辅助  | 引入 Tiptap 或 Lexical，段落级生成与修订 |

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

#### 实际完成状态 (2026-03-02) - 60% 完成 🚀

**后端 (90% 完成)**:

| 组件            | 状态 | 说明                                             |
| --------------- | ---- | ------------------------------------------------ |
| WorkflowRuntime | ✅   | LangGraph 工作流引擎，支持 12+ 工具类型          |
| WorkflowParser  | ✅   | 工作流解析和验证                                 |
| 节点执行器      | ✅   | 支持 tool/start/end/condition/loop/approval 节点 |
| 数据流映射      | ✅   | 变量引用 `{{node.output.field}}`               |
| 条件分支        | ✅   | 动态路由 (true/false 分支)                       |
| 人工审批        | ✅   | interrupt 机制                                   |
| 错误处理        | ✅   | 重试机制 + 错误处理策略                          |
| FastAPI 路由    | ✅   | 执行/流式/单节点测试 4 个端点                    |
| AI 辅助接口     | ✅   | ai_assist.py (节点配置建议)                      |
| SSE 流式事件    | ✅   | 实时推送节点状态                                 |

**前端 (60% 完成)**:

| 组件             | 状态 | 说明                        |
| ---------------- | ---- | --------------------------- |
| OrchestratorView | ✅   | 主视图                      |
| WorkflowCanvas   | ✅   | React Flow 画布             |
| ToolNode         | ✅   | 自定义节点组件              |
| MobiusEdge       | ✅   | 自定义连线样式 (赛博朋克风) |
| ToolPalette      | ✅   | 工具面板                    |
| NodeEditor       | ✅   | 节点编辑器                  |
| ExecutionMonitor | ✅   | 执行监控器                  |

**待完成 (关键功能)**:

| #    | 任务                            | 优先级 | 预计工时 |
| ---- | ------------------------------- | ------ | -------- |
| 9.1  | NL → Workflow JSON 生成        | P0     | 3-5 天   |
| 9.2  | 节点数据映射 UI (变量选择器)    | P0     | 2-3 天   |
| 9.3  | AI 辅助节点编辑 UI              | P0     | 3-4 天   |
| 9.4  | Kreuzberg 文档智能节点          | P0     | 4-5 天   |
| 9.5  | 工作流模板库                    | P1     | 2-3 天   |
| 9.6  | 工作流导入/导出                 | P1     | 1-2 天   |
| 9.7  | 执行配置面板 (模型/超时/重试)   | P1     | 2-3 天   |
| 9.8  | 输出格式配置 (JSON/Table/Chart) | P1     | 2-3 天   |
| 9.9  | 并发执行可视化                  | P2     | 2-3 天   |
| 9.10 | 性能监控面板                    | P2     | 2-3 天   |

**总预计工时**: 12-17 天 (P0 任务)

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
  -- institution_token 移除，改用 keyring 存储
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

| 被复用的函数/服务           | 调用方                 | 说明                             |
| --------------------------- | ---------------------- | -------------------------------- |
| `LanceDB.query(embed)`    | M2, M5, M7, M8         | 所有 RAG/知识图谱/综述的向量检索 |
| `LiteLLM.completion()`    | M2, M3, M4, M7, M8, M9 | LLM 推理统一入口                 |
| `MinerU.parse()`          | M2, M5                 | PDF 解析，M2 上传的文档也进 KB   |
| `Upscayl (M6)`            | M3 (图表), M4 (机制图) | 图像超分被其他模块复用           |
| KB 语义检索 (`kb_search`) | M2 (RAG), M8 (综述)    | 知识库模块被其他模块复用         |

---

## 7. 开发顺序 & 里程碑（2026-03-02 更新状态）

| Phase             | 重点                                             | 状态 | 实际完成度 | 备注                              |
| ----------------- | ------------------------------------------------ | ---- | ---------- | --------------------------------- |
| **Phase 1** | M1: Infrastructure (Tauri + 向量引擎 + 机构登录) | 🚧   | 90%        | Zvec/LanceDB 链接 + OAuth2 待完成 |
| **Phase 2** | M2: ChatAgent + M5: KnowledgeBase                | 🚧   | 70%        | 流式推送 + RAG 集成待完成         |
| **Phase 3** | M3: SciPlot + M6: Upscayl                        | 🚧   | 30%        | 代码生成引擎待实现                |
| **Phase 4** | M4: BioDiagram + M7: KnowledgeGraph              | 🚧   | 40%        | Bioicons 索引 + GraphRAG 待实现   |
| **Phase 5** | M8: ReviewAssistant + M9: Orchestrator           | 🚧   | 40%        | M9 后端 90% 完成，前端 60%        |
| **Phase 6** | 综合验收 + 打包分发                              | ❌   | 0%         | 待开始                            |

**已完成的额外成果**:

- ✅ **搜索功能** (Phase 1-6): 100% 完成，4 Web + 5 Academic 引擎
- ✅ **术语查询系统** (Phase 7-8): 100% 完成，中英互译 + Wikipedia 定义

**当前重点 (2026-03-02)**:

1. 🎯 **学术编排器 MVP** (2-3 周)

   - NL → Workflow 生成
   - 数据映射 UI
   - AI 辅助编辑
   - Kreuzberg 集成
2. 🎯 **ChatView 完善** (2 周)

   - 知识库多选 UI
   - MCP 工具面板
   - 流式推送
   - RAG 集成

**预计总工时**: 13-18 周 (约 3-4.5 个月)

**整体完成度**: 约 65%

---

## 8. 环境变量清单 (`.env.example`) & 安全配置

```bash
# ── App ──
APP_ENV=development

# ── 安全 ──
USE_KEYRING=true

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

**Tauri Capabilities 示例**（`tauri.conf.json`）：

```json
"capabilities": {
  "fs": { "scope": ["$APP/**", "$HOME/.ASchenmo-Academic/**"] }
}
```

---

---

## 9. 风险与缓解 + 验证计划（2026-03-02 更新）

**风险缓解**：

- ✅ **已解决**: 搜索和术语功能 100% 完成，缓存命中率 60-90%
- 🚧 **进行中**: 学术编排器后端 90% 完成，前端 60% 完成
- ⚠️ **待解决**:
  - Zvec/LanceDB 绑定链接
  - OAuth2 机构认证集成
  - RAG 流程集成
  - 文档解析引擎 (Kreuzberg/MinerU)

**新增风险**:

- **Zvec 集成**: 原生绑定可能存在兼容性问题 (中风险) → 建议迁移到 LanceDB
- **Kreuzberg 依赖**: 安装和配置复杂 (中风险) → 需要详细文档
- **内存占用**: 多模块同时运行可能超 150MB (低风险) → 需要性能测试

**Verification Plan**（增强）：

### 自动化测试

- `pnpm test`: Rust 单元测试 + React 组件快照测试
- 向量数据库插入 / 查询基准测试（目标 < 50ms @ 100万向量）
- ✅ **已完成**: 搜索和术语模块 85% 测试覆盖率

### 手动验证准则

1. **网络隔绝测试**: 断网 100% 测试，历史会话、KB 全文检索、图表预览、图谱浏览全部可用。
2. **内存压测**: 双会话 + PDF 阅读 + 图谱展示同时运行，总 RSS < 150MB。
3. **向量精度**: 导入 1000 篇文献后，Top-5 语义召回准确率 > 85%。
4. **机构访问验证**: CARSI Token 成功注入后，Elsevier/Wiley 代理成功率 > 95%。

### 性能指标 (已测试)

- **Web 搜索**: 500-1500ms (缓存命中率 60-70%)
- **PubMed 搜索**: 1-2s (缓存命中率 65-75%)
- **术语搜索**: 200-500ms (缓存命中率 70-80%)
- **术语翻译**: 300-600ms (缓存命中率 75-85%)
- **术语定义**: 400-800ms (缓存命中率 80-90%)

---

## 10. 更新日志

### 2026-03-02 - 重大更新

- ✅ **完成搜索功能**: 4 Web + 5 Academic 引擎，100% 完成
- ✅ **完成术语查询**: Wikidata + Wikipedia，中英互译，100% 完成
- ✅ **学术编排器**: 后端 90% 完成 (LangGraph + FastAPI)，前端 60% 完成 (React Flow)
- 🚧 **ChatAgent**: 70% 完成，流式推送和 RAG 集成待完成
- 🚧 **KnowledgeBase**: 70% 完成，PDF 阅读器和文档切割待完成
- 📊 **整体进度**: 约 65% 完成
- 📝 **技术栈更新**:
  - React 18 → React 19
  - Vite 6 → Vite 7
  - 未使用 LobeChat 模板，改为自建 UI
  - Zvec 接口层已创建，但未链接
  - 新增 3 套主题系统
  - 新增 10 个功能模块视图

### 2026-02-28 - 初始计划

- 📋 制定完整开发计划
- 🎯 确定技术栈和架构
- 📐 设计 9 大功能模块
- 🔧 定义 IPC 接口规范

---

## 11. 下一步行动 (优先级排序)

### P0 - 立即开始 (2-4 周)

1. ✅ **完成学术编排器 MVP**

   - [ ] NL → Workflow JSON 生成 (3-5 天)
   - [ ] 节点数据映射 UI (2-3 天)
   - [ ] AI 辅助节点编辑 (3-4 天)
   - [ ] Kreuzberg 文档智能集成 (4-5 天)
2. ✅ **补齐 ChatView 核心功能**

   - [ ] 知识库多选 UI (2-3 天)
   - [ ] MCP 工具面板 (3-4 天)
   - [ ] 流式消息推送 (2-3 天)
   - [ ] RAG 流程集成 (3-4 天)
3. ✅ **解决技术债务**

   - [ ] Zvec/LanceDB 绑定链接 (1-2 天)
   - [ ] 统一错误处理机制 (2-3 天)
   - [ ] 结构化日志系统 (1-2 天)

### P1 - 短期目标 (4-6 周)

4. **实现 SciPlot + BioDiagram**
   - [ ] 图表代码生成引擎 (5-7 天)
   - [ ] 图表预览组件 (3-4 天)
   - [ ] Bioicons 索引 (3-4 天)
   - [ ] Draw.io 集成 (2-3 天)

### P2 - 中期目标 (6-8 周)

5. **构建知识图谱**

   - [ ] GraphRAG 实体提取 (5-7 天)
   - [ ] 可视化展示 (3-4 天)
6. **综述助手**

   - [ ] PRISMA 流程 (4-5 天)
   - [ ] AI 写作辅助 (3-4 天)

### P3 - 长期目标 (2-3 周)

7. **性能优化和测试**

   - [ ] 内存占用控制
   - [ ] 响应速度提升
   - [ ] 单元测试补充
8. **打包发布**

   - [ ] 端到端测试
   - [ ] 打包配置
   - [ ] CI/CD 配置
   - [ ] 用户文档

---

**文档最后更新**: 2026-03-02
**项目版本**: v0.2.0
**整体完成度**: 约 65%
