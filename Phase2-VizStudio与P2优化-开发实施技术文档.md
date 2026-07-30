# 📊 Phase 2 ·【科研图表 Viz Studio】一级模块 + P2 优化项 开发实施技术文档

> **版本**：v1.0（2026-07-30）
> **读者**：接手实施的开发模型 / 工程师
> **使用方式**：先读第 0～2 章（基线与红线），再按第 3 章（Viz Studio，主线）或第 4 章（P2 任务包）逐项实施。每项任务都有【位置】【问题】【修法】【验收】四要素，**严格按验收命令自证后再标记完成**。

---

## 0. 防呆总纲（动手前必读）

### 0.1 这份文档为什么存在

本项目刚完成一轮全量代码审查 + 三个阶段修复（P0 安全止血 → P1 链路可信 → P3 体验达标）。本文件承载两件事：
1. **主线目标**：Phase 2 ·【科研图表 Viz Studio】一级模块（与对话平级的独立可视化工作台）；
2. **P2 优化任务包**：审查遗留的约 50 个改进项，已逐条定位并给出修法。

### 0.2 动手前的三条铁律

1. **先验证基线再动手**。两个代码仓都必须先跑通下面的基线验证命令，任何一步失败先修复环境，不要直接改代码：

```bash
# 网关基线（在网关目录执行）
cd /home/chenmo/桌面/gateway/gemini-enhanced-gateway
go build ./cmd/server && go build ./internal/... && go vet ./cmd/... ./internal/...

# 桌面端基线（在桌面端目录执行）
cd "/home/chenmo/桌面/Antigravity  Research Workstation/antigravity getway/apps/desktop"
npx tsc -b
```

2. **每完成一个任务项就跑一次对应验收命令**，不要攒批。改 Go 必跑 `gofmt -w <改动文件>` + 两条 build；改 TS 必跑 `npx tsc -b`。
3. **不做范围外重构**。发现文档外的新问题，记录在文末"实施备忘"区，不要顺手改——本项目的教训是"顺手优化"反复引入 P0 级事故。

### 0.3 本项目踩过的真实事故（禁止重蹈覆辙）

| 事故 | 根因 | 你实施时的防呆动作 |
|---|---|---|
| 24MB zip 打爆 200K TPM 配额（约 800 万 tokens） | 前端把任意文件 base64 内联进 prompt 文本 | **任何文件内容不得以 base64 文本形式进入 interaction `input` 字符串**。图片只能走结构化 part `{type:"image",data,mime_type}`；项目文件走 `environment.sources` |
| 恶意网页可经浏览器盗走 13 个 API Key | admin API 无鉴权 + CORS `*` + 明文返回 key | 新增任何 admin 端点必须过 `isTokenValid`；任何账户序列化输出必须过 `maskSecret` |
| API Key 随报错泄漏给下游 | `?key=` 拼 URL，`url.Error` 原样回吐 | **禁止在任何 URL 中拼接 `?key=`**，一律 `x-goog-api-key` 请求头；上游错误必须过 `sanitizeUpstreamErr` |
| 每个请求永久双倍上游调用 | 404 自愈/429 切 Key 成功后不学习新 env 绑定 | 改动 interactions 重试路径时，必须同步调用 `learnSessionBindings` 并清理 `sessionEnvMap` 陈旧项 |
| 沙箱产物 HTML 窃取 localStorage Token | iframe 无 `sandbox` 属性 | **渲染任何不受信 HTML 的 iframe 必须 `sandbox="allow-scripts"`，禁止 `allow-same-origin`**；禁止 `window.open + document.write` |
| 中文输入 Enter 上屏即误发 | 缺 `isComposing` 守卫 | 任何 Enter 快捷键处理必须排除输入法组合态 |
| 普通文件被洗成空 tar | 非沙箱文件误进 tar 清洗 | tar 清洗只允许作用于 `environment-*:download` 路径 |

### 0.4 关键路径（以本文档为准，旧交接文档路径已失效）

| 内容 | 绝对路径 |
|---|---|
| Go 网关 | `/home/chenmo/桌面/gateway/gemini-enhanced-gateway` |
| 桌面端（Tauri+React） | `/home/chenmo/桌面/Antigravity  Research Workstation/antigravity getway/apps/desktop` ⚠️ 路径含**两个连续空格**且是 `getway` 拼写，shell 中务必整体加引号 |
| 官方 API 文档（权威） | `/home/chenmo/桌面/gateway/agents-api/` |
| 开发契约 | `/home/chenmo/桌面/gateway/开发契约/` —— **只有 `02-官方API硬约束.md` 与 `05-已知困难与反模式.md` 仍有效**，其余描述的是已归档的 Cloudflare Workers 实现 |
| 现行接口契约 | `/home/chenmo/桌面/gateway/gemini-enhanced-gateway/API_SPECIFICATION.md` |
| Viz 原始设计稿 | `/home/chenmo/桌面/gateway/系统架构与科研图表模块设计方案.md` |

> ⚠️ `项目进度交接文档.md` 中的 `gateway/antigravity-gateway/apps/desktop` 路径**不存在**，是历史遗留笔误，不要去找。

### 0.5 编码风格约定

- **Go**：中文注释 + emoji 日志前缀（如 `[TarPurifier ⚡]`、`[Governor 🛡️]`）；修复类注释以 `🛡️` 开头并注明任务编号（本项目惯例，如 `// 🛡️ G10 修复：...`）。P2 任务注释编号用 `GW-P2-x`，Viz 相关用 `VIZ-x`。
- **TS/React**：中文注释注明任务编号（如 `// D8:`、`// VIZ-2:`）；样式沿用现有 inline style + 少量 CSS 类的混合风格，不引入新 CSS 框架。
- **禁止引入重型新依赖**。桌面端本期只允许新增第 3.3 节列出的 plotly 相关依赖。

---

## 1. 当前代码基线（已完成的修复，不要回退）

### 1.1 网关已完成项（P0+P1+P3）

| 编号 | 内容 | 关键落点 |
|---|---|---|
| G1 | `/api/admin/*` 强制 Bearer 鉴权；账户列表 `maskSecret` 掩码；admin UI `authFetch` 统一带 token | `internal/proxy/handler.go` ServeHTTP 顶部；`internal/admin/admin.go`、`internal/admin/ui.go` |
| G2 | `tokens:[]` 不再短路放行；首启自动生成 `sk-gw-*` token 入库并打印 | `handler.go isTokenValid`；`cmd/server/main.go` |
| G3 | body 上限（普通 20MB/上传 120MB，`http.MaxBytesReader` → 413）；>1MB body 的 429 不做切 Key 重放 | `handler.go ServeHTTP`、`handleInteractionsRoute` |
| G4 | tar 清洗仅作用于 environment 快照；单文件 32MB/总量 128MB 上限 + `X-Snapshot-Truncated`；`sanitizeTarName` 防 Zip Slip；普通文件直通 | `handler.go handleFilesDownloadRoute` |
| G5 | 全库 0 处 `?key=`；`sanitizeUpstreamErr` 脱敏 | handler/admin 全部上游调用 |
| G6 | `learnSessionBindings` 统一学习；自愈/切 Key 清理陈旧 `sessionEnvMap` | `handleInteractionsRoute` |
| G8 | interactions `stream:true` SSE 透传（含两条重试路径），`ssePeekBuffer` 首/尾 64KB 采样学绑定+审计 | `streamInteractionPassthrough` |
| G9 | chat SSE scanner 4MB 缓冲 + `scanner.Err()` 显式上报 | `streamGeminiToOpenAI` |
| G10 | Governor TPM 分钟滑窗/RPD 按日重置/`Allow()` 前置拦截（interactions 调度前 est=len/4+2048）；审计去假数据；interactions 全路径真实 usage 审计 | `internal/governor/governor.go`、`recordInteractionAudit` |

### 1.2 桌面端已完成项（P0+P1+P3）

| 编号 | 内容 | 关键落点 |
|---|---|---|
| D1 | 附件白名单（text ≤200KB / image ≤4MB），zip 等直接 toast 拒绝；图片走官方结构化 part | `src/views/ChatView.tsx` |
| D2 | Enter 发送加 `!e.nativeEvent.isComposing` | `ChatView.tsx` |
| D3 | 卸载 abort + cancel；轮询钉死发送时 sessionId | `ChatView.tsx`、`api/interactions.ts`、`api/client.ts` |
| D4 | 产物 HTML iframe `sandbox="allow-scripts"`；全屏改应用内模态 | `components/SandboxCanvas.tsx` |
| D5 | agent 模式只发当前消息，删除 `buildAgentInput` 双重上下文 | `ChatView.tsx callModel` |
| D6 | `storage.save` 防爆（大线程优先清理重试）；会话挤出 30 条同步删线程 | `lib/storage.ts`、`App.tsx persistSessions` |
| D7 | 发送失败恢复输入框+附件；`humanizeApiError` 中文映射 | `ChatView.tsx` |
| D8 | `syncNonce` 驱动画布每轮自动增量同步；autoSync 竞态 1.2s 重试 | `ChatView.tsx`、`SandboxCanvas.tsx` |
| D9 | 已删 7 个死组件 + `createEmbedding`；长任务页有 localStorage 历史列表 | `TasksView.tsx` |

### 1.3 已知边界（实施时接受，不要"修复"）

- 仓库根目录 `test_gateway_suite.go`、`stress_test_gateway.go` 是历史遗留独立 main，`go build ./...` 会因根包失败——**只 build `./cmd/server ./internal/...`**（根治方案见 GW-P2-D5）。
- interactions 响应 usage schema 已从真实抓包确认：`usage.{total_input_tokens,total_cached_tokens,total_output_tokens}`（见 `/home/chenmo/桌面/gateway/api-capture/agent_interaction_full.json`）。
- 桌面端通过 `X-Session-Id` 让网关链 `previous_interaction_id` 维持多轮上下文；**前端不再注入历史**（D5），因此网关重启后旧会话上下文会丢失一轮——这是已接受的权衡。

---

## 2. 官方 API 硬约束红线（违反 = 上游 400/429，务必内化）

摘自 `/home/chenmo/桌面/gateway/agents-api/`（行号见各文件）：

| # | 约束 | 出处 |
|---|---|---|
| R1 | Antigravity 输入模态**仅 text + image**；图片必须 inline base64 结构化 part：`{"type":"image","data":"<b64>","mime_type":"image/png"}` | `antigravity-agent.md:123-168` |
| R2 | 禁止生成参数：`temperature/top_p/top_k/stop_sequences/max_output_tokens` → 400；不支持 `response_schema` | `antigravity-agent.md:719-720` |
| R3 | 挂项目进沙箱只能走 `environment.sources`：`repository`(Git ≤500MB) / `gcs`(≤2GB) / `inline`(文本 ≤1MB/文件,总量 ≤2MB)；`target` 禁止根 `/` | `agent-environment.md:262-266,367` |
| R4 | 沙盒生命周期：闲置 15 分钟快照停机；**7 天**无活动删除（免费/付费同）；interaction 记录留存才是免费 1 天/付费 55 天 | `agent-environment.md:959-965`、`agents_api_summary.md:24` |
| R5 | 上下文自动压缩约 **135k tokens** 触发——长对话细节会丢，重要产物必须落盘到沙箱文件 | `antigravity-agent.md:51` |
| R6 | `background=true` 要求 `store=true`；轮询 `GET /v1beta/interactions/{id}` 到 `completed/failed`；取消 `POST {id}:cancel` | `antigravity-agent.md:555,567` |
| R7 | 流式 `stream=true` 返回 SSE（事件：`interaction.created`/`step.delta`/`interaction.completed`），约 600s 会断，需 `last_event_id` 重连 | `managed-agents-quickstart.md:114-163`、`deep-research.md:857-914` |
| R8 | 沙箱内 agent 读文件仅支持文本与图片，**不支持二进制** | `agent-environment.md:1078` |
| R9 | 快照下载 `GET /v1beta/files/environment-{env}:download?alt=media` 返回 **302** + 全量 tar（含系统依赖会膨胀）——必须走网关清洗路由 | `agent-environment.md:989-994` |
| R10 | 免费层速率：antigravity 60 RPM / 100K TPM / 100 RPD（网关 Governor 已按此校准） | `agents-api/rate-limit.txt` |
| R11 | 沙箱预装 Python 3.12 + Node 22；**plotly/kaleido 需 agent 自行 `pip install`** | `agent-environment.md:579-583` |
| R12 | Deep Research 仅异步（必须 background），仅 Interactions API，最长 60 分钟 | `deep-research.md:9-15` |

---

## 3. 第一部分（主线）：【科研图表 Viz Studio】一级模块

### 3.1 目标与定位

把"代码图表"从"研究对话"解耦，成为与 💬 对话、⏱️ 长任务、📁 产物**平级的一级模块**：

| 模块 | 职责 |
|---|---|
| 💬 研究对话（已有） | 纯文本、公式、轻量代码块 |
| 🤖 antigravity 沙箱（已有） | 重型算力：数据获取/清洗/统计拟合/打包 |
| **📊 Viz Studio（本次新建）** | 极速前端画板：本地 60FPS WebGL 渲染（含 3D 旋转）、Inspector 属性调整、300DPI 论文级导出 |
| ⏱️ 长任务 / 📁 产物（已有） | 异步任务与沙箱产物管理 |

协同流：`用户需求 → antigravity 沙箱产出图表 spec（JSON） → Viz Studio 本地渲染 + 人工调优 → 导出 300DPI PNG/SVG`

**核心设计决策（防呆关键）**：Viz Studio **不执行 agent 生成的 JS/Python 代码**，只消费**声明式 VizSpec JSON**。理由：① 安全（延续 D4 的零信任原则，eval agent 代码等于开门）；② 可编辑（Inspector 改的是 JSON 里的 layout/style 字段，而不是去 hack 一段脚本）；③ 可测试（schema 可校验）。

### 3.2 VizSpec 数据契约（本模块的"接口宪法"）

新建 `src/lib/vizSpec.ts`：

```ts
/** VIZ-1: VizSpec —— agent 与 Viz Studio 之间的唯一图表交换格式（声明式，无可执行代码） */
export interface VizSpec {
  version: 1;
  library: 'plotly';
  /** Plotly traces，对应 Plotly.newPlot 的 data 参数 */
  data: Array<Record<string, unknown>>;
  /** Plotly layout，对应 layout 参数 */
  layout?: Record<string, unknown>;
  /** Plotly config（可选；displaylogo 等） */
  config?: Record<string, unknown>;
  meta?: {
    title?: string;
    source?: string;       // 产生它的会话/任务标识
    createdAt?: string;    // ISO 时间
    description?: string;  // 图注（论文 caption）
  };
}

/** 尺寸守卫：spec JSON 序列化后超过 10MB 拒绝渲染（数十万点会卡死渲染线程） */
export const VIZ_SPEC_MAX_BYTES = 10 * 1024 * 1024;

export function parseVizSpec(jsonText: string): VizSpec {
  // 1. JSON.parse，失败抛错"不是合法 JSON"
  // 2. 结构校验：version===1、library==='plotly'、Array.isArray(data) 且 length>0
  // 3. 尺寸校验：jsonText.length > VIZ_SPEC_MAX_BYTES → 抛错并提示"数据过大，请让 agent 降采样"
  // 4. 任何校验失败抛出带中文说明的 Error，调用方兜底展示（绝不白屏/崩溃）
}
```

**沙箱落盘约定**：agent 完成绘图后，把 `Plotly.newPlot` 同款的 `data`/`layout` 以 VizSpec JSON 写入 `/workspace/figures/<英文名>.viz.json`（提示词模板见 3.9）。

**兼容通道（优先级低于主通道）**：对沙箱已有的 Plotly HTML 产物提供"提取 spec"能力——用正则提取 `Plotly.newPlot(<id>, <data>, <layout>` 中的 JSON 参数（Plotly 导出 HTML 必内嵌完整 JSON）。提取失败 → 回退到现有 SandboxCanvas 的沙箱 iframe 预览，**不允许报错崩页**。

### 3.3 技术选型与依赖（只允许新增这些）

| 依赖 | 用途 | 防呆说明 |
|---|---|---|
| `plotly.js-dist-min` | 渲染引擎（含 3D WebGL） | ⚠️ **禁止** `plotly.js-basic-dist`（无 3D）；**禁止**从 `plotly.js` 源码包 import（Vite 构建慢且体积爆炸）。dist-min 约 3.6MB min，桌面端可接受 |
| `@types/plotly.js`（dev） | 类型 | dist-min 无官方类型，需新建 `src/types/plotly-dist.d.ts`，内容一行：`declare module 'plotly.js-dist-min' { export * from 'plotly.js'; }` |
| ~~react-plotly.js~~（不装） | — | 防呆：该封装有 stale closure/更新时机坑，自写约 60 行薄封装更可控（见 3.4） |

安装命令：`npm i plotly.js-dist-min && npm i -D @types/plotly.js`

### 3.4 组件分解与文件清单（全部为新建，除非标注"改"）

```
apps/desktop/src/
├── views/
│   └── VizStudioView.tsx          # VIZ-2 一级视图：画布 + Inspector + 工具栏 + spec 列表
├── components/
│   ├── PlotlyCanvas.tsx           # VIZ-3 受控 Plotly 渲染组件（自写薄封装）
│   └── VizInspector.tsx           # VIZ-4 属性面板（调色/线宽/标题/字体/坐标轴）
├── lib/
│   ├── vizSpec.ts                 # VIZ-1 schema/校验/尺寸守卫（见 3.2）
│   ├── vizBus.ts                  # VIZ-5 联动总线：对话/画布 → Viz Studio 的 spec 投递
│   └── vizExtract.ts              # VIZ-6 从 Plotly HTML 提取 spec（兼容通道，可失败降级）
└── types/
    └── plotly-dist.d.ts           # 模块类型声明
```

**`PlotlyCanvas.tsx` 契约（性能防呆核心）**：

```tsx
type Props = { spec: VizSpec; className?: string };

// 内部规则（必须遵守）：
// 1. 首次挂载：Plotly.newPlot(ref, spec.data, spec.layout,
//      { responsive: true, displaylogo: false, ...spec.config })
// 2. spec 变化时：Plotly.react(ref, spec.data, spec.layout)
//    —— 局部 diff 更新，禁止每次 newPlot（否则 Inspector 拖动时整图重建，必掉帧）
// 3. Inspector 只改 style 属性时优先 Plotly.restyle(ref, attr, value)；
//    改 layout 用 Plotly.relayout(ref, patch)
// 4. 卸载时 Plotly.purge(ref)（防 WebGL context 泄漏，webview 上限 16 个）
// 5. 容器尺寸变化用 ResizeObserver + Plotly.Plots.resize(ref)
```

**`VizInspector.tsx` 契约**：

| 控件 | 映射的 Plotly 属性 | 更新方式 | 防呆 |
|---|---|---|---|
| 调色盘（Viridis/Plasma/Academic Blue/自定义色） | `trace.marker.color` / `colorscale` | `Plotly.restyle` | 色板常量集中在 `vizSpec.ts` 导出，不写死在组件内 |
| 线宽 slider (0.5–8) | `trace.line.width` | `Plotly.restyle` | **onChange 内用 requestAnimationFrame 节流**，一帧最多一次 restyle |
| 标题/坐标轴 Label | `layout.title.text` / `layout.xaxis.title.text` 等 | `Plotly.relayout` | 输入框 onChange 同样 rAF 节流 |
| 字体（Inter/Times New Roman/Arial）与字号 | `layout.font.family/size` | `Plotly.relayout` | 字体列表写死这三个，不开放自由输入 |
| 3D 视角（仰角/方位角，可选） | `layout.scene.camera.eye` | `Plotly.relayout` | 2D 图（无 scene）隐藏该组控件 |

所有 Inspector 操作同步更新内存中的 spec 副本（受控状态在 `VizStudioView`），**改图即改 spec**，导出/保存永远以当前 spec 为准——单一事实源，避免"画布状态和导出结果不一致"。

### 3.5 视图集成（改 App.tsx，小而准）

1. `ViewId` 联合类型加 `'viz'`；`NAV` 数组加 `{ id: 'viz', icon: 'bi-bar-chart-line', label: '科研图表' }`（位置紧随"智能对话"之后）；`TITLES` 加 `viz: '科研图表 Studio'`。
2. 主体区加 `<div className={\`view-pane${view === 'viz' ? ' active' : ''}\`}><VizStudioView /></div>`。
3. **防呆**：view-pane 全部是常驻挂载（display:none 切换），Viz Studio 的 WebGL context 在隐藏时不销毁、切回无需重建——这是特性不是 bug，不要"修复"它。

### 3.6 数据输入三通道（vizBus.ts 联动契约）

```ts
// VIZ-5: 轻量事件总线，解耦"谁产生 spec"与"谁消费 spec"，
// 防呆：禁止为联动去大改 ChatView/SandboxCanvas（它们刚修完 P0/P1，回归风险高）
type VizPayload = { spec: VizSpec; source: string };
const listeners = new Set<(p: VizPayload) => void>();
export function publishViz(p: VizPayload) { listeners.forEach((f) => f(p)); }
export function subscribeViz(f: (p: VizPayload) => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
```

| 通道 | 触发点 | 实现 | 防呆 |
|---|---|---|---|
| A. 对话代码块 | `MessageActions.tsx` 对 ` ```viz `/` ```plotly ` 围栏或含 `Plotly.newPlot` 的代码块渲染"📊 在科研图表中打开"按钮 | 点击 → `parseVizSpec`（或 vizExtract）→ `publishViz` → App 切到 viz 视图 | 解析失败 toast 中文原因，**不切视图** |
| B. 沙箱产物 | `SandboxCanvas.tsx` 文件列表中 `.viz.json` 条目加"📊 在 Viz Studio 打开"按钮 | 读文件文本 → parse → publish → 切视图 | 只对 `.viz.json` 后缀显示按钮，别污染其他文件操作 |
| C. agent 直推（预留） | 未来网关 SSE 事件携带 spec | 订阅处同上 | 本期只留 `publishViz` 调用点注释，不实现 |

`VizStudioView` 挂载时 `subscribeViz`：收到 payload → 加入 spec 列表（顶部 tabs 可切换多张图）并选中渲染。列表持久化到 `localStorage('viz_specs')`（复用 `lib/storage.ts` 的防爆 save/load，**单张 spec 超 10MB 不入存储**）。

### 3.7 导出契约（300DPI 论文级）

`VizStudioView` 工具栏三按钮，全部基于当前内存 spec：

| 按钮 | 实现 | 防呆 |
|---|---|---|
| 导出 PNG (300 DPI) | `Plotly.toImage(gd, { format:'png', width: W, height: H, scale: 3.125 })` → dataURL → 触发下载 | **scale=3.125（=300/96），不要去猜物理像素**；W/H 取当前画布 CSS 尺寸 |
| 导出 SVG | 同上 `format:'svg'` | ⚠️ **3D（WebGL）图无法导出 SVG**：检测 spec.data 含 `surface/scatter3d/mesh3d` 时按钮置灰 + title 提示"3D 图请导出 PNG" |
| 复制图注 (caption) | `spec.meta.description` 复制到剪贴板 | 无 caption 时按钮隐藏 |

下载走浏览器 `a[download]`（现状已在用）；**Tauri 原生窗需实测**，若静默失败，改 `@tauri-apps/plugin-fs` + save dialog（与 P2 项 DT-P2-B5 是同一个修复点，届时 Viz 导出一并迁移）。

### 3.8 给 agent 的提示词约定（VizStudioView 空态页放"一键复制"）

用户粘贴到对话开头，即可让 antigravity 按约产出（这只是展示文本，不是代码）：

```
本会话中如需绘图，请遵守：
1. 在沙箱用 matplotlib/plotly 正常分析与绘图；
2. 完成后把图表的 Plotly data 与 layout 导出为 JSON，写入
   /workspace/figures/<英文小写命名>.viz.json，格式：
   {"version":1,"library":"plotly","data":[...],"layout":{...},
    "meta":{"title":"...","description":"论文图注..."}}
3. data 中的数组请降采样到 5 万点以内；
4. 在回复中列出你写入了哪些 .viz.json 文件。
```

### 3.9 分阶段实施与验收（M1→M4，顺序不可乱）

**M1 · 骨架与只读渲染**（先做，打通主链路）
- 任务：装依赖 → vizSpec.ts / plotly-dist.d.ts → PlotlyCanvas.tsx → VizStudioView.tsx（仅画布+空态）→ App.tsx 集成 → vizBus.ts + SandboxCanvas 通道 B。
- 验收：
  1. `npx tsc -b` 0 错误；`npm run build` 成功；
  2. 手工构造一个 `/tmp/demo.viz.json`（2D scatter + 3D surface 各一），经通道 B 或空态页"粘贴 spec 调试入口"载入：2D 正常显示、3D 可鼠标旋转；
  3. spec 列表 localStorage 持久化，重启 app 后仍在。
- 防呆：没有真实沙箱数据时，用调试入口验证，**不要为了测试去真的烧 antigravity 配额**。

**M2 · Inspector 属性面板**
- 任务：VizInspector.tsx 全部控件 + spec 单一事实源更新。
- 验收：拖线宽 slider 时图表流畅（rAF 节流生效，`Plotly.react/newPlot` 在拖动期间不被反复调用——可在组件内加临时计数 log 验证 restyle 次数 ≤ 帧数）；改标题/字体立即生效；2D 图不显示 3D 控件组。

**M3 · 导出**
- 任务：PNG 300DPI / SVG（2D）/ caption 复制 + 3D SVG 置灰。
- 验收：导出 PNG 用图片查看器核对像素宽度 = CSS 宽 × 3.125（±2%）；3D 图 SVG 按钮置灰且提示正确；Tauri 原生窗实测下载真实落盘（失败则记录到 DT-P2-B5 统一处理）。

**M4 · 对话联动 + 提示词约定**
- 任务：MessageActions 通道 A 按钮 + 空态页提示词一键复制 + HTML 提取兼容（vizExtract）。
- 验收：对话中粘贴一段 ` ```viz ` 围栏 JSON → 按钮出现 → 点击切视图并渲染；坏 JSON 只 toast 不切视图；旧 Plotly HTML 产物能提取渲染（提取失败回退 iframe 不崩页）。

### 3.10 Viz Studio 防呆清单（汇总，开工前打勾）

- [ ] 不 eval/执行任何 agent 代码，只解析 JSON
- [ ] spec >10MB 拒绝 + 中文提示（vizSpec.ts 守卫，UI 层不重复判断）
- [ ] Plotly 更新一律 `react/restyle/relayout`，禁止拖动期间 `newPlot`
- [ ] Inspector 输入一律 rAF 节流
- [ ] 卸载 `Plotly.purge`
- [ ] 3D 图禁用 SVG 导出（置灰而非报错）
- [ ] 联动只走 vizBus，不大改 ChatView/SandboxCanvas
- [ ] 下载在 Tauri 原生窗实测
- [ ] 新增依赖仅限 plotly.js-dist-min + @types/plotly.js

<!-- SECTION-4-P2-TASKS -->

---

## 4. 第二部分：P2 优化任务包

### 4.1 网关侧 GW-P2（按主题分组）

#### GW-P2-A · 连接与连接复用（影响性能，优先级最高）

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| GW-P2-A1 | transport 设 `MaxIdleConnsPerHost: 100`（现默认 2） | `handler.go` 新建 Handler 时 transport 配置 | 默认 2 导致高并发下上游连接剧烈 churn | `transport: &http.Transport{MaxIdleConnsPerHost: 100, ...}` | 并发 50 路 interactions 持续 30s，观察 `netstat -an \| grep 127.0.0.1` 的 connection 数稳态 |
| GW-P2-A2 | 下载路由复用全局 client | `handleFilesDownloadRoute` | 每请求新建 `&http.Client{Timeout: 120s}` → 每次 DNS+TLS 握手 | 抽一个 `var dlClient = &http.Client{Timeout: 120*time.Second, Transport: &http.Transport{MaxIdleConns: 50}}` | 重复下载同一 env 5 次，连续 TLS handshake = 1 |
| GW-P2-A3 | `context.Background()` → `r.Context()` | interactions 和 download 路由的 `context.WithTimeout(context.Background(), ...)` | 上游调用不随客户端断连取消（资源滞留） | `ctx := r.Context()` 并在 `serveHTTP` 前用 `context.WithTimeout(r.Context(), 300s)`（与现有 timeout 一致） | 断连后上游 300s 内自动取消；不依赖 client 主动断 |
| GW-P2-A4 | 并行搜索输家响应体泄漏 | `handleFilesDownloadRoute` 约 parallel search 循环 `default` 分支 | `resChan` 满时不消费，其他 goroutine 的 resp.Body 永不关闭 | default 分支加 `resp.Body.Close(); resChan <- result{resp: nil, acc: account}` 或让所有分支消费 channel | 对 `altURL` 超时的请求，`lsof -p <pid>` 不残留大量 CLOSE_WAIT fd |

#### GW-P2-B · 调度、冷却与配置（影响正确性和稳定性）

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| GW-P2-B1 | `acc.APIKey[:8]` 无长度保护（短 key → panic） | `handler.go` 第 674 行、`learnSessionBindings` 等 | APIKey 是 string，短于 8 时 panic | 抽辅助 `func keyPrefix(k string) string { if len(k) < 8 { return k }; return k[:8] }` 全局替换 | `go vet` 捕获不到，运行测试 `keyPrefix("x")` 不 panic |
| GW-P2-B2 | `DELETE /v1/sessions/{id}` 只清 scheduler，不清 proxy 三张 map（sessionEnvMap/sessionInteractionMap/snapshotCache 残留） | `handler.go` 约 143–150 行；新增 `sched.ResetSession` 不清 proxy | 旧会话绑定泄漏到新会话 | 在 proxy 暴露 `ResetSession(sessionID)` 方法：删 `sessionEnvMap`、`sessionInteractionMap`、`snapshotCache`；main.go 路由调用 `h.proxy.ResetSession(id)` | 删会话后，再新建同名 sessionId 走旧沙盒绑定 → 应被忽略 |
| GW-P2-B3 | 403 一律当配额冷却处理（含未开通 API 的 403） | `handler.go` 429/403/503 failover 条件及 chat 路径 | 权限类/未开通的 403 会误熔断健康 Key | 403 只有含 `quota|RESOURCE_EXHAUSTED|not enabled` 的 body 时走冷却，否则按普通 403 拒绝（不冷却、不重试） | 注入一个无 Gemini API 权限的 Key，403 不进入冷却池 |
| GW-P2-B4 | interactions 冷却 3 分钟 vs DefaultCooldownSec=600 不一致 | `handleInteractionsRoute` 633 行硬编码 `3*time.Minute` 与 `config.yaml` `default_cooldown_sec: 600` | 混乱 | interactions 统一用 `h.cfg.Scheduler.DefaultCooldownSec` | 改 config → 观察 logs 中的冷却时长一致 |
| GW-P2-B5 | 修复 `handleNativeGeminiProxy` 里 `delete(session_id)` 后再读 → 永远空，group 未删 | `handler.go` 关于 session_id 和 group 处理 | session 字段永不生效（死代码）；group 原样转发给 Google | 顺序调换：先取再删；同时 `delete(bodyJSON, "group")` | `session_id` 在转发 payload 中确实被丢弃（契约要求） |
| GW-P2-B6 | 清理无效配置项 `enable_prefix_locality` 和 `explicit_cache_threshold_tokens` | `cmd/server/main.go` 46/10 行 | 已配置但未接线，误导运维 | 1. 接入 `enable_prefix_locality`；2. 或在 config.yaml 旁 `# TODO:` 注释说明并保留；若接入则写一份简短 PRD | config 字段实际参与调度行为 |
| GW-P2-B7 | 治理 `weight`/`priority` 字段：让它们参与调度 | `pool.go` | pool 声称支持权重/优先级，但当前 RoundRobin 完全不用 | 在 `PickAccount` 加权重随机或优先级队列；若权重全零保持当前轮询 | 1000 次选择中高权重账号的命中比例 ≈ 权重/权重和 |
| GW-P2-B8 | 根下两个 `package main` 导致 `go build ./...` 失败 | `test_gateway_suite.go`、`stress_test_gateway.go` 根包各含 `func main()` | 用户/脚本误执行 `go build ./...` 崩溃 | 加上 `//go:build ignore` 编译约束或移入 `tools/` 子目录 | `go build ./...` 在根包报 `found packages proxy and main` 之前不再失败 |

#### GW-P2-C · 协议保真与数据真实（影响上游调用正确性）

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| GW-P2-C1 | `X-Gateway-Cached-Tokens` 在 `WriteHeader` 之后设置（永不生效） | `streamGeminiToOpenAI` 约 492 行后 | 承诺的头从未发给客户端 | `SetHeader` 必须在 `WriteHeader` 之前 → 提取 header 设置位置到 stream 写循环之前/同一顺序 | 抓包或 `resp.Header.Get('X-Gateway-Cached-Tokens')` 读取该头 |
| GW-P2-C2 | `formatGeminiToOpenAI` 只取第一个 part + 硬编码 finish_reason stop + 丢弃 functionCall/groundingMetadata/safety | `formatGeminiToOpenAI` | 响应丢失多 choice/完整 finish reason | 取 all parts 拼 content；`finish_reason` 用上游返回的真实值；functionCall/grounding 元数据打包进 `meta` 字段 | 含 tool_call 的响应能透传到客户端元数据 |
| GW-P2-C3 | 保留 `background` 字段（当前被无条件 delete） | `handleInteractionsRoute` nonStandardKeys 548 行 | 官方 interactions 支持异步 background 模式，被删除意味着长任务无法用官方异步 | 从 nonStandardKeys 移除 `"background"`（"longJob" 已不在里面，所以 background 已是合法字段）；同时保留 `store` 不删 | 客户端传 `{background:true, store:true}` 时不被网关剥离 |
| GW-P2-C4 | 保留 `model` 字段（当前被无条件 delete） | 同上 548 行 | 某些场景需要指定模型（Deep Research 的示例传非 antigravity 模型） | 从 nonStandardKeys 移除 `"model"` | 客户端传 `{"model":"gemini-3.1-flash-lite"}` 不被剥离 |
| GW-P2-C5 | OpenAI 兼容端 `Content` 强类型 `string` → 数组格式 `{type:"text"}` 被 silent 吞 | `handleOpenAIChatCompletions` 约 215–226 行 | 标准客户端发 content 数组时解包报错被 `_` 吞 → `openAIReq` 全零值请求上游 | 改用 `json.RawMessage` 分发；解包失败返回 400 | 客户端发 OpenAI 数组格式时得到明确的 400 而非静默发空请求 |
| GW-P2-C6 | 透传上游 hop-by-hop headers | `handleNativeGeminiProxy` 回包全量复制 resp.Header | 包含 `Transfer-Encoding/Connection` 等 hop-hop 头污染客户端 | 复制 resp.Header 前过滤 hop-by-hop 头名（`Connection`/`Keep-Alive`/`Proxy-Authenticate`/`Proxy-Authorization`/`TE`/`Trailers`/`Transfer-Encoding`/`Upgrade`） | 抓包响应无 hop-by-hop 头 |


#### GW-P2-D · 安全与运维（影响部署可信度）

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| GW-P2-D1 | `data/gateway.db` 文件权限 664（其他用户可读）+ 明文 Key 入库 | 现场勘查 | 多用户机器上其他用户可读出所有 API Key | `chmod 600 data/gateway.db` 启动代码里做；考虑加密存储（下一阶段） | `ls -l data/gateway.db` 权限 600 |
| GW-P2-D2 | 项目无 `.gitignore`，`gateway.db`、`build/`（16MB 二进制）、测试秘钥可能入库 | 现场勘查 | 凭据/敏感数据误提交 | 增加 `.gitignore`：`data/*.db*`、`build/`、`**/测试秘钥.txt` | `git status --ignored` 不含上述文件 |
| GW-P2-D3 | token 比较非恒定时间（时序侧信道） | `handler.go isTokenValid` 82–86 行 `token == t` | 攻击者通过响应时间差异逐字符猜 token | 换 `subtle.ConstantTimeCompare([]byte(token), []byte(t))` | `go vet` 可能不检查，手动验证 diff |
| GW-P2-D4 | 文档中硬编码真实 token 占位符 | `API_SPECIFICATION.md:26` 示例写 `sk-gemini-8f1c...` | 违反"真实密钥永不写入文档" | 替换为 `sk-gemini-xxxx...` 的脱敏占位 | grep `sk-gemini` 在文档只出现在占位示例，且已加 `<!-- 脱敏 -->` 注释 |
| GW-P2-D5 | CORS 全开 `*`（含 Expose `*`）→ admin 路径应收紧 | `handler.go ServeHTTP` 99–102 | admin API 加入鉴权后，CORS 暴露面仍可被恶意站点探测 | admin 路径的 CORS 不通 `*`（或 `Access-Control-Allow-Origin` 不设，仅限本地同源） | curl 不带 Origin 头请求 admin 不带 CORS 头 |
| GW-P2-D6 | 监听 `0.0.0.0:8090` 但日志打印 `127.0.0.1` | `main.go` 68/77 `serverAddr=fmt.Sprintf(":%d", cfg.Server.Port)` vs 日志 `127.0.0.1` | 掩盖真实暴露面，Docker 暴露时误导运维 | 改为监听地址日志化：`0.0.0.0:%d`（或从 OS 读取真实地址）—— 若仅监听 127.0.0.1 日志才写 127.0.0.1 | 日志显示 `0.0.0.0:8090`（或确为仅 127.0.0.1 绑定） |
| GW-P2-D7 | 优雅停机 5s vs interactions 上游 300s ctx，长请求被硬切 | `main.go` 89–95 shutdown timeout 5s | 活跃 interactions 子 goroutine 被 kill → 上游请求泄漏 | shutdown 超时延长到 300s + 信号量通知上游 cancel；MCP 子进程/scheduler cleaner/governor pruner 均参与 shutdown | 160s 长 interactions 关闭网关时优雅结束 |
| GW-P2-D8 | SQLite `SetMaxOpenConns(1)` 下热路径审计与 DB token 查库串行排队 + 无 busy_timeout | `db.go` 27 行 | 并发请求在 DB 层排队 → 延迟陡增 | `SetMaxOpenConns(4)` + `db.Exec("PRAGMA busy_timeout=5000")` 或在 init 时 set | 并发 20 路请求，p99 延迟 < 20ms |
| GW-P2-D9 | audit_logs/tasks 表无保留清理策略，无限增长 | `db.go` 建表无 TTL/retention | DB 无限膨胀 | 每个表加 `created_at` 字段 + 启动 goroutine 每小时 `DELETE FROM ... WHERE created_at < datetime('now','-30 days')` | 插 100 万条后 31 天自动消失 |
| GW-P2-D10 | admin 端点 `err.Error()` 含上游 URL/key 再次泄漏 | `admin.go:536,536,682` | 测试报错原样返回到 admin 列表页 | 统一走 `sanitizeUpstreamErr` 包装 | admin 端测试报错不含 URL/key |
| GW-P2-D11 | MCP sidecar `AutoRestart` 配置未实现、stdout/stderr 未接管 | `mcp/sidecar.go` | 子进程写满管道会阻塞；崩溃不重启；日志丢失 | 实现 `AutoRestart` + `io.Copy(os.Stderr, child.Stderr)` + `io.Copy(os.Stdout, child.Stdout)` + pipe 缓冲区增大 | subprocess crash 后 5s 内自动重启；stderr 打印到网关 log |

#### GW-P2-E · 死接线与缺失功能（功能完备性）

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| GW-P2-E1 | fallback 引擎 / hook 引擎 / MCP sidecar 注入 Handler 后零调用 | grep 确认 | config.example.yaml 声明了 `permissions`/`fallbacks`，完全不生效 | 接入：fallback 在池健康 Key 全灭时接管；hook 在每个请求前后执行校验 | `handleOpenAIChatCompletions` 和 `handleInteractionsRoute` 内调用 hookEngine |
| GW-P2-E2 | `taskMgr.CreateTask/UpdateTask` 无调用方 → /v1/tasks/{id} 永远 404 | handler.go 1275+ | 任务管理不可用 | 实现 `/v1/tasks` POST（创建）、GET（列表）、GET/{id}（详情）、PATCH/{id}；SSE 事件驱动 `task.completed`/`task.failed` | 客户端发起任务创建后，SSE 能收到 step 事件 |
| GW-P2-E3 | `explicit_cache_threshold_tokens` 配置从未被读取 | `config.go` 34 行 | dead config | 接入：在 interactions/chat 处理中检查 body 静态 prompt 部分 > threshold 时自动创建 `cachedContents` 引用 | 相同 prompt 第二次请求命中缓存，响应头含 `X-Gateway-Cached-Tokens` 非零 |
| GW-P2-E4 | `/v1beta/models` 不代理官方列表，只回 admin 静态缓存；DB 缓存从未回读 | `handleModelsRoute` | 缓存从未持久化到 DB，每次重启从静态 12 模型开始 | 启动时先读 DB 缓存；命中且 <5min 旧 → 返回；否则上游取并写 DB 缓存 | 重启网关后模型列表不变（命中 DB 缓存）→ 首次缓存后 5min 内改用缓存 |
| GW-P2-E5 | 上传不支持续传语义（无 offset 查询/resume） | `handleFilesUploadRoute` 1479 行 `X-Goog-Upload-Command: upload, finalize` | 断网后必须全部重来 | 解析 `X-Goog-Upload-Offset` header，支持 `upload` 分块 command | 模拟断上传续传能继续 |
| GW-P2-E6 | 上传失败（429 等）不冷却、不重试、不记录 | upload route 末尾 | 与网关整体 429 策略不一致 | 429 → `h.pool.MarkCooldown(accID, ...)` + error 计数 | 上传 429 后同一 Key 进入冷却 |
| GW-P2-E7 | memory-agent governor 是全局单点 12s（跨所有用户/会话互相串扰） | `scheduler.go` 约 66–75 行 | 一键任务限速影响所有用户 | 改为 per-account 或 per-session token bucket | 两个不同 session 的长任务各限速不互相阻塞 |
| GW-P2-E8 | 网关日志行上游可控名称 → 日志注入和刷屏 | `tar purification` 逐条目打 `header.Name` 日志，可含 `/dev/null` 等异常路径 | 日志被污染 + 刷屏 | `sanitizeForLog(header.Name)` 过滤非打印字符；限流（同一个 env 每秒最多 1 条） | 日志无异常路径 + 无刷屏 |

### 4.2 桌面端 DT-P2（按主题分组）

#### DT-P2-A · 对话体验（高优先级，影响可用手感）

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| DT-P2-A1 | 模型选择器显示值与实际请求模型不符 | `App.tsx` 326–330 | session.agent 不在目录时 select 显示第一项但请求仍用旧模型 | value 兜底同步回写 session：`if (!findModel(value)) setSession(s => ({...s, agent: firstAgentId}))` | 选择不存在的模型后 session.agent 自动切为第一个 |
| DT-P2-A2 | embedding 模型可选中后直接拿来聊天 | `App.tsx` 148–156 + ChatView chat 分支 | embedding 模型发到 chat 路径会被网关拒绝，无任何提示 | chat 视图里 embedding/web kind 模型置灰 + tooltip "嵌入模型不支持对话" | 试图选 embedding 模型弹 toast 不发请求 |
| DT-P2-A3 | 会话标题永远是 `会话 HH:MM:SS`，无删除/重命名 | `App.tsx` 192–207 `ensureSessionListed` | 20 次实验后有 20 个同名会话无法区分 | `onActivity` 首次标题用前 15 字符；右键/长按菜单给"重命名""删除" | 20 会话列表里能按标题区分且支持删除 |
| DT-P2-A4 | 「清空本会话」后画布残留旧 env 文件列表 | `ChatView.tsx` 445–466 清空逻辑未通知 SandboxCanvas；envId 变 null 时画布只改提示不清 entries | 残留 | 清空时调用画布 `resetCanvas()` 或传 envId=null 触发清空 | 清空会话后画布文件列表置空 |
| DT-P2-A5 | 空会话引导偏工程师口吻 | `ChatView.tsx` 528–542 | 对终端用户说"Key 在服务端"等无意义 | 改为"先配置网关 Token，然后发第一条消息开始探索" | 新用户首次打开看到引导而非调试信息 |
| DT-P2-A6 | 消息区 msgs 无上限，500+ 气泡后渲染明显变慢 | `ChatView.tsx` `msg-list` | DOM 全量渲染无虚拟化 | 虚拟化：窗口外气泡 `display:none` 或用 `IntersectionObserver` lazy-mount；上限 200+ 仅展示前 N（"加载更早 200 条") | 300 条消息 DOM 节点数稳定 < 40 |
| DT-P2-A7 | 800ms 轮询 localStorage 同步 mode | `ChatView.tsx` 194–205 | 800ms 轮询应用自身 state 无意义；且 800ms 窗口内 toggle 高亮和发送路径语义分裂 | 移除轮询，mode 改用单一数据源（App state/context） | 移除 setInterval 后内存/CPU 下降且 mode 切换即时生效 |
| DT-P2-A8 | 巨型组件 ChatView 拆钩子 | `ChatView.tsx` 809 行巨型组件 | 难以维护和单测 | 拆为 `useChatAttachments` / `useAgentSession` 自定义 hooks | 组件函数体 < 200 行；每个 hook 在独立文件中 |
| DT-P2-A9 | `looksLikeLongAgentJob` 是测试代码残留进生产逻辑 | `api/interactions.ts:67-82` | 决定轮询参数的硬编码字符串是测试 fixture，不该出现在生产 | 移入测试目录或改为配置常量 | 该函数内不再出现 hardcoded test strings |

#### DT-P2-B · 产物与画布体验（与 Viz Studio 并行）

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| DT-P2-B1 | 「下载产物」循环触发 N 个下载被浏览器拦截 | `SandboxCanvas.tsx` 296–311 | for 循环中逐个 `window.open` 下载触发浏览器拦截 | 前端内存打 zip 单次下载（引入 fflate 轻压，或直接 tar 流式下载——用 canvas/Worker 做） | 点击后仅 1 个下载弹出 |
| DT-P2-B2 | `downloadTar` 文件名读到 stale state | `SandboxCanvas.tsx` 285–294 | sync 后 `name=tarName` 仍是旧值 | 用 sync 返回的 filename | 下载的文件名匹配 tar 实际命名 |
| DT-P2-B3 | 大图片双重预览 + 主线程逐字节 btoa | `SandboxCanvas.tsx` 118–137 | 5MB PNG 的 `.btoa` 字符拼接拖主线程；`previewBase64` 与 `previewUrl` 同时算 | 删 base64 路径，统一 blob 方案 | 大图滚动不卡 |
| DT-P2-B4 | data: URL iframe 长度无守卫 | SandboxCanvas iframe 渲染 | WebKit 系 data URL 超 2MB 静默加载失败，出现空白 iframe | `previewBase64Url > 5MB` 时只展示"文件过大，下载后查看"提示 | 超限 iframe 区域显示降级提示而非空白 |
| DT-P2-B5 | 快照大文件下载无进度条（300s 等待） | `SandboxCanvas.tsx` 218–222 文案 "1KB 极速过滤" 与实际等待不符，且 `environments.ts` mode:'full' 死参数 | 加进度条；删死参数 | 下载期间 show progress%；删 unused `mode:'full'` 分支 | 真实 10MB tar 下载有进度条显示 |

#### DT-P2-C · 任务与审批

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| DT-P2-C1 | 审批无联动 | `TasksView.tsx` 85；`ApprovalsView.tsx` 31–33 | 任务收到 `task.approval_required` 只改状态字，不跳转/不提醒 | toast 强提醒 + 审批页 5s 轮询；跳转按钮 | 发起高风险任务后审批页 toast 提示 |
| DT-P2-C2 | 长任务 artifact 下载文件名无扩展名 | `TasksView.tsx` 202 | `artifact-${id.slice(0,8)}` 列表里明明展示了实际 filename | 用 `a.filename` 中的扩展名 | 下载文件名保留原始 `.png/.html/.csv` |
| DT-P2-C3 | SSE 断线即哑（`lastEventId` 支持了但从没被用到；日志丢弃 event id） | `sse.ts` 13–89 | 网络抖动后永久停更 | onError 后按 lastEventId 指数退避重连（≤N 次） | 模拟断网 30s 后自动恢复推送，不需手动刷新 |
| DT-P2-C4 | `lookingLikeLongAgentJob` 是测试残留 | interactions.ts 67–82 | 决定轮询参数的硬编码字符串是 test fixture | 移至测试目录或转为配置 | 不再有 hardcoded test strings 混入生产代码 |
| DT-P2-C5 | `TasksView` 高风险任务创建后不订阅 SSE 也无后续 | `TasksView.tsx` 178–179 | `waiting_approval` 只 toast，批准后进展无人盯 | toast 后自动订阅；批准按钮点完后自动续订阅 | 批准后界面自动开始接收任务进度更新 |

#### DT-P2-D · 工程化（不影响线上功能，但降低维护成本）

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| DT-P2-D1 | tar 解析不支持 PAX/GNU longname | `lib/tar.ts:47-104` | typeflag `L/x/g` 条目名丢弃；文件名 >100 字节截断 | 遇 `L` 读定长数据块作下一条目名；遇 `x` 解析 pax 扩展记录 | 长文件名 >100 字节完整保留 |
| DT-P2-D2 | 轮询错误无退避 | `interactions.ts:314-315` | 连续 500 时 4s 一次打到超时 | 连续错误计数 + 指数退避上限熔断 | 连续 500 后退避到 32s 停 |
| DT-P2-D3 | 大于 200 轮消息区 DOM 全量渲染无虚拟化 | ChatView msg-list | 长会话滚动/渲染明显变慢 | 虚拟化：window 外气泡 `display:none` 或用 `IntersectionObserver` lazy-mount | 300 条消息首屏渲染 < 50ms |
| DT-P2-D4 | `hydrated` ref 写了不用 | `ChatView.tsx` 90 行 `hydrated.current = true` 之后即弃 | 冗余代码 | 删除 unused ref | tsc 不再报 `unused` |
| DT-P2-D5 | logger 每条 `fetch('/__debug_log')` 在生产环境 100% 失败 + 无级别开关 | `lib/logger.ts:76-89`；LogsView.tsx 3s 轮询在 display:none 时照跑 | 浪费 + 浪费网络 | logger 生产模式静默 + 后台视图可见时才轮询 | 生产环境 logger fetch 0 调用 |
| DT-P2-D6 | `src/assets/` 中 react.svg 等三个 svg 零引用 | 零 | 死代码 | 删除或移入 `_archive/` | 打包体积减少约 3KB |
| DT-P2-D7 | `messageActions.tsx` 内联 HTML 模板 271 行巨型函数，`tableAlign` 类型安全破洞 | 重构 `MessageActions.tsx` 使用 JSX 替代 innerHTML 模板 | 代码审查困难 | 拆为 `MessageActions.tsx` JSX 纯组件形式 | 文件 < 150 行 |
| DT-P2-D8 | hardcoded 默认值：`gemini-3.1-flash-lite`、`proj_default`、FALLBACK 列表 | interactions.ts:374、stores/session.ts:27、stores/models.ts:13-39 | 与网关目录漂移风险 | 提取到 `lib/constants.ts` 集中管理，网关同步更新 | 网关列表变更后只需改一处常数 |
| DT-P2-D9 | 硬编码字符串（"Key 在服务端"等）做 i18n | 字符串散落 | 无国际化路径 | 提取至 `common/i18n/locales/zh-CN.json` 复用项目已有 i18n 基础设施 | 文本变更只需改 JSON |
| DT-P2-D10 | `SettingsView.tsx` 104–113 `probeEmbeddings` 未先 probe providers 时 `model: undefined` | SettingsView.tsx | model undefined 发到网关导致 400 | 前置校验：必须先完成模型探测再允许执行 | 探测未完成时按钮 disabled |
| DT-P2-D11 | `md` 图注目录只能存 md 图注，无图片预览 | `lib/workspace.ts` | 无二进制支持 | 预览缩略图显示；`workspace.ts` 记录二进制占位 stub | figures 目录内图片文件可列表浏览 |
| DT-P2-D12 | workspace editor 切换即丢草稿，无 dirty 确认 | `WorkspaceView.tsx` 118–123 | 用户丢失未保存内容 | dirty 检测 + `beforeunload` 拦截；目录/文件切换弹确认 | 未保存切换时弹窗确认 |

#### DT-P2-E · 安全与离线体验

| ID | 任务 | 位置 | 问题 | 修法 | 验收 |
|---|---|---|---|---|---|
| DT-P2-E1 | `tauri.conf.json` 的 `csp: null` + DOMPurify ADD_TAGS 允许 `<iframe>/<style>` 标签 | `tauri.conf.json:24`、`markdown.ts:237` | 模型输出可嵌入外域 iframe / CSS 伪装 | 至少设 `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'`；DOMPurify 仅 whitelist `iframe`（带 sandbox 属性） | 安全扫描工具检测到的注入维度降至 iframe 隔离 |
| DT-P2-E2 | CDN 依赖离线即破相 | `index.html:8-21` bootstrap-icons + 双 Google Fonts | 桌面 Tauri 打包后断网无图标/字体 | npm 安装 `bootstrap-icons` 本地引入；字体只保留一份或本地产出 | 断网后图标仍渲染 |
| DT-P2-E3 | `lib.rs` `app_info` 命令前端从未调用（死 IPC） | `src-tauri/src/lib.rs` | 死 IPC 占用命令注册表 | 删除或加 `#[tauri::command]` 激活标注 | tauri 侧无死命令 |
| DT-P2-E4 | `environments.ts` `mode:'full'` 选项前端永不暴露（死参数） | `api/environments.ts` + `SandboxCanvas.tsx mode:'full'` 分支 | 死参数 | 删除前端未用的分支，保留后端支持 | 切分支代码消失 |
| DT-P2-E5 | `envIdInput` 等输入框无 placeholder/i18n | TasksView | 用户体验瑕疵 | 补 placeholder 文本 | UI 符合设计系统规范 |
| DT-P2-E6 | 600 行巨型 `MessageActions.tsx` 含 271 行 HTML 模板 | `components/MessageActions.tsx` | 代码审查困难 | `innerHTML` 模板 → JSX 纯组件 | 文件 < 200 行 |

---

## 5. 全局防呆与验收

### 5.1 修改前后必跑的验证命令

| 改动 | 命令 | 期望 |
|---|---|---|
| 网关 Go 变更 | `cd /home/chenmo/桌面/gateway/gemini-enhanced-gateway && gofmt -l internal cmd` | 空输出 |
| | `go build ./cmd/server && go build ./internal/...` | 0 错误 |
| | `go vet ./cmd/... ./internal/...` | 0 error |
| | `./build/gemini-enhanced-gateway /tmp/gw-p0-test.yaml` 启动后 `curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:18090/health` | 200 |
| 桌面端 TS 变更 | `cd "/home/chenmo/桌面/Antigravity  Research Workstation/antigravity getway/apps/desktop" && npx tsc -b` | EXIT 0 |
| 全量回归 | `git diff --stat` | 只有预期文件 |

### 5.2 禁止事项（反模式红线，违反即回退）

1. **禁止在任何 URL 中拼接 `?key=`**——所有上游请求只走 `x-goog-api-key` 请求头。
2. **禁止把文件内容 base64 内联进 interaction `input` 字符串**——非文本文件走 `environment.sources`，image 走结构化 part。
3. **禁止在未鉴权的端点返回明文 API Key**——任何账户序列化必须过 `maskSecret`。
4. **禁止 `allow-same-origin` 出现在不受信 HTML 的 iframe**——`sandbox="allow-scripts"` 是底线。
5. **禁止 `window.open + document.write`**——全屏预览用应用内模态 iframe。
6. **禁止新增重型依赖**（除 plotly-js-dist-min + @types/plotly.js 外，npm install 须经确认）。
7. **禁止改动未在本文档范围内的核心逻辑**——`handleInteractionsRoute` 的核心交互协议、`isTokenValid` 的认证逻辑、`isPurifiedArtifact` 的清洗规则，修改前必须与文档作者确认。
8. **禁止顺手重构**——发现文档外的新 bug，记录在"实施备忘"区，不要顺手改。

### 5.3 常见坑（从本次审查实战中总结的新手陷阱）

- 路径含空格和拼写错误 `getway`——任何脚本都要 `".../antigravity getway/..."` 加引号。
- `go build ./...` 在网关根包失败（test_gateway_suite.go + stress_test_gateway.go）——必须 `go build ./cmd/server ./internal/...`。
- 真实 Key 出现在 `API_SPECIFICATION.md` 和 `测试秘钥.txt`——不要把它们当作示例粘贴到 PR 中。
- `tokens:[]` 在当前 config.yaml 中是故意空（DB token 才是真实源）——不是忘记填写。
- antigravity 模型只支持 text+image 模态——传 zip/pdf 会打爆 TPM 或失败。
- 沙盒生命周期 7 天（不是 24h/55d，那些是 interaction 记录留存期）。
- Deep Research 支持 `file_search` 和 PDF `document` 输入，但 Antigravity 不支持——网关不能一刀切剥离。
- Governor TPM 分钟窗口在跨分钟边界时可能短暂超限后回落——这是正常滑动窗口行为，不是 Bug。

### 5.4 实施备忘

在此记录实施过程中发现的文档外的新问题，**不要顺手修复**，写完一条就停下来继续任务包。

（此处留空给接手人记录）

---

> **文档结束**。实施顺序建议：Viz Studio M1→M4 为第一主线并行，P2 从 GW-P2-A（性能）和 DT-P2-A（体验）开始。每次实现一个 ID 都跑对应验收命令。
