# 📘 Gemini Enhanced Gateway - 桌面客户端 API 标准与集成规范

> **版本**: 1.0.0-enhanced
> **基础 Base URL**: `http://localhost:8090` (本地调试) 或 `http://<VM-IP>:8090` (远程部署)
> **认证方式**: HTTP Header `Authorization: Bearer <GATEWAY_TOKEN>`
> **设计模式**: 100% 标准 OpenAI / Gemini 格式，支持“主支对话 + 侧支秘书”异步极速架构

---

## 目录

1. [通用鉴权与 HTTP 响应头](#1-通用鉴权与-http-响应头)
2. [OpenAI 兼容对话接口 (`POST /v1/chat/completions`)](#2-openai-兼容对话接口-post-v1chatcompletions)
3. [会话锁生命周期重置端点 (`DELETE /v1/sessions/{session_id}`)](#3-会话锁生命周期重置端点-delete-v1sessionssession_id)
4. [侧支秘书顾问与搜索接地调用规范](#4-侧支秘书顾问与搜索接地调用规范)
5. [原生 Gemini 纯血穿透接口 (`POST /v1beta/models/...`)](#5-原生-gemini-纯血穿透接口-post-v1betamodels)
6. [数据看板与管理 API](#6-数据看板与管理-api)

---

## 1. 通用鉴权与 HTTP 响应头

所有发往网关的请求需携带以下鉴权头：

```http
Authorization: Bearer sk-gemini-xxxx
```

### 🏷️ 网关透明响应头 (Response Transparency Headers)

网关会在代理返回结果中包含以下调试与状态响应头，桌面客户端前端可读取并展示：

| HTTP 响应头                  | 类型    | 示例值                 | 说明                                                                    |
| :--------------------------- | :------ | :--------------------- | :---------------------------------------------------------------------- |
| `X-Gateway-Session-ID`     | String  | `sess_20260725_1001` | 当前请求绑定的会话 ID                                                   |
| `X-Gateway-Account-ID`     | String  | `17849722031451`     | 实际处理该请求的物理 Key 渠道 ID                                        |
| `X-Gateway-Cached-Tokens`  | Integer | `32733`              | **本次请求触发谷歌 KV Cache 节省的 Token 数量** (大屏/小徽章提示) |
| `X-Gateway-Grounding-Used` | Boolean | `true`               | 是否调用了 Google Search 谷歌实时搜索接地                               |

---

## 2. OpenAI 兼容对话接口 (`POST /v1/chat/completions`)

提供标准 OpenAI 格式输入输出，支持长上下文锁与搜索接地。

### 请求 Header

```http
Content-Type: application/json
Authorization: Bearer <GATEWAY_TOKEN>
X-Session-Id: sess_20260725_1001 (可选，推荐)
```

### 请求 Body 字段 (JSON)

```json
{
  "model": "gemini-2.5-flash-lite",
  "messages": [
    { "role": "system", "content": "你是一个资深的程序员小助手" },
    { "role": "user", "content": "hello，请帮我分析代码" }
  ],
  "stream": false,
  "session_id": "sess_20260725_1001",
  "enable_grounding": true
}
```

#### 扩展字段说明

- `session_id` (String): **主支会话亲和锁**。传相同 ID 可锁定在同一个 Key，享受谷歌原生 **KV Cache 前缀缓存**（节省 60%+ 费率与时间）。
- `enable_grounding` (Boolean): 设置为 `true` 自动注入 **Google Search Grounding 实时联网搜索**（利用 2.5 免费层级 1500 次/天权限）。

---

## 3. 会话锁生命周期重置端点 (`DELETE /v1/sessions/{session_id}`)

当桌面端点击 **「新建对话」** 或 **「清空历史」** 按钮时调用，网关将毫秒级释放该 `session_id` 的 Key 绑定。

```http
DELETE /v1/sessions/sess_20260725_1001
Authorization: Bearer <GATEWAY_TOKEN>
```

### 响应示例 (JSON)

```json
{
  "status": "ok",
  "message": "session lock reset successfully"
}
```

---

## 4. 侧支秘书顾问与搜索接地调用规范

### 侧支秘书提炼简报 (Side-Branch Advisor Request)

桌面端在后台静默发起异步单发请求（**专职使用 `gemini-2.5-flash-lite` 且默认开启 `enable_grounding: true`**）：

- **不设字数硬编码**：由模型根据对话复杂度自行决策输出字数（可达数千字）。
- **自我反思与强制搜索**：强制要求模型自我反思摘要是否符合用户预期，并自动执行联网检索补全最新开源库。

```json
POST /v1/chat/completions
{
  "model": "gemini-2.5-flash-lite",
  "enable_grounding": true,
  "messages": [
    {
      "role": "system",
      "content": "你是一位高级顾问秘书。请阅读全量对话历史，执行自我反思与最新资料检索：\n1. 从第一性原理推断用户的终极目标与核心需求；\n2. 总结当前关键进展、技术约束与代码规范；\n3. 评估是否存在死循环或技术瓶颈，使用联网搜索检索最新开源库与方案补充；\n4. 生成结构化简报（长度由你根据复杂程度自行决策，不强行压缩）。"
    },
    {
      "role": "user",
      "content": "[本地 JSON 完整历史文本...]"
    }
  ]
}
```

---

## 5. 原生 Gemini 纯血穿透接口 (`POST /v1beta/models/...`)

用于需要 100% 保持谷歌 Gemini 原生多模态或结构化 JSON 输出的场景。

```http
POST /v1beta/models/gemini-2.5-flash-lite:generateContent
Content-Type: application/json
Authorization: Bearer <GATEWAY_TOKEN>
X-Session-Id: sess_20260725_1001

{
  "contents": [
    {
      "role": "user",
      "parts": [{ "text": "Describe this code" }]
    }
  ]
}
```

---

## 6. 数据看板与管理 API

- `GET /api/admin/analytics`: 获取总请求数、提示词/生成/前缀缓存 Tokens 统计及图表数据集。
- `GET /api/admin/accounts`: 获取账号池 13 个 Key 的实时健康状态、延迟与冷却剩余时间。
- `GET /api/admin/governor/status`: 获取速率守护引擎 (Governor) 各模型的实时滑动窗口配额与按 Key 扣减柱状图。
- `POST /api/admin/models/fetch-official`: 一键同步谷歌官方最新模型名列表。
