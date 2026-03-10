# 工作流定义说明 - 回答你的疑问

## 🤔 你的问题

> "那工作流是你定义的还是大模型自动调用？不会出现那种有这个工具但是大模型不会用或者执行前后顺序逻辑有问题吧？"

## ✅ 答案：两种方式都支持

我们实现了**两种 Agent 模式**，确保工作流的正确性：

---

## 方式 1: 明确定义的工作流（推荐）⭐

### 实现文件
- `terminology_agent.py` - 包含明确的工作流图

### 工作原理
使用 LangGraph 的 `StateGraph` **显式定义**每个步骤和执行顺序：

```python
workflow = StateGraph(TerminologyAgentState)

# 定义节点（每个节点是一个明确的函数）
workflow.add_node("analyze", analyze_query_node)      # 1. 分析查询
workflow.add_node("translate", translate_node)        # 2. 翻译术语
workflow.add_node("definition", definition_node)      # 3. 获取定义
workflow.add_node("search_papers", search_papers_node) # 4. 搜索论文
workflow.add_node("synthesize", synthesize_node)      # 5. 综合答案

# 定义执行顺序（固定流程）
workflow.set_entry_point("analyze")
workflow.add_edge("analyze", "translate")
workflow.add_edge("translate", "definition")
workflow.add_edge("definition", "search_papers")
workflow.add_edge("search_papers", "synthesize")
workflow.add_edge("synthesize", END)
```

### 优点
✅ **执行顺序固定**：不会出现顺序错误  
✅ **逻辑清晰**：每个步骤都是独立函数  
✅ **可预测**：总是按照 analyze → translate → definition → search → synthesize 执行  
✅ **易调试**：可以在每个节点打印日志  
✅ **不依赖大模型理解**：工作流是代码定义的，不是大模型决定的

### 示例执行流程

```
用户输入: "量子计算的最新研究"
    ↓
[analyze_query_node]
  检测: is_chinese=True, needs_translation=True, needs_papers=True
    ↓
[translate_node]
  调用: translate_terminology("量子计算", "zh", "en")
  结果: {"target": "quantum computing"}
    ↓
[definition_node]
  跳过（needs_definition=False）
    ↓
[search_papers_node]
  调用: academic_search("quantum computing", provider="pubmed", use_mesh=True)
  结果: 10 篇论文
    ↓
[synthesize_node]
  生成最终答案
    ↓
返回: "量子计算（quantum computing）的最新研究包括..."
```

---

## 方式 2: ReAct Agent + 详细系统提示词

### 实现文件
- `agent_config.py` - 包含详细的系统提示词
- `terminology_agent.py` 中的 `create_simple_terminology_agent()`

### 工作原理
使用 LangChain 的 `create_react_agent` + **非常详细的系统提示词**，指导大模型正确使用工具：

```python
TERMINOLOGY_AGENT_PROMPT = """你是一个专业的学术术语助手...

## 工作流规则

### 规则 1: 中文术语 → 英文论文搜索
当用户用中文输入术语并需要搜索论文时：
1. **必须先调用** translate_terminology(term="中文术语", source_lang="zh", target_lang="en")
2. **然后调用** academic_search(query=翻译结果["target"], provider="pubmed", use_mesh=True)
3. 返回术语翻译 + 论文列表

示例：
用户: "量子计算的最新研究"
步骤:
1. translate_terminology(term="量子计算", source_lang="zh", target_lang="en")
   → 结果: {"target": "quantum computing"}
2. academic_search(query="quantum computing", provider="pubmed", use_mesh=True)
   → 结果: 20 篇论文
3. 回答: "量子计算（quantum computing）的最新研究包括..."

### 规则 2: 术语解释
...

## 重要约束
1. ✅ **必须先翻译再搜索**（中文 → 英文数据库）
2. ✅ **PubMed 搜索使用 use_mesh=True**（提高精度）
3. ❌ **不要直接用中文查询 PubMed**
4. ❌ **不要忽略工具错误**
"""
```

### 优点
✅ **灵活性高**：大模型可以根据具体情况调整  
✅ **自然对话**：可以处理复杂的用户意图  
✅ **详细指导**：系统提示词包含大量示例和规则  

### 缺点
⚠️ **依赖大模型理解**：需要大模型正确理解提示词  
⚠️ **可能出错**：如果大模型"不听话"，可能跳过步骤  
⚠️ **难以调试**：工作流是动态的，不是固定的

---

## 🎯 推荐方案

### 生产环境：使用方式 1（明确工作流）

**原因**:
1. **可靠性高**：执行顺序固定，不会出错
2. **性能好**：不需要大模型推理工作流
3. **成本低**：减少 LLM 调用次数
4. **易维护**：代码逻辑清晰

**适用场景**:
- 固定的工作流（如：中文术语 → 翻译 → 搜索）
- 对可靠性要求高的场景
- 需要精确控制执行顺序

### 开发/测试环境：使用方式 2（ReAct Agent）

**原因**:
1. **灵活性高**：可以处理各种复杂查询
2. **快速迭代**：修改提示词即可调整行为
3. **自然交互**：更像人类对话

**适用场景**:
- 探索性查询
- 需要灵活处理的场景
- 用户意图不明确的情况

---

## 🔍 如何避免"大模型不会用工具"的问题

### 1. 详细的工具描述（已实现）

每个工具都有详细的 docstring：

```python
@tool
def translate_terminology(
    term: str,
    source_lang: Literal["zh", "en"] = "zh",
    target_lang: Literal["zh", "en"] = "en"
) -> Dict:
    """
    翻译科学术语（中英互译）。
    
    使用 Wikidata 多语言标签进行精确术语翻译。
    
    Args:
        term: 待翻译术语
        source_lang: 源语言
        target_lang: 目标语言
        
    Returns:
        翻译结果，包含原文、译文、QID、置信度
        
    Examples:
        >>> translate_terminology("人工智能", source_lang="zh", target_lang="en")
        {"source": "人工智能", "target": "artificial intelligence", "qid": "Q11660", ...}
    """
```

### 2. 系统提示词包含示例（已实现）

系统提示词包含大量**具体示例**：

```
示例：
用户: "量子计算的最新研究"
步骤:
1. translate_terminology(term="量子计算", source_lang="zh", target_lang="en")
2. academic_search(query="quantum computing", provider="pubmed", use_mesh=True)
3. 回答: "量子计算（quantum computing）的最新研究包括..."
```

### 3. 明确的约束规则（已实现）

系统提示词包含**明确的禁止事项**：

```
## 重要约束
1. ✅ **必须先翻译再搜索**（中文 → 英文数据库）
2. ✅ **PubMed 搜索使用 use_mesh=True**（提高精度）
3. ❌ **不要直接用中文查询 PubMed**
4. ❌ **不要忽略工具错误**
```

### 4. 工作流验证器（已实现）

`agent_config.py` 中的 `WorkflowValidator` 可以验证执行是否正确：

```python
class WorkflowValidator:
    @staticmethod
    def validate_chinese_to_english_search(steps: List[Dict]) -> bool:
        """验证：中文术语 → 翻译 → 英文搜索"""
        # 检查步骤 1: 翻译
        if steps[0].get("tool") != "translate_terminology":
            return False
        
        # 检查步骤 2: 搜索
        if steps[1].get("tool") != "academic_search":
            return False
        
        return True
```

### 5. 错误处理和重试（已实现）

每个工具都有错误处理：

```python
try:
    result = translate_terminology.invoke(...)
    if "error" in result:
        # 处理错误
        return "抱歉，翻译失败"
except Exception as e:
    # 捕获异常
    return f"错误: {str(e)}"
```

---

## 📊 对比总结

| 特性 | 方式 1: 明确工作流 | 方式 2: ReAct Agent |
|------|-------------------|-------------------|
| **执行顺序** | ✅ 固定，不会错 | ⚠️ 依赖大模型 |
| **可靠性** | ✅ 非常高 | ⚠️ 中等 |
| **灵活性** | ⚠️ 较低 | ✅ 非常高 |
| **性能** | ✅ 快（少调用 LLM） | ⚠️ 慢（多次推理） |
| **成本** | ✅ 低 | ⚠️ 高 |
| **调试难度** | ✅ 容易 | ⚠️ 困难 |
| **适用场景** | 固定流程 | 灵活查询 |

---

## 🎯 最终建议

### 生产环境配置

```python
# 使用明确工作流（推荐）
from terminology_agent import create_terminology_agent_graph

agent = create_terminology_agent_graph()

# 调用
result = agent.invoke({
    "messages": [HumanMessage(content="量子计算的最新研究")],
    "query": "量子计算的最新研究",
    # ... 其他状态字段
})
```

### 开发/测试环境配置

```python
# 使用 ReAct Agent（灵活）
from terminology_agent import create_simple_terminology_agent

agent = create_simple_terminology_agent()

# 调用
result = agent.invoke({
    "messages": [HumanMessage(content="量子计算的最新研究")]
})
```

---

## ✅ 总结

**回答你的问题**:

1. **工作流是谁定义的？**
   - 方式 1: **我们定义**（代码固定流程）
   - 方式 2: **大模型决定**（根据系统提示词）

2. **会不会出现大模型不会用工具的问题？**
   - 方式 1: **不会**（工作流是代码定义的）
   - 方式 2: **可能会**（但我们提供了详细的提示词和示例来最小化风险）

3. **会不会出现执行顺序错误？**
   - 方式 1: **不会**（顺序是固定的：analyze → translate → definition → search → synthesize）
   - 方式 2: **可能会**（但系统提示词包含明确的规则和约束）

**推荐**:
- 生产环境使用**方式 1**（可靠性优先）
- 开发环境使用**方式 2**（灵活性优先）
- 或者**混合使用**：常见场景用方式 1，复杂场景用方式 2

---

**相关文件**:
- `terminology_agent.py` - 两种 Agent 实现
- `agent_config.py` - 系统提示词和配置
- `AGENT_WORKFLOW_GUIDE.md` - 详细工作流指南
