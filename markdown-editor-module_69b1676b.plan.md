---
name: markdown-editor-module
overview: 在现有 ASchenmo Academic 桌面应用中集成一个统一的 Markdown 阅读/编辑模块，服务综述写作、文献阅读与通用笔记场景，并与 KnowledgeBase、ReviewAssistant、ChatAgent、AcademicOrchestrator 深度打通。
todos:
  - id: md-core-engine
    content: 实现统一的 MdEditorCore（基础块类型 + Visual/Source/Split 模式）
    status: pending
  - id: md-latex-mermaid
    content: 为 MdEditorCore 集成 KaTeX 与 Mermaid 支持
    status: pending
  - id: md-review-integration
    content: 在 ReviewView 中接入 MdEditorCore 并打通 Review 文档持久化
    status: pending
  - id: md-kb-integration
    content: 在 KnowledgeBase 中使用 MdEditorCore 作为 Markdown 阅读/轻量编辑器
    status: pending
  - id: md-ai-templates
    content: 实现基于 LiteLLM 的 Markdown AI 模板与选区级操作
    status: pending
  - id: md-chat-integration
    content: 实现 MdEditor 与 ChatAgent 之间的选区发送与回复插入
    status: pending
isProject: false
---
## ASchenmo Academic — Markdown 阅读/编辑模块开发计划（集成版）

### 1. 背景与目标

- **现有能力**：
  - 已有基础 Markdown 渲染组件（如 `MarkdownRenderer`）和 `kb_documents.parsed_markdown` 字段，用于文档展示。
  - `ReviewAssistant`、`KnowledgeBase`、`ChatAgent` 内部各自存在编辑/展示入口，但未形成统一的编辑内核，LaTeX/Mermaid/AI 模板支持薄弱。
- **目标**：
  - 在现有应用中新增一套 **统一的 Markdown 阅读/编辑内核**，面向：
    - 综述/论文写作（ReviewAssistant 的核心编辑器）。
    - 文献/笔记阅读与批注（KnowledgeBase 的 Markdown&Pdf 视图）。
    - 通用学术笔记/Research Log（可选新视图或复用现有模块）。
  - 参考 Moraya 的设计，实现 **Visual / Source / Split 三模式**、LaTeX（KaTeX）、Mermaid 图表、AI 模板化编辑，同时保持 Tauri 本地优先、低功耗。

### 2. 现状评估与新增必要性

- **已有但分散的能力**：
  - Markdown 渲染：`[ASchenmo-Academic/src/components/MarkdownRenderer.tsx](ASchenmo-Academic/src/components/MarkdownRenderer.tsx)` 提供基础渲染，但不支持富交互编辑、公式/图表的所见即所得编辑。
  - 知识库：`[ASchenmo-Academic/src/features/kb/KBView.tsx](ASchenmo-Academic/src/features/kb/KBView.tsx)` 管理文档和 `parsed_markdown`，未提供强编辑体验（尤其是 LaTeX/Mermaid/结构化大纲）。
  - 综述助手：`[ASchenmo-Academic/src/features/review/ReviewView.tsx](ASchenmo-Academic/src/features/review/ReviewView.tsx)` 目前为占位视图，计划引入富文本编辑器但未落地。
- **缺失/痛点**：
  - 没有统一的 Markdown 编辑器内核，编辑体验在不同模块中割裂，功能重复实现风险高。
  - LaTeX 公式与 Mermaid 图表目前只在设想中，无成熟、低功耗的前端实现。
  - AI 写作模板（综述骨架、段落重写、摘要生成）分散在 Chat/Orchestrator，缺乏“在文档中一键应用”的入口。
- **结论**：
  - **新增一个统一的 Markdown 阅读/编辑模块是有必要的**，可以显著降低未来 ReviewAssistant/KnowledgeBase 的重复开发成本，并直接提升学术写作与阅读体验。

### 3. 总体架构设计

- **编辑内核层（Editor Core）**：
  - 基于 **Tiptap（ProseMirror 封装）** 或 Milkdown（二选一，建议优先 Tiptap 以配合现有 `RichEditor.tsx` 规划）。
  - 扩展：
    - LaTeX 插件（KaTeX 渲染 + 行内/块级公式输入）。
    - Mermaid 扩展（懒加载 `mermaid` 脚本，首次使用时载入）。
    - Markdown Shortcuts（输入 `#`/`-`/`*` 等自动转换为标题/列表）。
- **视图模式层**：
  - Visual（所见即所得）、Source（纯 Markdown 源码）、Split（左右同步滚动）。
  - 同一数据模型，通过不同组件封装呈现。
- **集成层**：
  - `ReviewAssistant`：作为主编辑器（替代/增强未来的 `RichEditor.tsx`）。
  - `KnowledgeBase`：作为 Markdown 文档和 PDF-转-MD 文档的阅读/轻量编辑器。
  - `ChatAgent`：选区发送到 Chat / 从 Chat 插入 AI 草稿（selection-based actions）。
- **AI 辅助层**：
  - 利用现有 `backend-python/litellm_proxy.py` + LangGraph，在编辑器中提供：
    - 模板化插入（综述结构、段落扩写、摘要、重写、翻译）。
    - 选区级重写/润色/翻译。

一个简化架构图（仅示意）：

```mermaid
flowchart LR
  subgraph frontend [Frontend]
    reviewView[ReviewView]
    kbView[KBView]
    chatView[ChatView]
    mdEditorCore[MdEditorCore]
  end

  subgraph backendRust [RustTauri]
    docCommands[doc_ commands]
    chatCommands[chat_ commands]
  end

  subgraph backendPy [PythonSidecar]
    litellmProxy[LiteLLMProxy]
    aiTemplates[MdAiTemplates]
  end

  reviewView --- mdEditorCore
  kbView --- mdEditorCore
  chatView --- mdEditorCore

  mdEditorCore --> docCommands
  mdEditorCore --> chatCommands
  mdEditorCore --> litellmProxy
  litellmProxy --> aiTemplates
```

### 4. 模块拆分与文件规划

#### 4.1 Editor Core 模块

- 新增目录：`[ASchenmo-Academic/src/features/markdown/](ASchenmo-Academic/src/features/markdown/)`
  - `MdEditorCore.tsx`：统一的编辑器组件（接收 `value`, `onChange`, `mode`, `readonly` 等）。
  - `MdEditorToolbar.tsx`：工具栏（标题、粗斜体、列表、引用、公式、Mermaid、AI 操作按钮）。
  - `MdEditorSplitView.tsx`：封装 Visual/Source/Split 三模式切换与同步滚动逻辑。
  - `mdExtensions.ts`：Tiptap/Milkdown 扩展注册（KaTeX/Mermaid/快捷键等）。
- 设计接口（示意）：
  - `MdEditorCoreProps`：
    - `value: string`（Markdown 文本）。
    - `onChange: (value: string) => void`。
    - `mode: "visual" | "source" | "split"`。
    - `readonly?: boolean`。
    - `onApplyAiAction?: (action: MdAiAction, range: SelectionRange) => void`。

#### 4.2 ReviewAssistant 集成

- 在 `[ASchenmo-Academic/src/features/review/ReviewView.tsx](ASchenmo-Academic/src/features/review/ReviewView.tsx)` 中：
  - 新增 `ReviewEditorPanel`，内部使用 `MdEditorCore` 作为主编辑器。
  - 通过 `reviewService`（新建或扩展现有 service）将文档内容与 SQLite/LanceDB 中的 Review 项目绑定。
- 数据流：
  - 打开某 `ReviewProject` → 加载对应 Markdown/结构化内容 → 传给 `MdEditorCore`。
  - 编辑时增量保存（节流）到 Rust IPC：`review_doc_save`。

#### 4.3 KnowledgeBase 集成

- 在 `[ASchenmo-Academic/src/features/kb/KBView.tsx](ASchenmo-Academic/src/features/kb/KBView.tsx)` 中：
  - 对于 Markdown 文档：使用 `MdEditorCore` 的 **readonly** 模式做高级阅读器（支持公式、Mermaid、目录锚点）。
  - 对于 PDF 文档：
    - 若已通过 Kreuzberg/MinerU 解析为 Markdown（存于 `kb_documents.parsed_markdown`），在右侧/下方 Tab 中以 `MdEditorCore` 展示“清洗后文本”视图。
  - 支持从编辑器中添加/查看批注（与现有 `kb_annotations` 表打通）。

#### 4.4 ChatAgent 集成

- 在 `[ASchenmo-Academic/src/features/chat/ChatView.tsx](ASchenmo-Academic/src/features/chat/ChatView.tsx)` 中：
  - 为消息输入框增加“从编辑器选区发送到 Chat”的能力：
    - `MdEditorCore` 暴露 API 获取当前选区 Markdown 文本。
    - Chat 侧新增“引用自文档”标记，便于追踪来源。
  - 支持从 Chat 中“一键插入回复到当前文档光标处”（适用于写作辅助）。

### 5. AI 模板与操作设计

#### 5.1 模板类型

- 模板分类（可存入 SQLite 新表 `md_templates` 或复用 Review 模板表）：
  - 段落级：扩写、缩写、改写、翻译、润色。
  - 结构级：生成综述大纲、方法学段落骨架、结果段落骨架。
  - 学术特化：生成目标期刊风格摘要、生成图表说明文字、生成 PRISMA 描述等。

#### 5.2 Python 侧工具

- 新增/扩展模块：`[ASchenmo-Academic/backend-python/tools/md_tools.py](ASchenmo-Academic/backend-python/tools/md_tools.py)`：
  - `apply_template(template_id: str, content: str) -> str`。
  - `suggest_outline(topic: str) -> str`。
- 接入现有 `litellm_proxy.py`，重用统一的 LLM 访问逻辑。

#### 5.3 Rust IPC 命令

- 新增 `commands/md.rs`：
  - `md_apply_template(template_id: String, content: String) -> BaseResponse<String>`。
  - `md_outline(topic: String) -> BaseResponse<String>`。
- 前端通过 `mdService.ts` 调用，`MdEditorToolbar` 中的 AI 按钮调用 `onApplyAiAction` 再经 IPC 请求结果。

### 6. 数据模型与持久化扩展

- 如有需要，可在 `database.sqlite` 中新增/扩展表：
  - `md_documents`：
    - `id`, `source_type` ("review"|"kb"|"note"), `source_id`（关联原始对象）, `content_md`, `last_edited_at`。
  - 或复用现有表中的 `parsed_markdown` 字段，仅在逻辑上抽象为 `MdDocument`，不强制新表。
- 模型接口（TS）：
  - `MdDocument`：`{ id, sourceType, sourceId, content, updatedAt }`。

### 7. 开发阶段与优先级

#### Phase A（基础内核，P0，约 3–5 天）

- 选型并搭建 `MdEditorCore`：
  - 引入 Tiptap/Milkdown 及核心依赖。
  - 实现基础 Markdown 块类型（标题、段落、列表、引用、代码块）。
  - 实现 Visual/Source/Split 三模式切换（Source 可先用 `textarea` + `value` 双向同步，后续可升级为 Monaco）。

#### Phase B（LaTeX & Mermaid，P0，约 3–4 天）

- 集成 KaTeX：
  - 支持 `$...$` 与 `$$...$$` 的行内/块级公式渲染与编辑。
- 集成 Mermaid：
  - 懒加载 `mermaid`，在文档中检测到 `

```mermaid ` 代码块时渲染为图表。

- 在工具栏添加“插入图表模板”按钮，预置常用流程图/时序图模板。

#### Phase C（ReviewAssistant 集成，P0，约 3–4 天）

- 在 `ReviewView.tsx` 中接入 `MdEditorCore`，替代占位编辑区域。
- 实现 Review 项目与 Markdown 内容的加载/保存（通过 `reviewService`+Rust IPC）。
- 提供基础 AI 操作（如“一键生成引言结构”等）。

#### Phase D（KnowledgeBase 集成，P1，约 4–6 天）

- 在 `KBView` 中：
  - 对 MD 文档使用 `MdEditorCore` readonly 模式；
  - 对 PDF 的解析结果提供“清洗文本”Tab；
  - 支持批注与划词翻译（与 `kb_annotations`、未来的划词翻译工具对接）。

#### Phase E（ChatAgent 集成与 AI 模板完善，P1，约 4–6 天）

- 增强编辑器中的选区→Chat 与 Chat→文档插入能力。
- 完善 `md_tools.py` 与 Rust `md` 命令的 AI 模板调用链。
- 为常用操作提供快捷键与上下文菜单入口。

### 8. 测试与性能验证

- **功能测试**：
  - 单元测试覆盖核心转换逻辑（Markdown ↔ EditorState ↔ HTML/Preview）。
  - 集成测试：
    - Review 项目创建→写作→保存→重开→内容一致。
    - KB 文档 Markdown 与解析 Markdown 的展示一致性。
- **性能与资源占用**：
  - 首次加载编辑器时的 bundle 增量控制在可接受范围（重点对 Mermaid/Monaco 做懒加载）。
  - 在典型文档（5–20 页 Markdown）下编辑延迟维持在 16ms 以内，不引入明显卡顿。

### 9. 与现有路线的对齐

- 遵循 `implementation_plan.md` 中的总体架构与“本地优先 + 复用优先”原则：
  - 不破坏现有 Tauri/Python/LanceDB 架构，仅作为前端能力与少量 Rust/Python 胶水层补充。
  - 尽可能复用现有的 IPC 模式、响应结构（`BaseResponse<T>`）、LLM 访问入口（LiteLLM Proxy）。
- 与未来模块（SciPlot、BioDiagram、KnowledgeGraph、ReviewAssistant 完整体）兼容：
  - 编辑器可作为 SciPlot 图表说明文字编辑器、BioDiagram 注释编辑器等的公共组件。
