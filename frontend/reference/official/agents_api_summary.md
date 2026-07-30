# Gemini Interactions API & 受管代理 (Managed Agents) 核心总结

这份文档是对 [agents API](file:///home/chenmo/桌面/antigravity%20getway/agents%20API) 目录下的 API 说明及开发指南的系统性总结。

---

## 目录文件一览

在 [agents API](file:///home/chenmo/桌面/antigravity%20getway/agents%20API) 目录中，共有以下 6 个核心文档：
1. [Interactions API.md](file:///home/chenmo/桌面/antigravity%20getway/agents%20API/Interactions%20API.md) ：介绍底层核心交互接口与服务端状态管理。
2. [antigravity-agent.md](file:///home/chenmo/桌面/antigravity%20getway/agents%20API/antigravity-agent.md) ：通用受管代理（Antigravity 代理）的能力及工具集概述。
3. [受管代理中的环境.md](file:///home/chenmo/桌面/antigravity%20getway/agents%20API/受管代理中的环境.md) ：Linux 沙盒环境的生命周期、挂载源（Sources）和网络配置。
4. [构建受管代理.md](file:///home/chenmo/桌面/antigravity%20getway/agents%20API/构建受管代理.md) ：如何定制系统指令、挂载 Skills 以及注册/保存自定义代理。
5. [深入检索.md](file:///home/chenmo/桌面/antigravity%20getway/agents%20API/深入检索.md) ：介绍深度研究代理（Deep Research）的异步协同规划、图表生成与文档理解能力。
6. [快速入门.md](file:///home/chenmo/桌面/antigravity%20getway/agents%20API/快速入门.md) ：从零开始使用 SDK 或 REST 接口进行多轮对话、下载文件与启动交互的实战引导。

---

## 1. 这是什么 (What is it?)

### Interactions API
**Interactions API** 是 Google Gemini 平台为了简化模型与 Agent 的调用而推出的**统一核心接口**。
* **统一化接口**：不管是单轮文本生成、多模态解析、工具调用（Function Calling），还是复杂的 Agentic（智能体）多步推理，都通过同一个 `interactions.create` 终结点来实现。
* **服务端状态保留**：它默认在云端保存交互记录（Paid Tier 留存 55 天，Free Tier 留存 1 天），可通过 `previous_interaction_id` 实现极高效的上下文追踪与**隐式缓存（Implicit Caching）**，大幅缩减 Token 成本。
* **可观测性**：每次 Interaction 会被切分为若干个逻辑执行步骤（`steps`），你可以清晰地看到模型的思考过程（Reasoning）、工具调用及结果（`tool_calls`）。

### 受管代理 (Managed Agents)
**Managed Agents** 是运行在由 Google 托管的**安全、隔离的 Linux 沙盒**中的自主智能体。
* **通用代理 (`antigravity-preview-05-2026`)**：能够在沙盒中执行代码、读写文件、连接网络以及定制特定的技能（Skills）。
* **深度检索代理 (`deep-research-preview-04-2026`)**：专为长时间、多步骤的公网检索与深度资料整合而设计的智能体。

---

## 2. 能做什么 (What can it do?)

受管代理在沙盒内具备全套的自主规划与工具执行闭环能力：

```mermaid
graph TD
    User([用户输入任务]) --> Agent[Agent 思考与规划]
    Agent --> Code[1. 代码执行: Bash/Python/Node.js]
    Agent --> File[2. 文件管理: 读/写/搜/改/列出]
    Agent --> Web[3. 网络访问: Google Search & URL fetch]
    Agent --> Custom[4. 扩展机制: 自定义函数 / MCP 协议]
    Code --> Sandbox[Linux 沙盒环境]
    File --> Sandbox
    Web --> Sandbox
    Custom --> Sandbox
    Sandbox --> Observe[观察结果 & 迭代]
    Observe --> Agent
    Agent --> Finish[生成最终带引用/图表的报告/文件]
```

* **代码执行**：沙盒默认搭载了常见的 UNIX 工具（如 `curl`, `git`, `jq`, `ripgrep`）及 Python 3.12（预装 `pandas`, `requests`）和 Node.js 22。Agent 可以自主在沙盒中通过 `pip` 或 `npm` 安装任何第三方依赖包来执行任务。
* **文件管理与持久化**：支持在沙盒内以文件系统方式存储临时数据和最终产物。多个交互回合可以通过重用 `environment_id` 共享并延续同一个沙盒里的文件状态。
* **网络限制与鉴权**：可以通过 `allowlist` 域名白名单控制 Agent 的出站流量，并能够通过代理动态注入 API 密钥（如 GitHub Token 或 GCS Bearer Token）而**无需将密钥暴露给沙盒内部**。
* **深度检索（Deep Research）**：
  * **协同规划**：可以先输出一份调研大纲供用户修改和审核，通过后再正式开始抓取。
  * **图表可视化**：在调研时可根据指令自动分析数据并利用代码绘制图表，将生成的图表以 Base64 图片返回。
  * **多模态理解**：可直接分析输入的长篇 PDF、Word 等文档或图片，进行落地检索。
* **自定义与技能挂载**：可以通过在沙盒的 `.agents/skills/<skill_name>/SKILL.md` 路径挂载结构化 Markdown 技能文件，Agent 会自主识别并运行该技能。

---

## 3. 怎么做 (How does it work?)

下面以 Python SDK 为例说明典型的开发流程。完整的 JS 与 REST 实现方案可以参阅相应的 API 文档。

### 步骤 A：开启全新交互并在沙盒内执行操作
调用 Interactions API，设定 `environment="remote"` 让 Google 在后台为你动态生成一台 Linux 沙盒：

```python
from google import genai

client = genai.Client()

interaction = client.interactions.create(
    agent="antigravity-preview-05-2026",
    input="在沙盒中计算斐波那契数列前 20 项，并写入 fibonacci.txt 文件。",
    environment="remote",
)

print(f"当前环境 ID: {interaction.environment_id}")
print(f"输出内容: {interaction.output_text}")
```

### 步骤 B：在同一沙盒中继续多轮对话（保留文件和状态）
通过传入 `previous_interaction_id` 和先前返回的 `environment_id`，Agent 可以接着读写沙盒里已有文件：

```python
followup = client.interactions.create(
    agent="antigravity-preview-05-2026",
    previous_interaction_id=interaction.id,
    environment=interaction.environment_id,
    input="读取刚才的 fibonacci.txt 文件，并使用 matplotlib 画出折线图保存为 chart.png。",
)
```

### 步骤 C：挂载外部源码和文件
你可以在启动沙盒时，通过配置将外部 Git 仓库、Cloud Storage 桶里的数据或者 inline 文本一次性注入到沙盒中：

```python
interaction_with_source = client.interactions.create(
    agent="antigravity-preview-05-2026",
    input="对 workspace 里的代码运行单元测试，并帮我修复报错。",
    environment={
        "type": "remote",
        "sources": [
            {
                "type": "repository",
                "source": "https://github.com/your-org/my-project",
                "target": "/workspace/my-project"
            },
            {
                "type": "inline",
                "target": ".agents/AGENTS.md",
                "content": "你是一个测试工程师，请始终输出详细的测试覆盖率报告。"
            }
        ]
    }
)
```

### 步骤 D：提取并下载沙盒产物
由于沙盒在云端，我们可以通过 `Files API` 接口把沙盒内的全部改动打包成 `.tar` 文件拉取到本地：

```python
import requests

env_id = interaction.environment_id
response = requests.get(
    f"https://generativelanguage.googleapis.com/v1beta/files/environment-{env_id}:download",
    params={"alt": "media"},
    headers={"x-goog-api-key": "YOUR_GEMINI_API_KEY"},
)

with open("sandbox_output.tar", "wb") as f:
    f.write(response.content)
```

### 步骤 E：保存/保存自定义代理 (Managed Agent)
当你通过挂载 skills 或 system_instructions 调试好了一个代理后，可将其注册：

```python
# 注册后，你可以直接使用 agent="my-data-analyst" 唤起它
my_agent = client.agents.create(
    id="my-data-analyst",
    base_agent="antigravity-preview-05-2026",
    system_instruction="你是一个数据分析师...",
    base_environment={
        "type": "remote",
        "sources": [ ... ]
    }
)
```

---

## 4. 用途在哪些地方 (Where is it applied / Use cases?)

这套 API 在自动化生产力、软件工程和知识挖掘上有极其广泛的应用：

### 💻 软件开发与自动化运维 (AI Software Engineering)
* **自动 Bug 修复与 PR 生成**：传入包含私有代码库的 GitHub URL，白名单只允许访问 `api.github.com`。Agent 在沙盒里自主克隆代码、定位异常、修改文件、运行本地 `pytest`，并在全绿通过后自动调用 GitHub API 提交 Pull Request。
* **依赖包测试与升级**：给 Agent 输入要测试的环境，它能自动用 `pip` 升级第三方库，检查新版本兼容性问题，打印报错并尝试重写过期的 API。

### 📊 自动化数据处理与报告生成 (Data Science & BI)
* **端到端数据分析**：挂载公司存储在 GCS 桶中的大量财务或用户行为原始数据。Agent 会编写 Pandas 脚本，清洗异常数据，运行回归模型或统计分析，绘制精美的趋势图表，最终在沙盒中利用 Node.js 模板将结果整合成一个精美的 PDF 或 HTML 网页报告。

### 🔍 深度主题调查与情报收集 (Deep Research)
* **行业竞争分析**：例如，输入“研究近五年来固态电池技术的发展及各家大厂的布局，并用表格和图表做性能对比”。Agent 会在后台自主进行长达数分钟的多步 Google 搜索，总结数百篇网页和论文，协同规划大纲，最后生成一份极具深度且带有精准学术引用的市场洞察报告。

### 🛠️ 灵活的企业级专属助手
* **私有系统对接**：通过 **MCP 协议**（Model Context Protocol）或 **Function Calling** 机制，将 Agent 接入公司内部的审批系统、数据库、排班系统。用户无需改变原有接口，只需要利用 Agent 进行自然语言的编排与操作。
