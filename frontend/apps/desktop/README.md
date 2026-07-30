# Antigravity Desktop（调试台）

布局参考 `reference/official/index.html`：暖色侧栏 + 主区对话。

**只持有 Gateway Token / Session-Id，不持有 Gemini / R2 密钥。**

## 本地打开（请用这个调试）

```bash
cd apps/desktop
npm install
npm run dev
```

浏览器打开：**http://localhost:1420**

### 首次设置

1. 左侧「设置」
2. Base URL：`https://aschenmo.dpdns.org`（或本地 `http://127.0.0.1:8787`）
3. Token：`GATEWAY_TOKEN`（生产部署值，例如 `sk-chenmo-antigravity-gateway`）
4. 「探测 /health」→「保存」

## 功能

| 侧栏 | 说明 |
|---|---|
| 智能对话 | Interactions 有状态 / Chat 无状态 |
| 长任务 | 创建 task + SSE |
| 审批 | pending approve/reject |
| 上传 | R2 经网关 |
| 调试日志 | 内存 + 落盘，供排查 |
| 设置 | baseURL / token / session |

## 日志（给你和 Agent 后台看）

| 位置 | 说明 |
|---|---|
| UI「调试日志」 | 实时过滤查看 |
| `apps/desktop/debug.log` | Vite 开发服务器落盘（NDJSON 行） |
| `apps/desktop/.debug/YYYY-MM-DD.ndjson` | 按日归档 |
| `GET http://localhost:1420/__debug_log` | 拉最近 200 条 |
| `POST /__debug_log` | 前端自动上报 |

Token 等敏感字段会脱敏。调试时若出错，把 `debug.log` 路径告诉 Agent 即可读取。

## Tauri 原生窗（可选）

```bash
npm run tauri:dev
```

首次会编译 Rust，需几分钟。日常调试优先用浏览器。
