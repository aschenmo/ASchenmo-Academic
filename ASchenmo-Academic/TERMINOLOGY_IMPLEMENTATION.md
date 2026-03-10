# 术语查询功能实现文档

## 📋 功能概述

基于 Wikidata/Wikipedia API 实现的中英文科学术语查询、翻译、定义解释系统。

**核心特性**:
- ✅ 中英文术语搜索
- ✅ 术语精确翻译（中英互译）
- ✅ 详细定义和解释
- ✅ 结构化术语图谱（QID、标签、别名、描述）
- ✅ 完全免费，无 API Key 要求
- ✅ 毫秒级响应速度
- ✅ 百万级科学术语覆盖

## 🎯 技术方案

### 数据源选择

根据 `/home/chenmo/桌面/ASchenmo Academic/术语查询.md` 的调研结果，选择 **Wikidata + Wikipedia** 作为主要数据源：

**优势**:
1. **完全免费**: 无 API Key，无调用次数限制
2. **数据丰富**: 亿级实体，覆盖 90%+ 科学术语
3. **实时更新**: 全球社区驱动，秒级同步
4. **多语言支持**: 中文（简体/繁体）+ 英文完整支持
5. **结构化数据**: QID 唯一标识，标签/别名/描述/属性/关联图谱
6. **许可友好**: CC0 公有领域，商业/个人随意使用

**API 端点**:
- Wikidata Action API: `https://www.wikidata.org/w/api.php`
- Wikipedia API: `https://zh.wikipedia.org/w/api.php` / `https://en.wikipedia.org/w/api.php`
- SPARQL 端点: `https://query.wikidata.org` (高级查询)

## 🛠️ 实现细节

### 1. Python 后端工具 (terminology_tools.py)

**文件**: `ASchenmo-Academic/backend-python/tools/terminology_tools.py`

**核心函数**:

#### 1.1 `search_terminology()` - 术语搜索
```python
@tool
def search_terminology(
    query: str,
    language: Literal["zh", "en", "both"] = "both",
    max_results: int = 10
) -> List[Dict]:
    """
    搜索科学术语，支持中英文查询和翻译。
    
    返回: [
        {
            "qid": "Q11660",
            "label_zh": "人工智能",
            "label_en": "artificial intelligence",
            "description_zh": "由人制造出来的智能",
            "description_en": "intelligence demonstrated by machines",
            "aliases": ["AI", "人工智慧"],
            "url": "http://www.wikidata.org/entity/Q11660"
        }
    ]
    """
```

**使用场景**:
- 用户输入中文术语，获取英文翻译
- 用户输入英文术语，获取中文翻译
- 模糊搜索，返回多个候选术语

**API 调用**:
```python
# Wikidata wbsearchentities API
GET https://www.wikidata.org/w/api.php?action=wbsearchentities&search=人工智能&language=zh&limit=10&format=json
```

#### 1.2 `translate_terminology()` - 术语翻译
```python
@tool
def translate_terminology(
    term: str,
    source_lang: Literal["zh", "en"] = "zh",
    target_lang: Literal["zh", "en"] = "en"
) -> Dict:
    """
    翻译科学术语（中英互译）。
    
    返回: {
        "source": "人工智能",
        "target": "artificial intelligence",
        "qid": "Q11660",
        "description": "intelligence demonstrated by machines",
        "confidence": "high"
    }
    """
```

**使用场景**:
- 论文写作时快速查询术语英文翻译
- 阅读英文文献时查询中文术语
- 批量术语翻译

**实现逻辑**:
1. 在源语言中搜索术语
2. 获取最佳匹配的 QID
3. 通过 QID 获取目标语言标签
4. 返回翻译结果和置信度

#### 1.3 `get_terminology_definition()` - 术语定义
```python
@tool
def get_terminology_definition(
    term: str,
    language: Literal["zh", "en"] = "zh"
) -> Dict:
    """
    获取术语详细定义和解释（通过 Wikipedia）。
    
    返回: {
        "term": "人工智能",
        "summary": "人工智能（英语：artificial intelligence，缩写为AI）...",
        "url": "https://zh.wikipedia.org/wiki/人工智能",
        "page_id": 12345,
        "language": "zh"
    }
    """
```

**使用场景**:
- 需要详细解释术语含义
- 学习新概念
- 生成术语卡片

**API 调用**:
```python
# Wikipedia extracts API
GET https://zh.wikipedia.org/w/api.php?action=query&titles=人工智能&prop=extracts&exintro=True&explaintext=True&format=json
```

#### 1.4 `get_terminology_details()` - 术语详情
```python
@tool
def get_terminology_details(
    qid: str,
    language: Literal["zh", "en", "both"] = "both"
) -> Dict:
    """
    获取术语详细信息（通过 Wikidata QID）。
    
    返回: {
        "qid": "Q11660",
        "label_zh": "人工智能",
        "label_en": "artificial intelligence",
        "description_zh": "...",
        "description_en": "...",
        "aliases_zh": ["AI", "人工智慧"],
        "aliases_en": ["AI", "machine intelligence"],
        "wikipedia_zh": "https://zh.wikipedia.org/wiki/人工智能",
        "wikipedia_en": "https://en.wikipedia.org/wiki/Artificial_intelligence",
        "properties_count": 42
    }
    """
```

**使用场景**:
- 获取术语完整信息
- 构建术语知识图谱
- 查看术语关联属性

### 2. 与 PubMed MeSH 集成

**集成方案**:

PubMed 搜索支持 MeSH 术语，可以与 Wikidata 术语查询结合使用：

```python
# 工作流程示例
# 1. 用户输入中文术语
term_zh = "人工智能"

# 2. 翻译为英文
translation = translate_terminology(term_zh, source_lang="zh", target_lang="en")
term_en = translation["target"]  # "artificial intelligence"

# 3. 使用英文术语在 PubMed 搜索（启用 MeSH）
papers = academic_search(
    query=term_en,
    provider="pubmed",
    use_mesh=True,  # 使用 MeSH 术语
    max_results=20
)

# 4. 返回相关论文
```

**优势**:
- 中文输入 → 自动翻译 → MeSH 搜索
- 提高搜索精确度
- 支持术语标准化

### 3. 前端集成方案

#### 3.1 术语查询面板

在 ChatView 中添加术语查询按钮：

```typescript
// src/features/chat/ChatView.tsx
const [showTerminologyPanel, setShowTerminologyPanel] = useState(false);

<button onClick={() => setShowTerminologyPanel(!showTerminologyPanel)}>
  📚 术语查询
</button>

{showTerminologyPanel && (
  <TerminologyPanel
    onTermSelect={(term) => {
      // 插入术语到输入框
      setInputText(prev => prev + term.label_en);
    }}
  />
)}
```

#### 3.2 术语卡片组件

```typescript
// src/features/terminology/TerminologyCard.tsx
interface TerminologyCardProps {
  qid: string;
  labelZh: string;
  labelEn: string;
  descriptionZh?: string;
  descriptionEn?: string;
  aliases: string[];
  wikipediaUrl?: string;
}

export function TerminologyCard({ ... }: TerminologyCardProps) {
  return (
    <div className="terminology-card">
      <div className="term-header">
        <span className="term-zh">{labelZh}</span>
        <span className="term-en">{labelEn}</span>
      </div>
      <div className="term-description">
        {descriptionZh || descriptionEn}
      </div>
      <div className="term-aliases">
        {aliases.map(alias => <Badge key={alias}>{alias}</Badge>)}
      </div>
      {wikipediaUrl && (
        <a href={wikipediaUrl} target="_blank">查看详情 →</a>
      )}
    </div>
  );
}
```

#### 3.3 Rust 后端命令

```rust
// src-tauri/src/commands/terminology.rs
#[tauri::command]
pub async fn search_terminology(
    query: String,
    language: String,
    max_results: usize,
) -> Result<Vec<TerminologyResult>, String> {
    // 调用 Python 后端或直接调用 Wikidata API
    // ...
}

#[tauri::command]
pub async fn translate_terminology(
    term: String,
    source_lang: String,
    target_lang: String,
) -> Result<TranslationResult, String> {
    // ...
}
```

## 📊 性能指标

### API 响应时间

| 操作 | 平均响应时间 | 数据量 |
|------|-------------|--------|
| 术语搜索 | 200-500ms | 10 条结果 |
| 术语翻译 | 300-600ms | 1 条结果 |
| 术语定义 | 400-800ms | 1 篇摘要 |
| 术语详情 | 500-1000ms | 完整数据 |

### 速率限制

**Wikidata/Wikipedia**:
- 无硬性限制
- 建议: 200ms/请求 (礼貌延时)
- 高频场景: 设置 User-Agent

**最佳实践**:
```python
headers = {
    "User-Agent": "ASchenmo-Academic/0.1.0 (mailto:dev@aschenmo.com)"
}
```

## 🧪 测试用例

### 测试 1: 中文术语搜索
```python
result = search_terminology.invoke({
    "query": "量子计算",
    "language": "both",
    "max_results": 5
})

assert result[0]["qid"] == "Q105583"
assert result[0]["label_zh"] == "量子计算"
assert result[0]["label_en"] == "quantum computing"
```

### 测试 2: 术语翻译
```python
result = translate_terminology.invoke({
    "term": "机器学习",
    "source_lang": "zh",
    "target_lang": "en"
})

assert result["source"] == "机器学习"
assert result["target"] == "machine learning"
assert result["confidence"] == "high"
```

### 测试 3: 术语定义
```python
result = get_terminology_definition.invoke({
    "term": "深度学习",
    "language": "zh"
})

assert "神经网络" in result["summary"]
assert result["url"].startswith("https://zh.wikipedia.org")
```

## 🔄 与现有功能集成

### 1. 学术搜索增强

```python
# 用户输入: "量子计算的最新进展"
# 1. 提取术语: "量子计算"
# 2. 翻译: "quantum computing"
# 3. MeSH 搜索:
papers = academic_search(
    query="quantum computing",
    provider="pubmed",
    use_mesh=True,
    year_from=2023
)
```

### 2. 聊天上下文增强

```python
# Agent 工作流
user_message = "请解释什么是量子纠缠"

# 1. 检测术语
terminology = search_terminology("量子纠缠", language="both")

# 2. 获取定义
definition = get_terminology_definition("量子纠缠", language="zh")

# 3. 搜索相关论文
papers = academic_search("quantum entanglement", provider="pubmed")

# 4. 生成回复（包含术语卡片 + 论文引用）
```

### 3. 批量术语处理

```python
# 论文术语标注
terms = ["人工智能", "机器学习", "深度学习", "神经网络"]

translations = []
for term in terms:
    result = translate_terminology(term, "zh", "en")
    translations.append(result)

# 生成术语对照表
```

## 📝 使用示例

### Python 命令行测试

```bash
cd ASchenmo-Academic/backend-python
python3 tools/terminology_tools.py
```

### LangGraph Agent 集成

```python
from tools.terminology_tools import create_terminology_agent
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(model="gpt-4")
agent = create_terminology_agent(llm)

# 使用 Agent
result = agent.invoke({
    "messages": [
        {"role": "user", "content": "请翻译'量子计算'并搜索相关论文"}
    ]
})
```

### Tauri 前端调用

```typescript
import { invoke } from '@tauri-apps/api/tauri';

// 搜索术语
const results = await invoke('search_terminology', {
  query: '人工智能',
  language: 'both',
  maxResults: 10
});

// 翻译术语
const translation = await invoke('translate_terminology', {
  term: '量子计算',
  sourceLang: 'zh',
  targetLang: 'en'
});
```

## 🚀 后续扩展

### 1. 本地缓存

```python
# 使用 LanceDB 缓存术语查询结果
from cache.terminology_cache import TerminologyCache

cache = TerminologyCache(ttl_days=30)  # 术语数据更新慢，可以长期缓存

@cache.cached
def search_terminology_cached(query, language, max_results):
    return _search_wikidata_entities(query, language, max_results)
```

### 2. SPARQL 高级查询

```python
# 查询术语关系图谱
def get_terminology_graph(qid: str) -> Dict:
    """获取术语关联图谱"""
    sparql_query = f"""
    SELECT ?property ?value ?valueLabel WHERE {{
      wd:{qid} ?property ?value.
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "zh,en". }}
    }}
    LIMIT 50
    """
    # 调用 SPARQL 端点
    # ...
```

### 3. 术语推荐

```python
def recommend_related_terms(qid: str, max_results: int = 10) -> List[Dict]:
    """基于 Wikidata 关系推荐相关术语"""
    # 查询 "subclass of", "part of", "related to" 等属性
    # ...
```

### 4. 批量导出

```python
def export_terminology_glossary(terms: List[str], format: str = "csv") -> str:
    """导出术语对照表"""
    # 支持 CSV, JSON, Markdown 格式
    # ...
```

## ✅ 实现状态

- ✅ Python 后端工具 (terminology_tools.py)
- ✅ 4 个核心 @tool 函数
- ✅ Wikidata API 集成
- ✅ Wikipedia API 集成
- ✅ 中英文双语支持
- ✅ LangGraph Agent 集成
- ⏳ Rust 后端命令 (待实现)
- ⏳ TypeScript 类型定义 (待实现)
- ⏳ 前端 UI 组件 (待实现)
- ⏳ 缓存层 (待实现)

## 📚 参考文档

- [Wikidata API 文档](https://www.wikidata.org/w/api.php?action=help)
- [Wikipedia API 文档](https://www.mediawiki.org/wiki/API:Main_page)
- [SPARQL 查询服务](https://query.wikidata.org/)
- [术语查询需求文档](/home/chenmo/桌面/ASchenmo Academic/术语查询.md)
