# Antigravity Gateway

自托管学术研究 AI 控制网关 + 桌面调试台。

> **开发权威（SSOT）：** [`开发契约/`](./开发契约/README.md)  
> **进度交接：** [`docs/handoff/交接进度表.md`](./docs/handoff/交接进度表.md)  
> 控制面：Cloudflare Workers + Hono · 计算面：Gemini Managed Agents · 存储：D1 + R2

## 快速开始

```bash
npm install
cp .dev.vars.example .dev.vars   # 填入本地 Secrets（勿提交）
npm run db:migrate:local
npm run dev                      # http://127.0.0.1:8787
curl http://127.0.0.1:8787/health
```

## 桌面调试台

```bash
npm run desktop:install
npm run desktop:dev              # 浏览器 http://localhost:1420
# 或
npm run desktop:tauri            # Tauri 原生窗口
```

设置页填写 Gateway Token 与 Base URL（生产 `https://aschenmo.dpdns.org`）。详见 [`apps/desktop/README.md`](./apps/desktop/README.md)。

## 部署

```bash
export CLOUDFLARE_API_TOKEN=...
export CLOUDFLARE_ACCOUNT_ID=33efb156aacef3660ce5159413222156
./scripts/deploy-worker.sh
```

生产域名：`https://aschenmo.dpdns.org`

## 核心路径

| 路径 | 说明 |
|---|---|
| `GET /health` | 探活（无鉴权） |
| `POST /v1beta/interactions` | Interactions 有状态代理（线路 B） |
| `POST /v1/chat/completions` | OpenAI 兼容；**优先 New API**（线路 A） |
| `POST /v1/embeddings` | 嵌入向量；需 New API 渠道含 embedding 模型 |
| `GET /v1/providers` | 诊断：New API / embeddings 是否配置 |
| `POST /api/v1/tasks` | 长任务（Deep Research / agent_run / 归档） |
| `GET /api/v1/tasks/:id/events` | 任务 SSE |
| `POST /api/v1/artifacts/presign-upload` | R2 上传 |
| `POST /api/v1/approvals/:id/decide` | 审批 |

**Secrets（Workers / `.dev.vars`）：** `NEW_API_BASE_URL`、`NEW_API_TOKEN`、`NEW_API_DEFAULT_MODEL`、`NEW_API_EMBEDDING_MODEL`  
**冒烟：** `GATEWAY_TOKEN=… ./scripts/smoke-deep-research.sh agent_run`

客户端只持有 `GATEWAY_TOKEN` 与 `X-Session-Id`，**不持有** Gemini / R2 长期密钥。

## 仓库结构

```
├── 开发契约/          # SSOT
├── docs/
│   ├── handoff/       # 交接进度
│   ├── archive/       # 历史报告
│   └── assets/
├── src/               # Workers 网关
├── apps/desktop/      # Tauri + React 调试台
├── migrations/        # D1
├── reference/         # 官方参考
└── tests/
```

## 开发阶段

见 [开发契约/06-分阶段实现与验收.md](./开发契约/06-分阶段实现与验收.md) 与 [交接进度表](./docs/handoff/交接进度表.md)。
