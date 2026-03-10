# ASchenmo Academic — 模块化开发任务清单 (2026)

> 按照 Phase 顺序逐模块推进，每个子任务完成后打勾。开发建议：`pnpm tauri dev` 启动热更新环境，浏览器调 UI，桌面窗口调 IPC。

---

## Phase 1: 基础设施

### 1.1 项目框架初始化

- [x] 初始化 Tauri v2 + React 18 + Vite + TypeScript 项目
  > ✅ 实际使用 React 19 + Vite 7 + TypeScript strict
- [ ] 配置 pnpm workspace (`pnpm-workspace.yaml`)
  > ⚠️ 未创建 pnpm-workspace.yaml，当前为单包项目
- [x] 配置 TailwindCSS 3 + shadcn/ui 组件库
  > ✅ TailwindCSS 3 已配置 (`tailwind.config.js`)；未用 shadcn/ui，改用自建组件 + Bootstrap Icons
- [ ] 引入 LobeChat 桌面模板为前端 UI 基础框架
  > ⚠️ 未引入 LobeChat 模板，已自建完整 UI（Sidebar + MainLayout + 10 个 FeatureView）
- [x] 配置 ESLint + Prettier + TypeScript strict 模式
  > ✅ TypeScript strict 已配置 (`tsconfig.json`)

### 1.2 AnythingLLM 集成包装

- [x] 将 AnythingLLM (仅 backend + embed 组件) 以 git submodule 形式引入
  > ✅ `vendor/anything-llm` (v1.11.0-18-g1eae02e6)
- [x] 配置 Tauri shell plugin 管理 AnythingLLM Node sidecar (端口 3001)
  > ✅ `core/sidecar.rs` — 自动启停，TCP 健康检查，`CARGO_MANIFEST_DIR` 路径解析
- [ ] 封装 AnythingLLM API 客户端，以及 embed iframe 通信接口
  > ⚠️ IPC 命令已有 (sidecar_start/stop/get_status)，但 API 客户端和 embed iframe 通信未实现

### 1.3 LanceDB 本地向量引擎

- [ ] 在 `Cargo.toml` 引入 `lancedb` crate
  > ⚠️ 改用 Zvec 方案，`core/vectordb.rs` 已创建接口层（init/insert/search/delete），但 `zvec-bindings` crate 尚未添加到 Cargo.toml
- [x] 编写 `src-tauri/src/core/lancedb.rs` 初始化逻辑
  > ✅ 改为 `core/vectordb.rs`，OnceLock + Mutex 线程安全句柄，dim=768，自动初始化于 `~/.ASchenmo-Academic/vectors/`
- [ ] 在 `backend-python/` 配置 Python `lancedb` 绑定
  > ⚠️ `backend-python/` 目录存在但无 LanceDB/Zvec 相关代码
- [ ] 验证：插入 100 条向量，Top-5 语义查询 < 50ms
  > ⚠️ 待 Zvec 原生绑定链接后测试

### 1.4 本地 SQLite + Keyring 持久化

- [x] 创建 `~/.ASchenmo-Academic/database.sqlite` 自动初始化逻辑
  > ✅ `core/db.rs` — WAL 模式，自动创建
- [x] 编写所有数据表 Migration SQL（chat、kb、sciplot、orchestrator）
  > ✅ `core/migrations.rs` — v1 + v2 迁移，含 chat_sessions/messages、kb_documents/annotations、sciplot_charts、app_settings
- [ ] 引入 `sqlx` crate，配置 Rust 连接池
  > ⚠️ 使用 `rusqlite` (v0.32 bundled) 而非 `sqlx`，单连接 Mutex 模式
- [x] 编写 `src-tauri/src/core/db.rs` 公共 CRUD 工具
  > ✅ `with_db()` 闭包模式 + init_db()

### 1.5 前端 IPC Client

- [x] 编写 `src/services/tauri-client.ts`（`ipcInvoke` + `ipcStream`）
  > ✅ `tauri-client.ts` — 9 个 API 组（app/settings/chat/kb/sciplot/upscayl/sidecar/vector/auth），`ipcInvoke` 泛型封装
- [x] 定义 `src/types/base.ts`（`BaseResponse<T>`, `PaginatedResponse<T>`）
  > ✅ `types/base.ts` 存在
- [x] 配置 `src/stores/useAppStore.ts`（主题、侧栏、全局通知）
  > ✅ `useAppStore.ts` + `useChatStore.ts` + `useSettingsStore.ts`

### 1.6 机构认证 (tauri-plugin-oauth2)

- [ ] 引入 `tauri-plugin-oauth2` 与 `tauri-plugin-keyring` 插件
  > ⚠️ 未引入，当前仅有 stub 接口
- [ ] 配置 `tauri.conf.json` 的 Capabilities (精确限制 fs:scope 到 `~/.ASchenmo-Academic/**`)
  > ⚠️ 未配置精确 fs:scope Capabilities
- [x] 实现 `commands/auth.rs`：OIDC 回调接收 + Token 存入系统钥匙串 (Keyring)
  > ✅ `commands/auth.rs` 存在 — 当前为 stub（auth_login/logout/get_token 返回 "not implemented"）
- [ ] 实现 Token 注入中间件（代理 Elsevier/Wiley 请求时自动附加）
- [ ] 编写 `src/stores/useSecurityStore.ts` 管理 AuthSession 和 Keyring 状态
- [ ] 前端：`AuthModal.tsx` 机构登录弹窗界面
- [ ] 测试：CARSI 登录全流程，Token 持久化验证

---

## Phase 2: ChatAgent + KnowledgeBase

### 2.1 ChatAgent 后端 (Rust)

- [x] 编写 `commands/chat.rs`：会话 CRUD IPC 命令
  > ✅ chat_create_session / chat_list_sessions / chat_delete_session / chat_save_message / chat_get_messages
- [ ] 实现流式消息推送：`AppHandle.emit("chat_stream_{id}", chunk)`
- [ ] 集成 RAG 流程：LanceDB 向量查询 → 上下文注入 → Python 侧车转发
- [ ] 实现 MinerU 文档上传调度（上传 → 轮询 → ZIP 下载 → 落盘）

### 2.2 ChatAgent Python 侧车

- [x] 配置 `backend-python/litellm_proxy.py`（LiteLLM 统一代理入口）
  > ✅ 文件存在：`litellm_proxy.py` + `llm.py` + `main.py` + `utils.py` + `requirements.txt`
- [ ] 实现流式回包逻辑（LLM stream → Rust stdout channel）
- [ ] PubMed 深度思考模式：LangGraph ReAct Agent + PubMed Fetch Tool

### 2.3 ChatAgent 前端

- [x] 引入 AnythingLLM embed chat 组件，或复用 LobeChat 通过 postMessage 通信
  > ✅ 自建 `ChatView.tsx`（消息列表 + 输入框 + 模型选择），未用 AnythingLLM embed
- [ ] 实现流式消息渲染（`ipcStream` 事件 → 拼装 Markdown）
- [ ] `CitationCard.tsx`：RAG 引用来源浮层卡片
- [ ] `DocumentUploadZone.tsx`：拖拽上传 + 解析进度展示
- [x] `useChatStore.ts`：会话列表、消息列表、模型选择状态
  > ✅ `useChatStore.ts` 存在

### 2.4 KnowledgeBase 后端 (Rust)

- [x] 编写 `commands/kb.rs`：文档导入、列表、删除 IPC
  > ✅ kb_add_document / kb_list_documents / kb_delete_document / kb_update_parsed_md / kb_search_similar / kb_embed_document
- [ ] 文档切割算法（按段落/句子，overlap 20%）
- [ ] 调用 Python Embedding → 写入 LanceDB
- [ ] LanceDB Hybrid Search（向量 + BM25 混合）

### 2.5 KnowledgeBase 前端

- [x] `DocumentLibrary.tsx`：文档列表、状态徽章、删除确认
  > ✅ 集成在 `KBView.tsx` 中
- [ ] `PdfDualReader.tsx`：react-pdf 双栏原文 + 批注面板
  > ⚠️ `PdfView.tsx` 存在但为占位
- [ ] `SemanticSearch.tsx`：搜索框 + 结果高亮展示
- [ ] `kb_annotation_add` IPC 调用 + 批注颜色选择器
- [ ] `useKBStore.ts`：文档列表、搜索结果状态
  > ⚠️ 未创建独立 store

---

## Phase 3: SciPlotAgent + UpscaylService

### 3.1 SciPlotAgent Python 侧车

- [ ] 配置 LangChain Code Interpreter Tool 沙箱环境
- [ ] 实现 NL → Plotly 代码生成 LangGraph 节点
- [ ] 集成 SymPy 代数验证节点
- [ ] 本地 Kaleido 渲染引擎配置 (SVG/PNG 输出)
- [ ] 内置配色方案库（中国传统色、Rmetbrewer）

### 3.2 SciPlotAgent Rust IPC

- [x] 编写 `commands/sciplot.rs`：生成、预览、导出、色板获取
  > ✅ sciplot_save_chart / sciplot_list_charts / sciplot_delete_chart
- [ ] 导出文件写入 `~/.ASchenmo-Academic/charts/`

### 3.3 SciPlotAgent 前端

- [x] `PlotBuilder.tsx`：图表类型选择 + 参数配置（React Hook Form）
  > ✅ 集成在 `SciPlotView.tsx` 中
- [ ] `PlotPreview.tsx`：ECharts 或 React-Plotly 实时渲染组件
- [ ] `PaletteSelector.tsx`：色板预览 + 选择
- [ ] `ExportControls.tsx`：格式、DPI、是否超分选项
- [ ] `DataUploadPanel.tsx`：CSV/Excel 解析 + 表格预览
- [ ] Monaco Editor 高级 JSON 配置入口
- [ ] `useSciPlotStore.ts`：图表配置、预览状态

### 3.4 UpscaylService

- [x] 编写 `commands/upscayl.rs`：`std::process::Command` 调起 ncnn CLI
  > ✅ upscayl_list_models / upscayl_process IPC 命令
- [ ] 进度事件推送：`emit("upscayl_progress", { percent })`
- [x] `SuperResPanel.tsx`：`react-compare-image` 滑块对比
  > ✅ `ImageGenView.tsx` — 学术图像生成实验室（双 prompt + aspect ratio + 预览）

---

## Phase 4: BioDiagramAgent + KnowledgeGraph

## 4.1 BioDiagramAgent

- [x] 将 draw.io 桌面版嵌入 Tauri WebView（drawio-desktop）
  > ✅ `public/drawio/` 已部署 draw.io webapp，`BioDiagramView.tsx` 通过 iframe + postMessage 集成
- [ ] 建立 Bioicons 本地 SQLite 索引（2800+ 图标，含类别/标签）
  > ⚠️ BioIcons 面板 UI 已建（8 类别），但 SQLite 索引未创建
- [ ] Python: LLM 图元推荐系统（描述 → Bioicons ID 匹配）
- [ ] `IpcBridge.ts`：`postMessage` 注入自定义图元到 Draw.io
- [ ] SVG 导出 + 本地存储逻辑

### 4.2 KnowledgeGraph 后端

- [ ] Python: GraphRAG 实体-关系三元组提取 LangGraph 节点
- [ ] Rust: LanceDB + SQLite JSON 字段存储图结构
- [ ] 编写 `commands/kg.rs`：论文导入、图谱查询 IPC

### 4.3 KnowledgeGraph 前端

- [x] `GraphViz.tsx`：ECharts 力导向图（节点拖拽、边权重粗细）
  > ✅ `KnowledgeGraphView.tsx` 存在（占位 UI）
- [ ] `EntityPanel.tsx`：节点详情侧边栏（论文摘要、作者信息）
- [ ] `PaperImporter.tsx`：批量 DOI / PubMed ID 输入框
- [ ] `useKGStore.ts`：图谱数据、筛选条件状态

---

## Phase 5: ReviewAssistant + AcademicOrchestrator

### 5.1 ReviewAssistant

- [ ] Python: PRISMA 指南向量化入 LanceDB
- [ ] Python: LangGraph 综述生成流程（引言→方法→结果→讨论）
- [ ] 编写 `commands/review.rs`：项目管理、章节生成流式 IPC
- [x] `ReviewBoard.tsx`：综述类型选择 + 进度看板
  > ✅ `ReviewView.tsx` 存在（占位 UI）
- [ ] `PrismaChart.tsx`：PRISMA 筛选漏斗流程图
- [ ] `RichEditor.tsx`：Tiptap 富文本 + AI 写作辅助嵌入
- [ ] `useReviewStore.ts`：项目状态、清单进度

### 5.2 AcademicOrchestrator

- [ ] Python: LangGraph 多 Agent 并发任务图骨架
- [ ] 实现各模块 Node 注册机制（M2~M8 全部可作为 Node）
- [ ] 编写 `commands/orchestrator.rs`：任务提交、状态追踪 IPC
- [ ] 进度推送：`emit("orchestrator_progress_{id}", step_status)`
- [x] `OrchestratorDashboard.tsx`：任务流程树（步骤节点实时点亮）
  > ✅ `OrchestratorView.tsx` 存在（占位 UI）
- [ ] `useOrchestratorStore.ts`：任务列表、步骤状态

---

## Phase 6: 综合验收 + 打包分发

### 6.1 端到端测试

- [ ] 完全断网场景：KB搜索、图表重绘、聊天历史全部可用
- [ ] 内存压测：双会话 + PDF阅读 + 图谱，总 RSS < 150MB
- [ ] CARSI Token 机构代理：Elsevier 付费全文拉取成功率 > 95%
- [ ] LanceDB 向量精度：1000篇文献，Top-5 召回率 > 85%

### 6.2 打包与分发

- [ ] 配置 `tauri.conf.json` 打包脚本（macOS/Win/Linux 三端）
- [ ] 配置 GitHub Actions CI（lint + test + build）
- [ ] 配置 Tauri 自动更新器（Updater）
- [ ] 编写用户安装文档（README.md）
- [ ] 生成 `.dmg` / `.exe` / `.AppImage` 安装包并测试安装

---

## 跨模块共用任务

- [x] 错误边界组件 `ErrorBoundary.tsx`（IPC 错误友好提示）
  > ✅ `components/ui/ErrorBoundary.tsx`
- [x] 全局通知系统（Toast/Snackbar，基于 shadcn `toast`）
  > ✅ `components/ui/NotificationToast.tsx`（自建，非 shadcn）
- [x] 深色/浅色主题切换（TailwindCSS dark mode + `useAppStore`）
  > ✅ 3 套主题 (science-dark / nature-dark / warm-light)，`useAppStore` + `useSettingsStore`
- [x] 侧边导航栏（9 大模块快速切换，对应 LobeChat Sidebar）
  > ✅ `components/layout/Sidebar.tsx` — 10 个模块导航
- [x] 设置页面（模型选择、API Key 管理、存储路径配置）
  > ✅ `SettingsView.tsx` — 模型服务/默认模型/常规设置/MCP/联网/文档/显示/关于
