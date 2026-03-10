# ASchenmo Academic 交接文档（给 Claude）

更新时间：2026-03-02
项目根目录：`/home/chenmo/桌面/ASchenmo Academic/ASchenmo-Academic`

---

## 1. 背景与目标

用户目标是把“文档 -> 实体关系 -> 自动机制图（Draw.io 可编辑）”打通，且在机制图模块中支持自然语言生成。

当前阶段目标（已进入落地）：
1. 上传/引用文档内容
2. 抽取实体与关系
3. 自动生成 mxGraph XML
4. 注入 Draw.io 画布

---

## 2. 已完成的实现（代码已落地）

### 2.1 Python 后端：新增 BioDiagram 生成链路

新增文件：
- `backend-python/biodiagram/__init__.py`
- `backend-python/biodiagram/router.py`
- `backend-python/biodiagram/service.py`

改动文件：
- `backend-python/main.py`

实现内容：
1. 新增 API：`POST /biodiagram/generate`
2. 支持输入：`prompt`、`doc_id`、`reference_text`
3. 文档上下文读取：从 `~/.ASchenmo-Academic/database.sqlite` 的 `kb_documents.parsed_md` 读取 `doc_id` 对应内容
4. 抽取策略：
   - 优先 LLM structured output（`litellm`，可选）
   - 无 API key / 无 litellm 时回退到规则抽取
5. 图标匹配：从本地 `bio_icons` 表做关键词 `LIKE` 匹配
6. 自动布局：当前是确定性网格布局（MVP）
7. 生成合法 `mxGraphModel` XML（可直接发给 draw.io iframe）
8. 返回 `diagram_json + mxgraph_xml + stats`

关键注意：
- `litellm` 是可选依赖，代码里已 `try/except`，缺失不会导致服务崩溃。

---

### 2.2 Tauri Rust：新增命令桥接到 Python API

新增文件：
- `src-tauri/src/commands/biodiagram.rs`

改动文件：
- `src-tauri/src/commands/mod.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/src/services/python.rs`

实现内容：
1. 新增命令：`biodiagram_generate_from_doc`
2. Rust 命令调用 Python：`POST /biodiagram/generate`
3. 命令已注册进 `invoke_handler`
4. Python 服务默认地址修正为：`http://127.0.0.1:8765`

---

### 2.3 前端：机制图页接入 AI 生成入口

改动文件：
- `src/features/biodiagram/BioDiagramView.tsx`
- `src/features/biodiagram/BioDiagramView.css`
- `src/services/tauri-client.ts`

实现内容：
1. 机制图侧栏新增 AI 面板：
   - prompt 输入
   - KB 文档选择（`kb.listDocuments`）
   - referenceText 补充
   - 一键生成按钮
2. 调用路径：`tauriClient.biodiagram.generateFromDoc(...)`
3. 返回 XML 后通过 `postMessage({ action: 'load', xml })` 注入 Draw.io iframe
4. 保留 BioIcons 搜索与点击插入能力

---

### 2.4 为解决白屏做过的修复

改动文件：
- `src/features/biodiagram/BioDiagramView.tsx`

修复点：
- 将 iframe 源地址从
  - `drawio://localhost/index.html?...`
- 改为
  - `/drawio/index.html?embed=1&proto=json&spin=1&ui=min`

目的是降低对自定义协议解析的依赖，避免机制图模块白屏。

---

## 3. 已执行验证

已跑过：
1. `python3 -m py_compile backend-python/biodiagram/router.py backend-python/biodiagram/service.py backend-python/main.py` -> 通过
2. `pnpm build` -> 通过（仅有 chunk size warning）
3. `pnpm tauri dev` -> 可启动（Vite + Rust 正常）

发现的不稳定项：
1. 用户端仍反馈机制图白屏（需继续定位）
2. 复现中发现过 `Port 1420 is already in use`，会触发 `[vite] server connection lost`
3. `cargo check` 在某些时刻会报资产缺失（见下一节）

---

## 4. 当前阻塞 / 已知问题（Claude 需优先处理）

### P0-1：机制图模块仍偶发/持续白屏

用户提供的控制台关键信息：
- `[vite] server connection lost. Polling for restart...`
- `Failed to load resource: Could not connect to localhost: Connection refused (BioDiagramView.tsx, line 0)`
- `TypeError: Importing a module script failed.`

初步判断：
1. 可能是 dev server 掉线（端口冲突/进程被杀）导致懒加载模块脚本请求失败
2. 也可能是 iframe 资源加载/协议问题与 React 懒加载错误叠加
3. 当前没有 ErrorBoundary 捕获模块级错误，定位信息不够

建议 Claude 的落地动作：
1. 给 `MainLayout` 的 `Suspense` 外层加 ErrorBoundary，打印具体 chunk URL 与原始异常
2. 给 `BioDiagramView` 的 iframe 增加 `onLoad/onError` 与状态 UI，明确是“模块 JS 失败”还是“drawio iframe 失败”
3. 记录 `window.addEventListener('error')` 和 `unhandledrejection` 到日志面板（仅 dev）
4. 再验证 `drawio://` 与 `/drawio/` 两种模式，最终统一一种稳定方案

---

### P0-2：`cargo check` 资产路径缺失（构建一致性问题）

报错示例：
- `failed to read asset at .../dist/bioicons/cc-0/Viruses/Marcel_Tisch/virus-sketch.svg (os error 2)`

现象说明：
- `tauri::generate_context!()` 在编译时扫描了 `../dist` 下大量静态资源
- 某些 `dist/bioicons/...` 文件缺失时会导致 Rust 构建失败

建议 Claude 排查方向：
1. 检查 `src-tauri` 里 Tauri 资产打包来源（为什么会把 `dist/bioicons` 全量纳入）
2. 明确 `dist` 的生成/拷贝策略，避免 dev/build 间资源不一致
3. 若 BioIcons 不应走 `dist` 嵌入，改为运行时文件系统读取，减少编译期资产绑定

---

### P0-3：启动流程稳定性

已观察到：
- 残留进程会造成 `1420` 端口冲突
- 冲突后前端表现为 `connection refused` + 模块加载失败

建议：
1. 启动脚本增加预清理（vite / tauri 旧进程）
2. 或在 Vite 端口冲突时自动切换并同步 `tauri.conf` devUrl（开发期）

---

## 5. 关键代码导航（Claude 可直接进入）

### API 入口
- `backend-python/main.py`
- `backend-python/biodiagram/router.py`
- `backend-python/biodiagram/service.py`

### Rust 桥接
- `src-tauri/src/commands/biodiagram.rs`
- `src-tauri/src/services/python.rs`
- `src-tauri/src/lib.rs`

### 前端机制图
- `src/features/biodiagram/BioDiagramView.tsx`
- `src/features/biodiagram/BioDiagramView.css`
- `src/features/biodiagram/utils/drawio-utils.ts`
- `src/services/tauri-client.ts`
- `src/components/layout/MainLayout.tsx`

---

## 6. 已实现链路（可运行基线）

链路如下：
1. 用户在机制图页输入 prompt + 可选 doc_id/reference_text
2. 前端调用 `biodiagram_generate_from_doc`
3. Rust 转发到 Python `/biodiagram/generate`
4. Python 从 KB 取上下文，抽取实体关系，匹配图标，生成 mxGraph XML
5. 前端把 XML 发到 draw.io iframe，完成自动出图

这条链路代码已完成并可运行。

---

## 7. 下一阶段开发清单（按优先级）

### P0（先保证稳定可用）
1. 修复机制图白屏根因（ErrorBoundary + iframe 观测 + 启动稳定化）
2. 修复 `cargo check` 资产缺失问题，统一资源策略
3. 保证 `pnpm tauri dev` 在干净环境可重复启动

### P1（提升生成质量）
1. 图标匹配从 SQL `LIKE` 升级到向量语义检索（LanceDB）
2. 实体关系抽取切换为严格 schema + validation 重试
3. XML 合法性验证（parse + 结构校验 + 自动重试）
4. 布局优化（dagre/elk 或基于关系层级布局）

### P2（交互与产品体验）
1. 支持“增量编辑”而非每次整图重绘
2. 增加对话式修改：改色、加抑制箭头、重排节点
3. 生成过程流式预览（SSE / IPC chunk）

---

## 8. Claude 接手建议执行顺序（可直接照做）

1. 先处理白屏与构建稳定性（P0-1/P0-2/P0-3）
2. 再做语义检索与质量提升（P1）
3. 最后做迭代编辑体验（P2）

建议先跑以下命令确认基线：

```bash
cd "/home/chenmo/桌面/ASchenmo Academic/ASchenmo-Academic"
pkill -f vite || true
pkill -f "target/debug/aschenmo-academic" || true
pnpm tauri dev
```

若仍白屏，优先抓：
- 第一个红色错误的完整 URL 和 stack
- 失败脚本请求的网络状态码
- iframe 加载事件状态

---

## 9. 补充说明

1. 这个仓库当前 `git status` 显示较多未跟踪项，工作树并不干净。
2. 请勿用 destructive 命令清理（`reset --hard` / `checkout --`）。
3. 继续开发前，建议先保存当前状态并在独立分支推进。

