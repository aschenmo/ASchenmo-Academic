# 02 — 官方 API 硬约束

> 来源：`reference/official/agents API/` 与三份审查报告交叉提取。  
> **违反下列约束会导致 400 / 数据丢失 / 费用失控。** 所有上游调用必须经 `GeminiInteractionsAdapter` 统一处理。

---

## 1. 双 API 体系（最高优先级）

| 体系 | 端点族 | 状态模型 | 网关路径 | 用途 |
|---|---|---|---|---|
| **Interactions API** | `interactions.create/get/cancel` 等 | 有状态：`previous_interaction_id` + `environment_id` | `/v1beta/interactions` | Antigravity、Deep Research、沙盒 |
| **generateContent** | 标准 Gemini 生成 | 无状态 `contents[]` | `/v1/chat/completions`（兼容层） | 普通对话、摘要、可走 AI Gateway |

**禁止：**

- 把 OpenAI 的完整 `messages[]` 历史硬塞进 Interactions 而不维护 Session。  
- 把 Interactions 的 `steps[]` 当成 OpenAI `choices[]` 直接返回而不适配。  
- 让 AI Gateway 缓存带用户数据的 Interactions 请求（默认直连）。

---

## 2. Interactions 参数硬约束

| 约束 | 详情 | 网关必须做 |
|---|---|---|
| **禁止生成参数** | `temperature`, `top_p`, `top_k`, `stop_sequences`, `max_output_tokens` → **400** | 转发前 **剥离**；OpenAI 兼容层若映射到 Interactions 亦须剥离 |
| **禁止结构化输出** | `response_schema` 不适用于 Antigravity Agent | 勿转发；改用 prompt 约束 |
| **函数调用有状态** | 必须 `previous_interaction_id`，不支持无状态重建历史 | Session 表维护 latest interaction |
| **background 强制 store** | `background=true` 时 `store` 必须为 true（默认即可） | 禁止把 `store` 设为 `false` |
| **MCP name** | 必须匹配 `^[a-z0-9_-]+$` | 注册前强制小写校验，否则本地 422 |
| **多模态** | 仅 `text` + `image`（base64 inline）；无 audio/video/document（Antigravity） | 拒绝不支持 MIME 或降级说明 |
| **上下文压缩** | ~135k tokens 自动 Context Compaction | 长对话可能丢细节；关键状态靠文件/R2 |
| **不可用工具** | `file_search`, `computer_use`, `google_maps`（文档时点） | 勿在 Antigravity 上启用 |

**版本锁定建议：**

```text
Api-Revision: 2026-05-20   # 或官方当前文档标明的 revision
```

适配器内常量：

```typescript
export const API_REVISION = '2026-05-20';
export const AGENT_ANTIGRAVITY = 'antigravity-preview-05-2026';
export const AGENT_DEEP_RESEARCH = 'deep-research-preview-04-2026';
export const AGENT_DEEP_RESEARCH_MAX = 'deep-research-max-preview-04-2026';
```

---

## 3. Environment（沙盒）约束

| 约束 | 详情 | 网关必须做 |
|---|---|---|
| **生命周期** | 7 天无活动永久删除 | 任务完成 **立即** 归档 R2；勿依赖沙盒长期存放 |
| **VM 停机** | 短时间不活动会快照停止 | 恢复有冷启动；前端提示可接受延迟 |
| **Sources 大小** | Git ≤ 500MB；GCS ≤ 2GB；Inline ≤ 1MB/文件 且总计 ≤ 2MB | 超限拒绝并提示走 R2/Git |
| **Target 路径** | **禁止** `target="/"` | 强制子目录如 `/workspace/data` |
| **网络** | 默认无限制出站 | 敏感场景配置 `network.allowlist`；凭据用 transform 注入，**不进沙盒可见环境** |
| **资源** | 4 CPU + 16GB RAM（预览期文档） | 超重任务拆分或本地 Runner |
| **预装** | Python 3.12, Node 22, pandas/numpy/requests 等 | 优先用预装；额外包需安装步骤并考虑时间 |

**文件下载（归档）：**

```http
GET /v1beta/files/environment-{env_id}:download?alt=media
```

成功后写入 R2：`archives/{taskId}/sandbox-{timestamp}.tar`。

---

## 4. Agent 能力矩阵

| Agent | Model / Agent ID | 能力摘要 | 执行模式 | 特殊参数 |
|---|---|---|---|---|
| Antigravity | `antigravity-preview-05-2026` | 代码执行、文件、Web 搜索、MCP、FC | 同步 / 流式 / 后台 | `environment`, `system_instruction`, `tools` |
| Deep Research | `deep-research-preview-04-2026` | 多步搜索、规划、可视化、文档理解 | **仅后台** | `agent_config.collaborative_planning`, `visualization` |
| Deep Research Max | `deep-research-max-preview-04-2026` | 更深研究 | **仅后台** | 同上 |
| Custom Agent | 用户定义 | 继承 Antigravity | 同 Antigravity | `base_agent`, `base_environment` |

**实现规则：**

- 路由到 Deep Research 时：**强制** `background=true`，走 Workflow 轮询，**不要**在 HTTP 请求里同步死等。  
- Antigravity 短对话可用同步/SSE；长代码任务建议 background + task API。

---

## 5. 定价与预算（设计约束）

| 任务类型 | 量级（典型） | 粗成本量级 |
|---|---|---|
| 研究/合成 | 100k–500k in | ~$0.30–$1 |
| 文档生成 | 100k–500k in | ~$0.30–$1.30 |
| 数据分析 | 300k–3M | ~$0.70–$3.25 |
| Deep Research | ~250k in（缓存 50–70%） | ~$1–$3 |
| Deep Research Max | ~900k in | ~$3–$7 |
| 复杂 Agentic | 可达 3–5M | 最高约 ~$5/次 |

> 预览期环境计算（CPU/内存）文档称免费；**token 费用真实**。  
> 网关应支持 **Spend Limiting**（按 task/day/tenant），不能只靠 RPM。

---

## 6. 凭据注入（官方安全模式）

官方强调：通过 `network.allowlist.transform` 注入的 Header **永不暴露在沙盒内部进程可见环境**。

网关约定：

1. 长期密钥只在 Workers Secrets。  
2. 若用户需 GitHub 私有源：客户端可临时传 token（HTTPS）→ 网关注入 allowlist transform → **不落 D1/日志/KV 明文长期存储**。  
3. 禁止把密钥写进 `system_instruction` 或源码文件挂进沙盒。

---

## 7. 适配器强制检查清单（代码门禁）

每次 `interactions.create` 前：

- [ ] 已剥离禁止生成参数  
- [ ] 未附带非法 `response_schema`（Agent 场景）  
- [ ] MCP names 已校验  
- [ ] `background===true` 时 `store!==false`  
- [ ] sources 的 target 不是 `/`  
- [ ] sources 大小校验通过  
- [ ] Deep Research 走后台 + Workflow  
- [ ] 使用付费 Key 优先策略（有状态高价值）  
- [ ] Header 带 Api-Revision（若官方要求）  
- [ ] 返回后更新 Session 的 interaction/environment id  

---

## 8. Preview 不稳定性应对

- 所有 Gemini 特有逻辑 **仅** 在 `src/adapters/gemini-*.ts`。  
- Agent ID 只改适配器常量。  
- 上游 5xx 率超阈值 → 记入审计 + 可选告警。  
- 字段变更：先改 Zod schema 与适配器，再改 routes。

---

## 9. 相关分册

- Session / HTTP 形态 → [03](./03-接口与数据契约.md)  
- 适配器代码结构 → [04](./04-代码模块与实现规范.md)  
- 429 / 超时 / 沙盒丢失 → [05](./05-已知困难与反模式.md)
