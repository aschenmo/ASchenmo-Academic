# ASchenmo Academic 交接报告（2026-03-05）

## 1. 目标与结论
本轮目标是把 PDF 阅读相关能力并入知识库流程，并打通「上传 -> 解析 -> 向量化 -> 存储 -> 引用/编辑」链路，同时实现应用启动自动拉起 `backend-python`。

当前结论：
- 前端与 Rust 主进程改造已基本到位，构建通过。
- 阻塞点在运行环境：`backend-python` 启动后立即崩溃（缺 Python 依赖），导致 `127.0.0.1:8765` 不可用，解析/向量化流程中断。

---

## 2. 已完成进度

### 2.1 模块结构调整
- 已移除独立 PDF 模块入口，PDF 阅读整合到知识库编辑面板（`DocEditor -> PdfViewer` 路径）。
- Sidebar 当前仅保留 `knowledgebase` 入口，不再有独立 `pdf` 模块。

关键位置：
- `src/components/layout/Sidebar.tsx`
- `src/components/layout/MainLayout.tsx`
- `src/stores/useAppStore.ts`

### 2.2 PDF 阅读能力（知识库内）
- 修复了此前 `asset://` 直接加载 PDF 的跨域问题：
  - 前端改为通过 Tauri IPC 读取本地文件字节，再转 Blob URL 给 `react-pdf`。
- 该路径已实测可显示 PDF 页面。

关键位置：
- `src/features/kb/editor/PdfViewer.tsx:47`（`kbApi.readFileBytes`）
- `src/features/kb/editor/PdfViewer.tsx:50`（`Blob`）
- `src/features/kb/editor/PdfViewer.tsx:144`（`Document file={pdfBlobUrl}`）
- `src-tauri/src/commands/kb.rs:126`（`kb_read_file_bytes`）

### 2.3 知识库上传流水线（前端编排）
知识库/聊天上传现在都走以下策略：
1. 先入库（写文件 + SQLite 记录）
2. 能直接读文本的文件（txt/md/csv/json...）直接拿文本
3. 结构化文档（pdf/doc/docx/ppt/xls/...）调用 `backend-python /documents/extract`
4. 有解析文本则写回 `parsed_md`
5. 调用 `backend-python /documents/ingest` 做向量化入库
6. 回写 `embedding_status` 为 `done/failed`

关键位置：
- `src/features/kb/KBView.tsx:68`、`:89`、`:102`、`:149`
- `src/features/chat/ChatView.tsx:365`、`:387`、`:400`、`:1201`
- `src-tauri/src/commands/kb.rs:90`（写 `parsed_md` 时置 `parsing`）
- `src-tauri/src/commands/kb.rs:104`（状态更新接口）

### 2.4 自动拉起 backend-python（已实现）
- 在 Tauri `.setup()` 中新增后台线程自动启动 `backend-python/main.py`。
- 启动逻辑包含：端口探测、Python 可执行路径候选、日志落盘、10 秒就绪等待。

关键位置：
- `src-tauri/src/lib.rs:90`
- `src-tauri/src/core/mod.rs:5`
- `src-tauri/src/core/python_backend.rs:123`

---

## 3. 当前主要问题（按优先级）

### P0：解析服务不可用（当前核心阻塞）
现象：
- 前端提示：`127.0.0.1:8765 Connection refused`
- 上传后出现“已入库，尚未获得解析文本 / 流程中断”

根因已确认：
- `backend-python` 启动即崩溃，日志为：`ModuleNotFoundError: No module named 'uvicorn'`
- 本机候选 Python 环境均未安装必需依赖（`uvicorn/fastapi/lancedb/kreuzberg` 均缺失）

证据：
- `~/.ASchenmo-Academic/logs/backend-python.log`
- 依赖声明：`backend-python/requirements.txt`

影响：
- 结构化文档无法执行解析和向量化。
- Chat 中的 KB RAG 检索（`/documents/search`）也会因 backend 不可用而失效。

### P1：文档解析 fallback 依赖命名不一致
- 代码中 fallback 使用 `from pypdf import PdfReader`
- 依赖文件声明的是 `pypdf2`
- 若 Kreuzberg 不可用，PDF fallback 很可能仍失败。

关键位置：
- `backend-python/documents/router.py:68`
- `backend-python/requirements.txt`

### P1：设置页“文档处理服务商”未真正接入
- `MinerU` 相关输入框 `onChange` 为空函数，配置不可写入。
- 当前上传解析流程实际走的是固定 `ORCHESTRATOR_BACKEND_URL`，并未读取这部分设置。

关键位置：
- `src/features/settings/SettingsView.tsx:1196`
- `src/features/settings/SettingsView.tsx:1198`
- `src/features/kb/KBView.tsx:20`

### P1：数据目录存在两套路径约定
- Rust DB 初始化用：`~/.ASchenmo-Academic/...`
- `kb_ingest_file` 实际写文件用：`dirs::data_dir()/ASchenmo-Academic/docs`（Linux 下为 `~/.local/share/ASchenmo-Academic/docs`）

这不是立即崩溃问题，但会造成维护和排障混淆。

关键位置：
- `src-tauri/src/core/db.rs:10`
- `src-tauri/src/commands/kb.rs:221`

### P2：语义和配置遗留项
- 部分 orchestrator 类型仍保留 `pdf_reader` 字段语义（历史兼容），与现有导航结构不一致。
- 构建有大包 warning（非阻塞）。

---

## 4. 你问的“已入库待解析”是什么意思
这不是完整流程完成状态。

它表示：
- 文件已成功保存到本地并写入 SQLite（入库成功）；
- 但尚未获得可用解析文本（`parsed_md` 为空或失败）；
- 也就无法继续向量化入库。

当前 UI 状态语义：
- `done` -> 已就绪
- `parsing` -> 解析中
- `failed` -> 流程失败
- `pending` -> 待处理

关键位置：
- `src/features/kb/KBView.tsx:301`
- `src/features/chat/ChatView.tsx:1917`

---

## 5. 已做验证

1. Rust 编译检查：通过
- 命令：`cargo check -p aschenmo-academic`

2. 前端构建：通过（有 chunk warning）
- 命令：`pnpm -s build`

3. GitNexus 状态
- 执行：`npx --yes gitnexus analyze`
- 结果：`Already up to date`
- 本地索引信息：`.gitnexus/meta.json`（indexedAt: `2026-03-02T08:59:38.133Z`）

---

## 6. 建议 Claude 接手优先事项

### 第 1 优先级（先恢复可用性）
1. 在 Tauri 启动阶段加入 Python 依赖预检（至少检查 `uvicorn`, `fastapi`, `lancedb`, `kreuzberg`）。
2. 若缺依赖：
   - 给出明确 UI 通知（可复制命令），
   - 并将文档标记为可重试状态，而不是仅失败终态。
3. 补齐一键初始化脚本（推荐）：创建并安装 `backend-python/.venv`。

### 第 2 优先级（提升流程健壮性）
1. 修正 PDF fallback 依赖不一致（`pypdf` vs `pypdf2`）。
2. 统一文档数据目录策略（`.ASchenmo-Academic` vs `.local/share/ASchenmo-Academic`）。
3. 将“文档处理服务商”设置真正接入上传解析链路（当前 UI 只是展示）。

### 第 3 优先级（架构清理）
1. 评估把 `backend-python` HTTP 调用改为 Rust 代理转发（减少前端直接 fetch 的跨域/网络耦合）。
2. 清理遗留 `pdf_reader` 语义与占位逻辑，统一为 `knowledgebase` 触发源。

---

## 7. 关键文件索引（给 Claude 快速跳转）
- 自动拉起后端：
  - `src-tauri/src/core/python_backend.rs`
  - `src-tauri/src/lib.rs`
- 知识库上传/解析/向量化前端链路：
  - `src/features/kb/KBView.tsx`
  - `src/features/chat/ChatView.tsx`
- KB Rust 命令：
  - `src-tauri/src/commands/kb.rs`
- PDF 阅读：
  - `src/features/kb/editor/PdfViewer.tsx`
  - `src/features/kb/editor/DocEditor.tsx`
- Python 端接口：
  - `backend-python/main.py`
  - `backend-python/documents/router.py`
  - `backend-python/documents/processor.py`
- 运行时日志：
  - `~/.ASchenmo-Academic/logs/backend-python.log`

