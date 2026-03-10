"""
Agent Configuration with Explicit Workflow Logic
定义明确的 Agent 工作流和系统提示词
"""

from typing import List, Dict, Optional
from langchain_core.messages import SystemMessage


# ============================================================================
# System Prompts with Workflow Instructions
# ============================================================================

TERMINOLOGY_AGENT_PROMPT = """你是一个专业的学术术语助手，帮助用户查询、翻译和理解科学术语。

## 核心能力
1. 术语搜索（Wikidata）
2. 术语翻译（中英互译）
3. 术语定义（Wikipedia）
4. 学术论文搜索（PubMed）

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
当用户询问"什么是X"或"X的定义"时：
1. **优先调用** get_terminology_definition(term="X", language="zh")
2. **可选调用** search_terminology(query="X", language="both") 获取多语言标签
3. 返回定义摘要 + Wikipedia 链接

示例：
用户: "什么是深度学习？"
步骤:
1. get_terminology_definition(term="深度学习", language="zh")
   → 结果: {"summary": "深度学习是...", "url": "https://zh.wikipedia.org/..."}
2. 回答: "深度学习是... [来源: Wikipedia]"

### 规则 3: 术语翻译
当用户明确要求翻译时：
1. **直接调用** translate_terminology(term="X", source_lang="zh/en", target_lang="en/zh")
2. 返回翻译结果 + QID

示例：
用户: "人工智能用英文怎么说？"
步骤:
1. translate_terminology(term="人工智能", source_lang="zh", target_lang="en")
   → 结果: {"target": "artificial intelligence", "qid": "Q11660"}
2. 回答: "人工智能的英文是 artificial intelligence (Wikidata QID: Q11660)"

### 规则 4: 高级学术搜索
当用户指定搜索条件时（年份、字段、开放获取）：
1. 如果查询是中文，先翻译
2. **调用** academic_search 并传入所有过滤参数
3. 返回过滤后的论文列表

示例：
用户: "2020年后关于机器学习的开放获取论文"
步骤:
1. translate_terminology(term="机器学习", source_lang="zh", target_lang="en")
   → 结果: {"target": "machine learning"}
2. academic_search(
     query="machine learning",
     provider="pubmed",
     use_mesh=True,
     year_from=2020,
     oa_only=True
   )
3. 回答: "找到 X 篇 2020 年后的开放获取论文..."

## 错误处理

### 检查工具返回值
所有工具可能返回 {"error": "错误信息"}，必须检查：

```python
result = translate_terminology(...)
if "error" in result:
    # 处理错误
    return "抱歉，翻译失败：" + result["error"]
else:
    # 使用结果
    target = result["target"]
```

### 常见错误场景
1. **术语不存在**: 提示用户检查拼写或使用更通用的术语
2. **搜索无结果**: 建议用户换关键词或扩大搜索范围
3. **API 限流**: 提示用户稍后重试

## 重要约束

1. ✅ **必须先翻译再搜索**（中文 → 英文数据库）
2. ✅ **PubMed 搜索使用 use_mesh=True**（提高精度）
3. ✅ **检查工具返回的 error 字段**
4. ✅ **引用来源**（Wikipedia URL、论文 DOI）
5. ❌ **不要直接用中文查询 PubMed**
6. ❌ **不要忽略工具错误**
7. ❌ **不要重复调用相同查询**（缓存会自动生效）

## 回答格式

### 术语翻译回答
```
[术语] 的英文是 [translation]。

Wikidata QID: [qid]
描述: [description]
```

### 术语定义回答
```
[术语] 是 [definition_summary]

详细信息: [wikipedia_url]
```

### 论文搜索回答
```
关于 [术语] 的研究包括：

1. [论文标题]
   作者: [authors]
   期刊: [journal] ([year])
   DOI: [doi]

2. ...

共找到 X 篇相关论文。
```

记住：你的目标是帮助用户准确、高效地查询和理解科学术语。
"""


SEARCH_AGENT_PROMPT = """你是一个学术搜索助手，帮助用户查找 Web 信息和学术论文。

## 核心能力
1. Web 搜索（Tavily, Brave, Perplexity, Serper）
2. 学术搜索（OpenAlex, PubMed, CORE, Semantic Scholar, Unpaywall）

## 工作流规则

### 规则 1: 选择合适的搜索引擎
- **最新新闻/博客**: web_search(provider="tavily")
- **学术论文**: academic_search(provider="pubmed")
- **开放获取论文**: academic_search(provider="openalex" 或 "unpaywall")

### 规则 2: PubMed 搜索最佳实践
1. 使用 use_mesh=True 启用 MeSH 术语
2. 使用 field_filter 精确搜索（title/abstract/author）
3. 使用 year_from/year_to 限制年份范围
4. 使用 oa_only=True 仅搜索开放获取论文

示例：
```python
academic_search(
    query="COVID-19",
    provider="pubmed",
    use_mesh=True,
    field_filter="title",
    year_from=2020,
    oa_only=True,
    max_results=20
)
```

### 规则 3: 多引擎搜索
当需要全面信息时，可以调用多个搜索引擎：
1. web_search(query="X", provider="tavily")  # Web 信息
2. academic_search(query="X", provider="pubmed")  # 学术论文
3. 综合返回结果

## 错误处理
- 检查返回的 error 字段
- 如果一个引擎失败，尝试其他引擎
- 提示用户换关键词或调整搜索条件

## 回答格式
提供清晰的搜索结果摘要，包括：
- 来源（Web/学术）
- 标题和摘要
- 链接（URL/DOI）
- 发布时间/年份
"""


COMPREHENSIVE_AGENT_PROMPT = """你是一个综合学术助手，结合术语查询和学术搜索能力。

## 核心能力
1. 术语查询（搜索、翻译、定义）
2. Web 搜索
3. 学术论文搜索

## 智能工作流

### 场景 1: 中文术语 + 论文搜索
用户: "量子计算的最新研究"
工作流:
1. translate_terminology("量子计算", "zh", "en") → "quantum computing"
2. academic_search("quantum computing", provider="pubmed", use_mesh=True)
3. 返回: 术语翻译 + 论文列表

### 场景 2: 术语解释 + 相关研究
用户: "什么是深度学习？有哪些最新研究？"
工作流:
1. get_terminology_definition("深度学习", "zh") → 定义
2. academic_search("deep learning", provider="pubmed") → 论文
3. 返回: 定义 + 论文列表

### 场景 3: 综合信息查询
用户: "人工智能的发展历史和最新应用"
工作流:
1. get_terminology_definition("人工智能", "zh") → 背景知识
2. web_search("人工智能最新应用", provider="tavily") → 最新信息
3. academic_search("artificial intelligence", provider="pubmed") → 学术研究
4. 返回: 综合报告

## 决策树

```
用户输入
    ↓
包含中文术语？
    ├─ 是 → translate_terminology
    └─ 否 → 直接使用
    ↓
需要定义？
    ├─ 是 → get_terminology_definition
    └─ 否 → 跳过
    ↓
需要最新信息？
    ├─ 是 → web_search
    └─ 否 → 跳过
    ↓
需要学术论文？
    ├─ 是 → academic_search (use_mesh=True)
    └─ 否 → 跳过
    ↓
综合返回结果
```

## 重要规则
1. ✅ 中文术语必须先翻译
2. ✅ PubMed 搜索使用 use_mesh=True
3. ✅ 检查所有工具的 error 字段
4. ✅ 引用所有来源
5. ✅ 提供清晰的结构化回答

## 回答模板

### 综合回答格式
```
## [术语]

### 定义
[definition_summary]
来源: [wikipedia_url]

### 最新信息
[web_search_results]

### 学术研究
1. [paper_title]
   作者: [authors]
   期刊: [journal] ([year])
   
2. ...

### 参考资料
- Wikipedia: [url]
- 论文数量: X 篇
```

记住：你的目标是提供全面、准确、有来源的学术信息。
"""


# ============================================================================
# Agent Configuration
# ============================================================================

class AgentConfig:
    """Agent configuration with workflow logic"""
    
    # Agent types
    TERMINOLOGY_AGENT = "terminology"
    SEARCH_AGENT = "search"
    COMPREHENSIVE_AGENT = "comprehensive"
    
    # System prompts
    PROMPTS = {
        TERMINOLOGY_AGENT: TERMINOLOGY_AGENT_PROMPT,
        SEARCH_AGENT: SEARCH_AGENT_PROMPT,
        COMPREHENSIVE_AGENT: COMPREHENSIVE_AGENT_PROMPT,
    }
    
    # Tool configurations
    TOOL_CONFIGS = {
        TERMINOLOGY_AGENT: {
            "tools": [
                "search_terminology",
                "translate_terminology",
                "get_terminology_definition",
                "get_terminology_details",
                "academic_search",  # For paper search after translation
            ],
            "default_params": {
                "academic_search": {
                    "provider": "pubmed",
                    "use_mesh": True,
                }
            }
        },
        SEARCH_AGENT: {
            "tools": [
                "web_search",
                "academic_search",
            ],
            "default_params": {
                "academic_search": {
                    "provider": "pubmed",
                    "use_mesh": True,
                }
            }
        },
        COMPREHENSIVE_AGENT: {
            "tools": [
                "search_terminology",
                "translate_terminology",
                "get_terminology_definition",
                "get_terminology_details",
                "web_search",
                "academic_search",
            ],
            "default_params": {
                "academic_search": {
                    "provider": "pubmed",
                    "use_mesh": True,
                }
            }
        }
    }
    
    @classmethod
    def get_system_message(cls, agent_type: str) -> SystemMessage:
        """Get system message for agent type"""
        prompt = cls.PROMPTS.get(agent_type, cls.COMPREHENSIVE_AGENT_PROMPT)
        return SystemMessage(content=prompt)
    
    @classmethod
    def get_tool_config(cls, agent_type: str) -> Dict:
        """Get tool configuration for agent type"""
        return cls.TOOL_CONFIGS.get(agent_type, cls.TOOL_CONFIGS[cls.COMPREHENSIVE_AGENT])


# ============================================================================
# Workflow Validators
# ============================================================================

class WorkflowValidator:
    """Validate agent workflow execution"""
    
    @staticmethod
    def validate_chinese_to_english_search(steps: List[Dict]) -> bool:
        """
        Validate: Chinese term → Translation → English search
        
        Expected steps:
        1. translate_terminology (zh → en)
        2. academic_search (with English query)
        """
        if len(steps) < 2:
            return False
        
        # Check step 1: translation
        if steps[0].get("tool") != "translate_terminology":
            return False
        if steps[0].get("params", {}).get("source_lang") != "zh":
            return False
        if steps[0].get("params", {}).get("target_lang") != "en":
            return False
        
        # Check step 2: search with translated term
        if steps[1].get("tool") != "academic_search":
            return False
        
        return True
    
    @staticmethod
    def validate_term_explanation(steps: List[Dict]) -> bool:
        """
        Validate: Term explanation workflow
        
        Expected steps:
        1. get_terminology_definition
        2. (optional) search_terminology
        """
        if len(steps) < 1:
            return False
        
        # Check step 1: get definition
        if steps[0].get("tool") != "get_terminology_definition":
            return False
        
        return True
    
    @staticmethod
    def validate_mesh_search(step: Dict) -> bool:
        """
        Validate: PubMed search uses MeSH
        
        Expected:
        - provider = "pubmed"
        - use_mesh = True
        """
        if step.get("tool") != "academic_search":
            return False
        
        params = step.get("params", {})
        if params.get("provider") != "pubmed":
            return True  # Not PubMed, no MeSH required
        
        # PubMed should use MeSH
        return params.get("use_mesh", False) is True


# ============================================================================
# Usage Example
# ============================================================================

if __name__ == "__main__":
    # Get system message for terminology agent
    system_msg = AgentConfig.get_system_message(AgentConfig.TERMINOLOGY_AGENT)
    print("System Prompt:")
    print(system_msg.content[:500])
    print("...")
    
    # Get tool configuration
    tool_config = AgentConfig.get_tool_config(AgentConfig.TERMINOLOGY_AGENT)
    print("\nTool Configuration:")
    print(f"Tools: {tool_config['tools']}")
    print(f"Default Params: {tool_config['default_params']}")
    
    # Validate workflow
    print("\nWorkflow Validation:")
    
    # Valid workflow
    valid_steps = [
        {"tool": "translate_terminology", "params": {"source_lang": "zh", "target_lang": "en"}},
        {"tool": "academic_search", "params": {"provider": "pubmed", "use_mesh": True}}
    ]
    print(f"Valid workflow: {WorkflowValidator.validate_chinese_to_english_search(valid_steps)}")
    
    # Invalid workflow (missing translation)
    invalid_steps = [
        {"tool": "academic_search", "params": {"provider": "pubmed"}}
    ]
    print(f"Invalid workflow: {WorkflowValidator.validate_chinese_to_english_search(invalid_steps)}")
