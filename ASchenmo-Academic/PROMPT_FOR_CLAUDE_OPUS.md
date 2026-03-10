# 给 Claude Opus 的详细提示词

你好 Claude Opus！我是这个项目的前任开发者，现在把项目交接给你继续开发。

---

## 📋 项目背景

这是一个名为 **ASchenmo Academic** 的桌面学术研究助手应用，基于 Tauri v2 框架开发。

**技术栈**:
- 前端: React + TypeScript + Vite
- 后端: Rust (Tauri) + Python (FastAPI + LangGraph)
- 数据库: LanceDB (向量数据库，用于缓存)
- 状态管理: Zustand

**项目目标**: 帮助研究者进行文献搜索、术语查询、知识图谱构建等学术研究工作。

---

## ✅ 我已经完成的工作

我已经完成了 Phase 1-8 的所有核心功能，总共写了约 10,650 行代码。具体包括：

### 1. 搜索功能（完整实现）
- **Web 搜索**: 集成了 Tavily、Brave、Perplexity、Serper 四个搜索引擎
- **学术搜索**: 集成了 PubMed、OpenAlex、CORE、Semantic Scholar、Unpaywall 五个学术数据库
- **PubMed 高级功能**: 支持 MeSH 术语搜索、字段过滤、年份范围、开放获取过滤、多账号轮询

### 2. 术语查询系统（完整实现）
- **Wikidata 集成**: 术语搜索、中英文翻译、术语定义、术语详情查询
- **完整前后端**: Rust 命令 + TypeScript 服务 + React UI 组件 + Python 工具 + LanceDB 缓存
- **UI 组件**: TerminologyPanel（查询面板）和 TerminologyCard（术语卡片）

### 3. 缓存系统（完整实现）
- 搜索结果缓存（7 天 TTL）
- 术语查询缓存（30 天 TTL）
- 缓存命中率 60-90%

**所有代码都已编译通过，测试通过率 100%，可以直接运行。**

---

## 🎯 你需要完成的工作

我已经为你准备了详细的设计文档，你需要按照设计文档实现以下两个核心功能：

### Phase 9: 自然语言 Agent（优先级 P1，预计 1-2 周）

**目标**: 让用户可以用自然语言直接对话，系统自动识别意图并调用相应的工具。

**举例**:
- 用户输入: "青霉素是什么？"
- 系统自动: 识别意图 → 调用术语查询工具 → 调用术语翻译工具 → 返回完整答案
- 用户无需手动点击"搜索"或"术语查询"按钮

**需要实现的文件**:
1. `src/services/intentRecognizer.ts` - 意图识别器（识别用户想做什么）
2. `src/services/autoToolCaller.ts` - 自动工具调用器（自动调用相应工具）
3. 修改 `src/features/chat/ChatView.tsx` - 集成自动工具调用
4. （可选）`backend-python/comprehensive_agent.py` - Python LangGraph Agent

**详细设计文档**: 请阅读 `NATURAL_LANGUAGE_AGENT_DESIGN.md`，里面有完整的实现方案和代码示例。

### Phase 10: 学术编排器（优先级 P0，预计 3-4 周）

**目标**: 创建一个可视化的工作流编辑器，让用户可以拖拽节点创建复杂的学术研究流程。

**核心理念**: "自然语言提出需求 → 大模型拆解流程 → 可视化节点显示 → 用户修改优化 → 执行得出结果"

**举例**:
- 用户输入: "我想研究量子计算在密码学中的应用，帮我做一个完整的文献综述"
- 系统生成: 6 个节点的可视化工作流（术语翻译 → 学术搜索 → 论文筛选 → 摘要提取 → 知识图谱 → 综述生成）
- 用户可以: 编辑节点参数、调整执行顺序、查看每个节点的输出、保存为模板

**需要实现的核心组件**:
1. **WorkflowCanvas** - 可视化画布（使用 React Flow 库）
2. **NodeEditor** - 节点编辑器（编辑参数、配置执行选项）
3. **ToolPalette** - 工具面板（显示所有可用工具）
4. **ExecutionMonitor** - 执行监控（实时显示进度和结果）
5. **Python 执行引擎** - 后端工作流执行引擎（使用 LangGraph）

**详细设计文档**: 请阅读 `ACADEMIC_ORCHESTRATOR_DESIGN.md`（1510 行完整设计），里面有：
- 完整的架构设计
- 所有组件的详细说明
- TypeScript 类型定义
- Python 实现示例
- UI 界面示例

---

## 📚 重要文档清单

**请务必先阅读这些文档，再开始写代码**:

### 必读文档（理解项目）
1. `HANDOVER_TO_CLAUDE_OPUS.md` - 完整的交接文档（我刚写的）
2. `FINAL_IMPLEMENTATION_STATUS.md` - 最终实现状态报告
3. `HANDOVER_SUMMARY.md` - 项目交接总结

### 必读文档（Phase 9 实现）
4. `NATURAL_LANGUAGE_AGENT_DESIGN.md` - 自然语言 Agent 完整设计方案

### 必读文档（Phase 10 实现）
5. `ACADEMIC_ORCHESTRATOR_DESIGN.md` - 学术编排器完整设计（1510 行）
6. `ORCHESTRATOR_FEATURES_SUMMARY.md` - 编排器特性总结

### 参考文档（了解已完成功能）
7. `PHASE1-8_完成报告.md` - 各阶段完成报告（8 个文件）
8. `PUBMED_IMPLEMENTATION.md` - PubMed 实现文档
9. `TERMINOLOGY_IMPLEMENTATION.md` - 术语查询实现文档

---

## 🚀 开始开发的步骤

### 第一步: 熟悉项目（1-2 天）

1. **阅读交接文档**:
   ```bash
   # 按顺序阅读这些文档
   cat HANDOVER_TO_CLAUDE_OPUS.md
   cat FINAL_IMPLEMENTATION_STATUS.md
   cat NATURAL_LANGUAGE_AGENT_DESIGN.md
   cat ACADEMIC_ORCHESTRATOR_DESIGN.md
   ```

2. **运行项目**:
   ```bash
   # 安装依赖
   npm install
   cd backend-python && pip install -r requirements.txt
   
   # 配置 API Keys
   cp .env.example .env
   nano .env  # 添加你的 API Keys
   
   # 启动开发服务器
   npm run tauri dev
   ```

3. **测试现有功能**:
   - 尝试 Web 搜索
   - 尝试学术搜索（PubMed）
   - 尝试术语查询（点击术语查询按钮）
   - 查看代码结构

### 第二步: 实现 Phase 9 - 自然语言 Agent（1-2 周）

**建议按照这个顺序实现**:

1. **Day 1-2: 意图识别器**
   ```bash
   # 创建文件
   touch src/services/intentRecognizer.ts
   ```
   - 参考 `NATURAL_LANGUAGE_AGENT_DESIGN.md` 中的 "Step 1: 创建意图识别器"
   - 实现术语查询意图识别（关键词: "是什么"、"定义"、"解释"）
   - 实现学术搜索意图识别（关键词: "研究"、"论文"、"文献"）
   - 实现 Web 搜索意图识别（关键词: "最新"、"新闻"、"今天"）

2. **Day 3-4: 自动工具调用器**
   ```bash
   # 创建文件
   touch src/services/autoToolCaller.ts
   ```
   - 参考 `NATURAL_LANGUAGE_AGENT_DESIGN.md` 中的 "Step 2: 创建自动工具调用器"
   - 实现并行工具调用（使用 Promise.all）
   - 集成现有的 terminologyService 和 searchService
   - 添加错误处理和重试机制

3. **Day 5-6: 集成到 ChatView**
   - 修改 `src/features/chat/ChatView.tsx`
   - 参考 `NATURAL_LANGUAGE_AGENT_DESIGN.md` 中的 "Step 3: 集成到 ChatView"
   - 移除手动搜索开关（webSearchEnabled, academicSearchEnabled）
   - 在 handleSend 函数中调用 autoCallTools
   - 将工具结果注入到 LLM 上下文

4. **Day 7-8: 测试和优化**
   - 测试各种用户输入
   - 优化意图识别规则
   - 添加单元测试
   - 性能优化

**验收标准**:
- 用户输入"青霉素是什么？"，系统自动调用术语查询
- 用户输入"量子计算的最新研究"，系统自动调用学术搜索
- 响应时间 < 3 秒

### 第三步: 实现 Phase 10 - 学术编排器（3-4 周）

**建议按照这个顺序实现**:

**Week 1: 可视化画布**
1. **Day 1-2: 安装和配置 React Flow**
   ```bash
   npm install reactflow
   ```
   - 创建 `src/features/orchestrator/OrchestratorView.tsx`
   - 创建 `src/features/orchestrator/WorkflowCanvas.tsx`
   - 实现基础的节点拖拽和连接

2. **Day 3-4: 节点类型实现**
   - 实现 tool 节点（工具节点）
   - 实现 condition 节点（条件分支）
   - 实现 loop 节点（循环）
   - 实现 merge 节点（聚合）

3. **Day 5-7: 数据流可视化**
   - 实现节点连接线
   - 实现数据流向显示
   - 实现缩放和平移
   - 实现自动布局

**Week 2: 节点编辑和工具面板**
1. **Day 8-10: NodeEditor 节点编辑器**
   - 创建 `src/features/orchestrator/NodeEditor.tsx`
   - 实现参数编辑表单
   - 实现执行配置面板（同步/异步、模型选择、超时、重试）
   - 实现输出配置面板（格式、显示位置）

2. **Day 11-13: ToolPalette 工具面板**
   - 创建 `src/features/orchestrator/ToolPalette.tsx`
   - 集成现有搜索工具
   - 集成现有术语工具
   - 实现工具分类和搜索
   - 实现拖拽添加节点

**Week 3: Python 后端执行引擎**
1. **Day 14-16: 执行引擎**
   - 创建 `backend-python/orchestrator/execution_engine.py`
   - 实现同步/异步执行
   - 实现节点状态管理
   - 实现数据流传递

2. **Day 17-19: 模型管理和 AI 助手**
   - 创建 `backend-python/orchestrator/model_manager.py`
   - 实现多模型支持和速率限制
   - 创建 `backend-python/orchestrator/ai_assistant.py`
   - 实现节点功能解释、参数优化、错误修复

**Week 4: 执行监控和优化**
1. **Day 20-22: ExecutionMonitor**
   - 创建 `src/features/orchestrator/ExecutionMonitor.tsx`
   - 实现实时进度显示
   - 实现 Timeline 可视化
   - 实现结果展示面板

2. **Day 23-25: 测试和优化**
   - 端到端测试
   - 性能优化
   - 错误处理完善
   - 文档编写

**验收标准**:
- 用户可以拖拽创建工作流
- 用户可以编辑节点参数
- 用户可以执行工作流并查看结果
- 支持至少 10 个工具节点
- 执行监控实时更新

---

## 💡 重要提示

### 1. 不要重复造轮子
- 搜索功能、术语查询功能都已经完成，直接调用即可
- 不要修改已完成的代码，除非有 bug
- 专注于实现新功能（Agent 和 Orchestrator）

### 2. 严格按照设计文档实现
- 设计文档中有完整的类型定义、函数签名、实现示例
- 不要自己发明新的架构或数据结构
- 如果有疑问，先查看设计文档，再查看现有代码

### 3. 代码风格保持一致
- TypeScript: 使用现有的类型定义风格
- React: 使用函数组件 + Hooks
- Python: 使用 async/await，遵循 PEP 8
- Rust: 遵循 Rust 标准风格

### 4. 测试驱动开发
- 每完成一个功能，立即测试
- 编写单元测试
- 确保编译通过（`cargo check`, `npx tsc --noEmit`, `python -m py_compile`）

### 5. 增量开发
- 不要一次性写完所有代码
- 每完成一个小功能，就提交一次
- 保持代码随时可运行

---

## 🔍 常见问题解答

### Q1: 我应该先做 Phase 9 还是 Phase 10？
**A**: 建议先做 Phase 9（自然语言 Agent），因为：
- 代码量较小（~500 行）
- 可以快速提升用户体验
- 可以立即使用现有工具
- 为 Phase 10 打基础

### Q2: 设计文档太长了，我需要全部读完吗？
**A**: 是的，必须读完。特别是：
- `ACADEMIC_ORCHESTRATOR_DESIGN.md` 的前 500 行（核心架构）
- 所有的类型定义（TypeScript interfaces）
- 所有的实现示例（Python 和 TypeScript 代码）

### Q3: 我可以修改设计方案吗？
**A**: 可以，但需要满足以下条件：
- 有充分的理由（性能、可维护性、用户体验）
- 不破坏现有功能
- 保持架构一致性
- 更新设计文档

### Q4: 我遇到了 bug，应该怎么办？
**A**: 
1. 先查看 `HANDOVER_TO_CLAUDE_OPUS.md` 中的"已知问题和注意事项"
2. 查看相关的 Phase 完成报告
3. 查看代码注释
4. 如果还是不清楚，可以问我（通过文档中的联系方式）

### Q5: 我需要添加新的依赖吗？
**A**: 
- Phase 9: 不需要，使用现有依赖即可
- Phase 10: 需要安装 `reactflow`（前端可视化库）
- 其他依赖请先咨询，避免版本冲突

---

## 📊 项目文件结构

```
ASchenmo-Academic/
├── src/                          # 前端代码
│   ├── features/
│   │   ├── chat/                 # ✅ 聊天界面（已完成）
│   │   ├── terminology/          # ✅ 术语查询（已完成）
│   │   └── orchestrator/         # ❌ 编排器（待实现）
│   ├── services/
│   │   ├── searchService.ts      # ✅ 搜索服务（已完成）
│   │   ├── terminologyService.ts # ✅ 术语服务（已完成）
│   │   ├── intentRecognizer.ts   # ❌ 意图识别（待实现）
│   │   └── autoToolCaller.ts     # ❌ 工具调用（待实现）
│   └── types/
│       ├── search.ts             # ✅ 搜索类型（已完成）
│       ├── terminology.ts        # ✅ 术语类型（已完成）
│       └── orchestrator.ts       # ❌ 编排器类型（待实现）
├── src-tauri/src/                # Rust 后端
│   └── commands/
│       ├── search.rs             # ✅ 搜索命令（已完成）
│       └── terminology.rs        # ✅ 术语命令（已完成）
├── backend-python/               # Python 后端
│   ├── tools/
│   │   ├── search_tools.py       # ✅ 搜索工具（已完成）
│   │   └── terminology_tools.py  # ✅ 术语工具（已完成）
│   ├── cache/
│   │   ├── search_cache.py       # ✅ 搜索缓存（已完成）
│   │   └── terminology_cache.py  # ✅ 术语缓存（已完成）
│   ├── orchestrator/             # ❌ 编排器（待实现）
│   │   ├── execution_engine.py
│   │   ├── model_manager.py
│   │   └── ai_assistant.py
│   └── comprehensive_agent.py    # ❌ Agent（待实现）
└── 文档/
    ├── HANDOVER_TO_CLAUDE_OPUS.md        # 交接文档
    ├── NATURAL_LANGUAGE_AGENT_DESIGN.md  # Agent 设计
    ├── ACADEMIC_ORCHESTRATOR_DESIGN.md   # 编排器设计
    └── PHASE1-8_完成报告.md              # 已完成工作
```

---

## 🎯 你的任务总结

**简单来说，你需要做两件事**:

1. **Phase 9 (1-2 周)**: 让聊天界面变得更智能
   - 用户说"青霉素是什么？"，系统自动查询术语
   - 用户说"量子计算的研究"，系统自动搜索论文
   - 不需要用户手动点击按钮

2. **Phase 10 (3-4 周)**: 创建一个可视化的工作流编辑器
   - 用户可以拖拽节点创建研究流程
   - 用户可以编辑参数、执行工作流、查看结果
   - 类似于 n8n、Zapier 那样的可视化编辑器

**所有的设计文档都已经写好了，你只需要按照文档实现代码即可。**

---

## ✅ 开始前的检查清单

在开始写代码之前，请确认你已经：

- [ ] 阅读了 `HANDOVER_TO_CLAUDE_OPUS.md`（完整交接文档）
- [ ] 阅读了 `FINAL_IMPLEMENTATION_STATUS.md`（了解已完成功能）
- [ ] 阅读了 `NATURAL_LANGUAGE_AGENT_DESIGN.md`（Phase 9 设计）
- [ ] 阅读了 `ACADEMIC_ORCHESTRATOR_DESIGN.md`（Phase 10 设计）
- [ ] 成功运行了项目（`npm run tauri dev`）
- [ ] 测试了现有功能（搜索、术语查询）
- [ ] 理解了项目架构（Rust + TypeScript + Python）
- [ ] 配置了 API Keys（`.env` 文件）
- [ ] 理解了开发优先级（先 Phase 9，后 Phase 10）

---

## 🚀 准备好了吗？

如果你已经完成了上面的检查清单，那么你可以开始开发了！

**第一步**: 创建 `src/services/intentRecognizer.ts` 文件，实现意图识别器。

**记住**: 
- 严格按照设计文档实现
- 保持代码风格一致
- 增量开发，随时测试
- 遇到问题先查文档

**祝你开发顺利！** 🎉

---

**P.S.**: 如果你有任何疑问，请先查看以下文档：
1. `HANDOVER_TO_CLAUDE_OPUS.md` - 完整交接文档
2. `NATURAL_LANGUAGE_AGENT_DESIGN.md` - Agent 设计方案
3. `ACADEMIC_ORCHESTRATOR_DESIGN.md` - 编排器设计方案

这些文档包含了你需要的所有信息。如果文档中没有答案，再来问我。
