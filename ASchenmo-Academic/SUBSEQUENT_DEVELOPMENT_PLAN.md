# ASchenmo Academic — 后续开发详细落地清单 (Code-Level Development Plan)

**生成日期**: 2026-03-02
**适用对象**: Claude 架构审阅及后续开发执行参考
**项目当前状态**: 基础设施、搜索与术语（1-8）、基础聊天流机制已完成（完成度 ~65%）

本文档将剩余的 35% 开发任务进行了极度颗粒化的拆解，明确了前后端（React/Tauri/Python）的**实现逻辑结构**与**API 接口规范**。

---

## 优先级零 (P0) — 核心可用性闭环

### Module A: 学术编排器完善 (Orchestrator MVP)

**当前进度**: 后端 90% (LangGraph 引擎已就绪)，前端 60% (React Flow 画布完成)
**目标**: 打通“自然语言描述 -> JSON 结构体 -> 节点配置 -> LangGraph 执行”的完整链路。

#### A1. NL → Workflow JSON 生成 (自然语言编排)

* **前端逻辑 (`OrchestratorView.tsx`)**:
  * 在工具箱上方新增 `NLToWorkflowInput` 组件。
  * 收集用户描述，调用 `ipcInvoke('orchestrator_generate_from_nl', { prompt })`。
  * 接收 JSON 响应后，通过 React Flow 的 `setNodes` 和 `setEdges` 将图谱反序列化渲染到画布。
* **Rust IPC (`commands/orchestrator.rs`)**:
  * 接收请求，转发给 Python 侧车 `POST /orchestrator/generate`。
* **Python 逻辑 (`backend-python/orchestrator/router.py` & `ai_assist.py`)**:
  * 使用 LiteLLM 代理调用预置了 `system_prompt` (包含 Schema 定义) 的大模型（如 GPT-4o）。
  * **接口规范**:
    ```python
    @router.post("/orchestrator/generate", response_model=WorkflowGenerationResponse)
    async def generate_workflow(request: PromptRequest):
        # 将 request.prompt 喂给 LLM，要求严格输出符合 models.py 中 WorkflowDefinition 的 JSON
        pass
    ```

#### A2. 节点数据映射 UI (Data Mapping Variables)

* **前端逻辑 (`NodeEditor.tsx`)**:
  * 当需要配置工具节点的输入参数时（如 `query`），输入框支持输入 `{{` 触发下拉补全。
  * 遍历当前节点的所有**上游节点**（通过 `edges` 回溯），提取这些节点的预期 `output_schema`。
  * **数据结构交互**:
    用户选中后，输入框填入类似 `{{node_3.output.summary}}` 的占位符。

#### A3. Kreuzberg 文档智能节点深度集成

* **前端逻辑 (`toolRegistry.ts`)**:
  * 注册新节点类型 `kreuzberg_extract`，配置项包括 `file_path` (string), `ocr_enabled` (boolean), `output_format` (markdown/json)。
* **Python 逻辑 (`backend-python/orchestrator/executor.py`)**:
  * 在工具执行器字典中注册对该类型的支持。
  * **接口/底层调用**:
    ```python
    # 调用此前已修复的提取逻辑
    from documents.router import extract_file_wrapper
    async def execute_kreuzberg_node(node_state, context):
        result = await extract_file_wrapper(node_state.params.file_path, node_state.params.ocr)
        return {"parsed_content": result.content}
    ```

---

### Module B: 聊天与知识库融合 (ChatView & KB RAG)

**当前进度**: Chat 70% (基础会话/工具完成)，KB 70% (底层接口就绪)
**目标**: 实现顺滑的 RAG 检索体验及流式响应。

#### B1. 知识库多选与 MCP 注入面板

* **前端逻辑 (`ChatView.tsx`)**:
  * **知识库面板**: 点击 KB 图标弹出层，调用 `kbApi.listDocuments()` 显示本地列表，使用多选框绑定到 `useChatStore` 的 `selectedKnowledgeBaseIds: string[]`。
  * **MCP 面板**: 同理，绑定到 `selectedMcpServerIds: string[]`。
  * **持久化**:
    组件挂载时从 `localStorage` 回复这些勾选状态。

#### B2. RAG 全链路接入与流式推送 (SSE)

* **前端逻辑 (`ChatView.tsx` -> `tauri-client.ts`)**:
  * 拦截 `handleSendMessage`。如果 `selectedKnowledgeBaseIds.length > 0`，**停止直接调用 Python `streamRequest`**，改为：
    1. 先前置调用 `fetch("/documents/search", { query, doc_ids })` 获取 Top-K Chunks。
    2. 将返回的 Chunks 构建为 `<knowledge_base_context>` 字符串。
    3. 连同原消息和 MCP context，直接使用完整的 Prompt，通过前端自定义的流解析逻辑（类似 OpenAI SSE 解析）渲染界面。
* **Python 逻辑 (`backend-python/documents/router.py`)**:
  * `/documents/search` 接口需确保其接收 `doc_ids` 列表后，在 LanceDB 执行带 metadata 表过滤的 `q.where("doc_id IN (...)")`。

---

## 优先级一 (P1) — 技术债务与基础设施

### Module C: 系统级遗留问题

**目标**: 扫清项目深水区的暗雷。

#### C1. LanceDB 的最终敲定

* **现状**: `kb_search_similar` 在 Rust 中写为了调用 Zvec，但后端实际是用 Python + LanceDB 实现了处理逻辑 (`processor.py`)。
* **解决逻辑**:
  * 废弃或修改 Rust 端的 `kb.rs` 中涉 Zvec 的代码。
  * 前端统一使用 Python FastAPI 端点 (`/documents/search` 等) 处理向量运算，Tauri Rust 层仅负责 SQLite 持久化和文件的基础 IO。

#### C2. OAuth2 机构认证 (tari-plugin-oauth2)

* **Rust 逻辑 (`commands/auth.rs`)**:
  * **接口规范**: `#[tauri::command] pub async fn auth_login(provider: String, window: tauri::Window) -> BaseResponse<AuthTokenDTO>`
  * 调用 `tauri-plugin-oauth2` 打开 CARSI 等机构的授权页。
  * 拦截回调 Deep Link，获取 JWT Token。
  * **安全落地**: 使用 `tauri-plugin-stronghold` 或 OS Keychain 存储此 Token。绝对不可存入 SQLite 纯文本。

---

## 优先级二 (P2) — 高级研究代理栈

### Module D: SciPlotAgent (科研绘图)

**目标**: 基于自然语言生成 ECharts/Plotly 图表。

#### D1. Python 侧车代码沙箱 (`backend-python/tools/code_interpreter.py`)

* **实现逻辑**:
  * 定义一个受限的 Python 运行环境（禁止网络、OS操作）。
  * 使用 `exec()` 在局部变量域运行由大模型生成的生成 Plotly/Matplotlib 代码。
  * 捕获 `fig.to_json()` 的输出或保存的本地静态图片。
  * **接口规范**:
    ```python
    @router.post("/sciplot/execute")
    async def execute_plot_code(request: CodeRequest):
        # 将生成的绘图代码丢入沙箱，返回 plotly dict 或者 base64 图像
        pass
    ```
* **前端逻辑 (`SciPlotView.tsx`)**:
  * 接收到了 JSON 后，传递给 `react-plotly.js` 直接进行客户端交互式渲染。

### Module E: BioDiagramAgent & KnowledgeGraph

**目标**: 本地复用 Draw.io 闭环和图谱 RAG。

#### E1. Bioicons 集成本地化

* **Rust 逻辑 (`commands/biodiagram.rs`)**:
  * 将预包含的 2800+ svg 图标做目录扫描，建立 SQLite 全文索引（FTS5）。
  * 暴露 `ipcInvoke('bio_icon_search', { keyword })`。
* **前端逻辑**:
  * 左侧列表显示图标，支持拖拽提取 SVG 源码的 XML，通过 `postMessage` 向嵌入的 Draw.io iframe (`public/drawio/index.html`) 发生绘图动作。

#### E2. GraphRAG 关系写入

* **Python 逻辑 (`backend-python/orchestrator/tools/graph_rag.py`)**:
  * 读取解析后的文档，使用提示词抽取特定源（如 `{"subject": "A", "predicate": "inhibits", "object": "B", "context": "..."}`）。
  * **LanceDB 图结构存储**: 在 `processor.py` 中扩充一个 table `knowledge_graph`，具有字段 `source, target, relationship, embedding`。

---

## 优先级三 (P3) — ReviewAssistant 终极融合

### Module F: 综述助手生成器

**目标**: 使用编排器机制按固定范式生成文章。

* **实现逻辑**:
  * 这是 Orchestrator 的一个“固化特化版”。预设一个 LangGraph StateMachine：
    `Start -> 【导入PRISMA漏斗数据】 -> 【提取核心论点(RAG)】 -> 【生成方法学框架】 -> 【逐段撰写结果】 -> End`
  * 每个阶段将文本片段通过 SSE 推送到前端。
  * 前端 `ReviewView.tsx` 集成 `Tiptap` 富文本编辑器，接管这些 SSE text chunks 追加到文档中，并在右侧侧边栏提供 AI 重写、润色选项。

---

## 🛠️ 后续代码审阅与提交节奏建议 (供 Claude 层参考)

为避免步子太大扯到蛋，建议后续按照以下步骤提 PR / Checkpoint：

1. **里程碑 Alpha**: 彻底闭环 Module A 和 B。重点审查 `ChatView.tsx` 和 `OrchestratorView.tsx` 里的代码连贯性，确保 100% 跑通对话带知识库 + 节点运行不报错。
2. **里程碑 Beta**: 解决 Module C (LanceDB 和 Auth)，审查 Rust 安全存储逻辑和跨层调用。
3. **里程碑 Release Candidate**: 引入 SciPlot 与 BioDiagram 的 UI/沙箱闭环。

**架构底线要求**：

- 任何新增功能，如果能复用 `processor.py` 中的大模型接口和 LanceDB 实例，**严禁重起炉灶**新建同类实例。
- HTTP 端口仅限主程序内部 Localhost 通信（`127.0.0.1:8765`），前端发起的网络请求需走 Rust IPC 代理或 Tauri HTTP client (规避 CORS)。
