# Agent 工作流指南

## 🎯 概述

本文档定义了 LangGraph Agent 使用搜索和术语工具的标准工作流，确保大模型能够正确理解工具的使用顺序和逻辑。

---

## 📋 工具清单

### 搜索工具（search_tools.py）

| 工具名 | 功能 | 使用场景 |
|--------|------|---------|
| `web_search` | Web 搜索 | 查找最新信息、新闻、博客 |
| `academic_search` | 学术搜索 | 查找学术论文、研究成果 |

### 术语工具（terminology_tools.py）

| 工具名 | 功能 | 使用场景 |
|--------|------|---------|
| `search_terminology` | 术语搜索 | 查找术语的多语言标签和描述 |
| `translate_terminology` | 术语翻译 | 中英文术语互译 |
| `get_terminology_definition` | 术语定义 | 获取 Wikipedia 详细定义 |
| `get_terminology_details` | 术语详情 | 通过 QID 获取完整信息 |

---

## 🔄 标准工作流

### 工作流 1: 中文术语 → 英文论文搜索

**场景**: 用户用中文输入术语，需要搜索英文学术论文

**步骤**:
```python
# Step 1: 翻译术语（中文 → 英文）
translation = translate_terminology(
    term="量子计算",
    source_lang="zh",
    target_lang="en"
)
# 结果: {"target": "quantum computing", "qid": "Q105583"}

# Step 2: 使用英文术语搜索论文
papers = academic_search(
    query=translation["target"],  # "quantum computing"
    provider="pubmed",
    use_mesh=True,
    max_results=20
)

# Step 3: 返回结果
# - 术语翻译信息
# - 学术论文列表
```

**关键点**:
- ✅ 必须先翻译，再搜索
- ✅ 使用翻译结果的 `target` 字段作为搜索查询
- ✅ PubMed 搜索建议启用 `use_mesh=True`

---

### 工作流 2: 术语解释 + 相关论文

**场景**: 用户想了解术语含义并查看相关研究

**步骤**:
```python
# Step 1: 获取术语定义
definition = get_terminology_definition(
    term="深度学习",
    language="zh"
)
# 结果: {"summary": "深度学习是...", "url": "https://zh.wikipedia.org/..."}

# Step 2: 搜索相关论文（可并行执行）
papers = academic_search(
    query="deep learning",
    provider="pubmed",
    max_results=10
)

# Step 3: 综合返回
# - 术语定义摘要
# - Wikipedia 链接
# - 相关论文列表
```

**关键点**:
- ✅ Step 1 和 Step 2 可以并行执行（提高速度）
- ✅ 定义提供背景知识，论文提供最新研究

---

### 工作流 3: 多术语批量翻译

**场景**: 用户提供多个中文术语，需要批量翻译

**步骤**:
```python
terms = ["人工智能", "机器学习", "深度学习"]

# 并行翻译所有术语
translations = []
for term in terms:
    result = translate_terminology(
        term=term,
        source_lang="zh",
        target_lang="en"
    )
    translations.append(result)

# 返回术语对照表
# [
#   {"source": "人工智能", "target": "artificial intelligence"},
#   {"source": "机器学习", "target": "machine learning"},
#   {"source": "深度学习", "target": "deep learning"}
# ]
```

**关键点**:
- ✅ 可以并行调用多次 `translate_terminology`
- ✅ 缓存会自动生效，重复查询很快

---

### 工作流 4: 高级学术搜索

**场景**: 用户需要精确的学术搜索（带过滤条件）

**步骤**:
```python
# 直接使用高级参数搜索
papers = academic_search(
    query="quantum computing",
    provider="pubmed",
    use_mesh=True,           # 使用 MeSH 术语
    field_filter="title",    # 仅搜索标题
    year_from=2020,          # 2020 年之后
    year_to=2025,            # 2025 年之前
    oa_only=True,            # 仅开放获取
    max_results=50
)

# 返回过滤后的论文列表
```

**关键点**:
- ✅ 不需要先翻译（如果查询已经是英文）
- ✅ 使用 `use_mesh=True` 提高搜索精度
- ✅ 组合多个过滤条件缩小结果范围

---

### 工作流 5: 术语探索

**场景**: 用户想深入了解一个术语的所有信息

**步骤**:
```python
# Step 1: 搜索术语（获取 QID）
search_results = search_terminology(
    query="人工智能",
    language="both",
    max_results=5
)
# 结果: [{"qid": "Q11660", "label_zh": "人工智能", "label_en": "artificial intelligence"}]

# Step 2: 获取详细信息
qid = search_results[0]["qid"]
details = get_terminology_details(
    qid=qid,
    language="both"
)
# 结果: 包含别名、描述、Wikipedia 链接、属性数量

# Step 3: 获取定义
definition = get_terminology_definition(
    term="人工智能",
    language="zh"
)

# Step 4: 综合返回
# - 基本信息（标签、描述）
# - 别名列表
# - 详细定义
# - Wikipedia 链接
```

**关键点**:
- ✅ 先搜索获取 QID
- ✅ 使用 QID 获取完整详情
- ✅ 补充 Wikipedia 定义

---

## ⚠️ 常见错误和避免方法

### 错误 1: 直接用中文搜索英文数据库

❌ **错误做法**:
```python
# 直接用中文查询 PubMed（大部分论文是英文）
papers = academic_search(query="量子计算", provider="pubmed")
# 结果: 很少或没有结果
```

✅ **正确做法**:
```python
# 先翻译，再搜索
translation = translate_terminology("量子计算", "zh", "en")
papers = academic_search(query=translation["target"], provider="pubmed")
# 结果: 大量相关论文
```

---

### 错误 2: 忽略工具返回的错误

❌ **错误做法**:
```python
result = translate_terminology("不存在的术语xyz123")
# 直接使用 result["target"]，可能导致 KeyError
```

✅ **正确做法**:
```python
result = translate_terminology("不存在的术语xyz123")
if "error" in result:
    # 处理错误，提示用户
    return "抱歉，未找到该术语的翻译"
else:
    # 使用翻译结果
    target = result["target"]
```

---

### 错误 3: 重复调用相同查询（浪费 API 配额）

❌ **错误做法**:
```python
# 多次调用相同查询
for i in range(10):
    papers = academic_search(query="AI", provider="pubmed")
```

✅ **正确做法**:
```python
# 调用一次，缓存会自动生效
papers = academic_search(query="AI", provider="pubmed")
# 后续相同查询会从缓存读取（7 天内）
```

---

### 错误 4: 不使用 MeSH 术语搜索

❌ **错误做法**:
```python
# 普通搜索，结果可能不精确
papers = academic_search(query="COVID-19", provider="pubmed")
```

✅ **正确做法**:
```python
# 使用 MeSH 术语，结果更精确
papers = academic_search(
    query="COVID-19",
    provider="pubmed",
    use_mesh=True  # 启用 MeSH 术语
)
```

---

## 🤖 Agent 提示词模板

### 模板 1: 中文术语查询 Agent

```python
system_prompt = """你是一个学术研究助手，专门帮助用户查询科学术语和学术论文。

当用户用中文输入术语时，你应该：
1. 使用 translate_terminology 工具将中文术语翻译成英文
2. 使用 academic_search 工具搜索相关论文（provider="pubmed", use_mesh=True）
3. 综合返回术语翻译和论文列表

示例：
用户: "量子计算的最新研究"
你的步骤:
1. translate_terminology(term="量子计算", source_lang="zh", target_lang="en")
2. academic_search(query="quantum computing", provider="pubmed", use_mesh=True)
3. 返回: "量子计算（quantum computing）的最新研究包括..."

重要规则:
- 必须先翻译，再搜索
- PubMed 搜索必须使用英文查询
- 启用 use_mesh=True 提高搜索精度
"""
```

### 模板 2: 术语解释 Agent

```python
system_prompt = """你是一个术语解释专家，帮助用户理解科学术语。

当用户询问术语含义时，你应该：
1. 使用 get_terminology_definition 工具获取 Wikipedia 定义
2. 使用 search_terminology 工具获取多语言标签和描述
3. （可选）使用 academic_search 工具查找相关研究

示例：
用户: "什么是深度学习？"
你的步骤:
1. get_terminology_definition(term="深度学习", language="zh")
2. search_terminology(query="深度学习", language="both")
3. 综合返回定义、标签、描述

重要规则:
- 优先使用 Wikipedia 定义（更详细）
- 提供中英文对照
- 引用来源（Wikipedia URL）
"""
```

### 模板 3: 综合研究 Agent

```python
system_prompt = """你是一个综合研究助手，结合术语查询和学术搜索。

工作流程:
1. 理解用户查询意图
2. 如果涉及术语翻译，先调用 translate_terminology
3. 如果需要背景知识，调用 get_terminology_definition
4. 调用 academic_search 搜索相关论文
5. 综合所有信息，提供完整回答

工具使用优先级:
- 中文术语 → 必须先翻译
- 需要定义 → 调用 get_terminology_definition
- 需要论文 → 调用 academic_search（use_mesh=True）

错误处理:
- 检查工具返回的 "error" 字段
- 如果翻译失败，尝试直接搜索
- 如果搜索无结果，建议用户换关键词
"""
```

---

## 📊 工作流决策树

```
用户输入
    ↓
是中文术语？
    ├─ 是 → translate_terminology → 使用英文查询
    └─ 否 → 直接使用原查询
    ↓
需要定义？
    ├─ 是 → get_terminology_definition
    └─ 否 → 跳过
    ↓
需要论文？
    ├─ 是 → academic_search (use_mesh=True)
    └─ 否 → 跳过
    ↓
综合返回结果
```

---

## 🧪 测试用例

### 测试 1: 中文术语 → 英文论文

```python
# 输入
user_query = "量子纠缠的最新研究"

# 预期工作流
# 1. translate_terminology("量子纠缠", "zh", "en")
# 2. academic_search("quantum entanglement", provider="pubmed", use_mesh=True)

# 预期输出
# - 术语翻译: "量子纠缠" → "quantum entanglement"
# - 论文列表: 20 篇相关论文
```

### 测试 2: 术语解释

```python
# 输入
user_query = "什么是机器学习？"

# 预期工作流
# 1. get_terminology_definition("机器学习", "zh")
# 2. search_terminology("机器学习", "both")

# 预期输出
# - Wikipedia 定义摘要
# - 中英文标签
# - Wikipedia 链接
```

### 测试 3: 高级搜索

```python
# 输入
user_query = "2020年后关于深度学习的开放获取论文"

# 预期工作流
# 1. translate_terminology("深度学习", "zh", "en")
# 2. academic_search("deep learning", provider="pubmed", use_mesh=True, year_from=2020, oa_only=True)

# 预期输出
# - 过滤后的论文列表（2020+ 且开放获取）
```

---

## ✅ 最佳实践

1. **总是检查错误**: 工具可能返回 `{"error": "..."}` 字典
2. **使用缓存**: 相同查询会自动从缓存读取
3. **并行调用**: 独立的工具调用可以并行执行
4. **启用 MeSH**: PubMed 搜索建议使用 `use_mesh=True`
5. **中文先翻译**: 搜索英文数据库前必须翻译
6. **提供来源**: 引用 Wikipedia URL 和论文 DOI

---

## 📚 相关文档

- `tools/search_tools.py` - 搜索工具实现
- `tools/terminology_tools.py` - 术语工具实现
- `agent_example.py` - Agent 使用示例
- `TERMINOLOGY_IMPLEMENTATION.md` - 术语功能详细文档
- `PUBMED_IMPLEMENTATION.md` - PubMed 功能详细文档

---

**最后更新**: 2026-03-02  
**版本**: 1.0
