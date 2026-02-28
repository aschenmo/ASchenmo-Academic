# ASchenmo Academic — 模块化开发任务清单 (2026)

> 按照 Phase 顺序逐模块推进，每个子任务完成后打勾。开发建议：`pnpm tauri dev` 启动热更新环境，浏览器调 UI，桌面窗口调 IPC。

---

## Phase 1: 基础设施 (预计 1 周)

### 1.1 项目脚手架初始化

- [ ] 初始化 Tauri v2 + React 18 + Vite + TypeScript 项目
- [ ] 配置 pnpm workspace (`pnpm-workspace.yaml`)
- [ ] 配置 TailwindCSS 3 + shadcn/ui 组件库
- [ ] 引入 LobeChat 桌面模板为前端 UI 基础框架
- [ ] 配置 ESLint + Prettier + TypeScript strict 模式

### 1.2 AnythingLLM 集成包装

- [ ] 将 AnythingLLM 桌面版以 git submodule 形式引入
- [ ] 配置 Tauri sidecar 管理 AnythingLLM 本地进程
- [ ] 封装 AnythingLLM SDK 到 `src/services/anythingllm.ts`

### 1.3 LanceDB 本地向量引擎

- [ ] 在 `Cargo.toml` 引入 `lancedb` crate
- [ ] 编写 `src-tauri/src/core/lancedb.rs` 初始化逻辑
- [ ] 在 `backend-python/` 配置 Python `lancedb` 绑定
- [ ] 验证：插入 100 条向量，Top-5 语义查询 < 50ms

### 1.4 本地 SQLite 持久化

- [ ] 创建 `~/.ASchenmo-Academic/database.sqlite` 自动初始化逻辑
- [ ] 编写所有数据表 Migration SQL（chat、kb、sciplot、orchestrator）
- [ ] 引入 `sqlx` crate，配置 Rust 连接池
- [ ] 编写 `src-tauri/src/core/db.rs` 公共 CRUD 工具

### 1.5 前端 IPC Client

- [ ] 编写 `src/services/tauri-client.ts`（`ipcInvoke` + `ipcStream`）
- [ ] 定义 `src/types/base.ts`（`BaseResponse<T>`, `PaginatedResponse<T>`）
- [ ] 配置 `src/stores/useAppStore.ts`（主题、侧栏、全局通知）

### 1.6 机构认证 (tauri-plugin-oauth2)

- [ ] 引入 `tauri-plugin-oauth2` 插件
- [ ] 实现 `commands/auth.rs`：OIDC 回调接收 + Token 落盘
- [ ] 实现 Token 注入中间件（代理 Elsevier/Wiley 请求时自动附加）
- [ ] 编写 `src/stores/useAppStore.ts` AuthSession 状态管理
- [ ] 前端：`AuthModal.tsx` 机构登录弹窗界面
- [ ] 测试：CARSI 登录全流程，Token 持久化验证

---

## Phase 2: ChatAgent + KnowledgeBase

### 2.1 ChatAgent 后端 (Rust)

- [ ] 编写 `commands/chat.rs`：会话 CRUD IPC 命令
- [ ] 实现流式消息推送：`AppHandle.emit("chat_stream_{id}", chunk)`
- [ ] 集成 RAG 流程：LanceDB 向量查询 → 上下文注入 → Python 侧车转发
- [ ] 实现 MinerU 文档上传调度（上传 → 轮询 → ZIP 下载 → 落盘）

### 2.2 ChatAgent Python 侧车

- [ ] 配置 `backend-python/litellm_proxy.py`（LiteLLM 统一代理入口）
- [ ] 实现流式回包逻辑（LLM stream → Rust stdout channel）
- [ ] PubMed 深度思考模式：LangGraph ReAct Agent + PubMed Fetch Tool

### 2.3 ChatAgent 前端

- [ ] 复用 LobeChat `ChatList` + `MessageInput` 组件
- [ ] 实现流式消息渲染（`ipcStream` 事件 → 拼装 Markdown）
- [ ] `CitationCard.tsx`：RAG 引用来源浮层卡片
- [ ] `DocumentUploadZone.tsx`：拖拽上传 + 解析进度展示
- [ ] `useChatStore.ts`：会话列表、消息列表、模型选择状态

### 2.4 KnowledgeBase 后端 (Rust)

- [ ] 编写 `commands/kb.rs`：文档导入、列表、删除 IPC
- [ ] 文档切割算法（按段落/句子，overlap 20%）
- [ ] 调用 Python Embedding → 写入 LanceDB
- [ ] LanceDB Hybrid Search（向量 + BM25 混合）

### 2.5 KnowledgeBase 前端

- [ ] `DocumentLibrary.tsx`：文档列表、状态徽章、删除确认
- [ ] `PdfDualReader.tsx`：react-pdf 双栏原文 + 批注面板
- [ ] `SemanticSearch.tsx`：搜索框 + 结果高亮展示
- [ ] `kb_annotation_add` IPC 调用 + 批注颜色选择器
- [ ] `useKBStore.ts`：文档列表、搜索结果状态

---

## Phase 3: SciPlotAgent + UpscaylService 

### 3.1 SciPlotAgent Python 侧车

- [ ] 配置 LangChain Code Interpreter Tool 沙箱环境
- [ ] 实现 NL → Plotly 代码生成 LangGraph 节点
- [ ] 集成 SymPy 代数验证节点
- [ ] 本地 Kaleido 渲染引擎配置 (SVG/PNG 输出)
- [ ] 内置配色方案库（中国传统色、Rmetbrewer）

### 3.2 SciPlotAgent Rust IPC

- [ ] 编写 `commands/sciplot.rs`：生成、预览、导出、色板获取
- [ ] 导出文件写入 `~/.ASchenmo-Academic/charts/`

### 3.3 SciPlotAgent 前端

- [ ] `PlotBuilder.tsx`：图表类型选择 + 参数配置（React Hook Form）
- [ ] `PlotPreview.tsx`：ECharts 或 React-Plotly 实时渲染组件
- [ ] `PaletteSelector.tsx`：色板预览 + 选择
- [ ] `ExportControls.tsx`：格式、DPI、是否超分选项
- [ ] `DataUploadPanel.tsx`：CSV/Excel 解析 + 表格预览
- [ ] Monaco Editor 高级 JSON 配置入口
- [ ] `useSciPlotStore.ts`：图表配置、预览状态

### 3.4 UpscaylService

- [ ] 编写 `commands/upscayl.rs`：`std::process::Command` 调起 ncnn CLI
- [ ] 进度事件推送：`emit("upscayl_progress", { percent })`
- [ ] `SuperResPanel.tsx`：`react-compare-image` 滑块对比

---

## Phase 4: BioDiagramAgent + KnowledgeGraph 

## 4.1 BioDiagramAgent

- [ ] 将 draw.io 桌面版嵌入 Tauri WebView（drawio-desktop）
- [ ] 建立 Bioicons 本地 SQLite 索引（2800+ 图标，含类别/标签）
- [ ] Python: LLM 图元推荐系统（描述 → Bioicons ID 匹配）
- [ ] `IpcBridge.ts`：`postMessage` 注入自定义图元到 Draw.io
- [ ] SVG 导出 + 本地存储逻辑

### 4.2 KnowledgeGraph 后端

- [ ] Python: GraphRAG 实体-关系三元组提取 LangGraph 节点
- [ ] Rust: LanceDB + SQLite JSON 字段存储图结构
- [ ] 编写 `commands/kg.rs`：论文导入、图谱查询 IPC

### 4.3 KnowledgeGraph 前端

- [ ] `GraphViz.tsx`：ECharts 力导向图（节点拖拽、边权重粗细）
- [ ] `EntityPanel.tsx`：节点详情侧边栏（论文摘要、作者信息）
- [ ] `PaperImporter.tsx`：批量 DOI / PubMed ID 输入框
- [ ] `useKGStore.ts`：图谱数据、筛选条件状态

---

## Phase 5: ReviewAssistant + AcademicOrchestrator 

### 5.1 ReviewAssistant

- [ ] Python: PRISMA 指南向量化入 LanceDB
- [ ] Python: LangGraph 综述生成流程（引言→方法→结果→讨论）
- [ ] 编写 `commands/review.rs`：项目管理、章节生成流式 IPC
- [ ] `ReviewBoard.tsx`：综述类型选择 + 进度看板
- [ ] `PrismaChart.tsx`：PRISMA 筛选漏斗流程图
- [ ] `RichEditor.tsx`：Tiptap 富文本 + AI 写作辅助嵌入
- [ ] `useReviewStore.ts`：项目状态、清单进度

### 5.2 AcademicOrchestrator

- [ ] Python: LangGraph 多 Agent 并发任务图骨架
- [ ] 实现各模块 Node 注册机制（M2~M8 全部可作为 Node）
- [ ] 编写 `commands/orchestrator.rs`：任务提交、状态追踪 IPC
- [ ] 进度推送：`emit("orchestrator_progress_{id}", step_status)`
- [ ] `OrchestratorDashboard.tsx`：任务流程树（步骤节点实时点亮）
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

- [ ] 错误边界组件 `ErrorBoundary.tsx`（IPC 错误友好提示）
- [ ] 全局通知系统（Toast/Snackbar，基于 shadcn `toast`）
- [ ] 深色/浅色主题切换（TailwindCSS dark mode + `useAppStore`）
- [ ] 侧边导航栏（9 大模块快速切换，对应 LobeChat Sidebar）
- [ ] 设置页面（模型选择、API Key 管理、存储路径配置）
