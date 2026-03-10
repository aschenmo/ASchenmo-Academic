# ASchenmo Academic - Python Backend Sidecar

Python 侧车服务，提供 LangGraph 搜索工具和 LanceDB 缓存层。

## 功能特性

### 1. LangGraph 搜索工具 (`tools/search_tools.py`)

提供 `@tool` 装饰的搜索函数，可直接集成到 LangGraph Agent：

- **web_search**: 联网实时检索
  - 支持: Tavily, Brave, Perplexity, Serper
  - 参数: query, provider, max_results
  
- **academic_search**: 学术论文检索
  - 支持: OpenAlex, Unpaywall, CORE, Semantic Scholar
  - 参数: query, provider, max_results, oa_only

### 2. LanceDB 缓存层 (`cache/search_cache.py`)

智能搜索结果缓存，支持：

- **7 天 TTL**: 自动过期清理
- **语义去重**: 使用 sentence-transformers 进行相似查询匹配
- **缓存统计**: 命中率、查询次数等指标
- **并发安全**: 支持多进程访问

### 3. Agent 示例 (`agent_example.py`)

演示如何创建和使用搜索 Agent：

- Simple ReAct Agent: 基础 LangGraph Agent
- Cached Search Agent: 带缓存的自定义 Agent
- Cache Maintenance: 缓存维护示例

## 安装依赖

```bash
cd backend-python
pip install -r requirements.txt
```

### 核心依赖

```
langgraph>=1.0.0          # AI Agent 框架
langchain-core>=0.1.0     # LangChain 核心
tavily-python>=0.5.0      # Tavily 搜索
httpx>=0.27.0             # HTTP 客户端
lancedb>=0.15.0           # 向量数据库
sentence-transformers>=2.2.0  # 语义嵌入
```

## 环境变量配置

创建 `.env` 文件或设置环境变量：

```bash
# LLM API
export OPENAI_API_KEY=your-openai-key
export DEFAULT_MODEL=gpt-4o-mini

# Web Search APIs
export TAVILY_API_KEY=your-tavily-key
export BRAVE_API_KEY=your-brave-key
export PERPLEXITY_API_KEY=your-perplexity-key
export SERPER_API_KEY=your-serper-key

# Academic Search APIs
export OPENALEX_API_KEY=your-openalex-key  # Optional
export OPENALEX_EMAIL=your-email@example.com
export UNPAYWALL_EMAIL=your-email@example.com
export CORE_API_KEY=your-core-key
export SEMANTIC_SCHOLAR_API_KEY=your-s2-key  # Optional
```

## 使用示例

### 1. 直接调用搜索工具

```python
from tools.search_tools import web_search, academic_search

# Web search
results = web_search.invoke({
    "query": "AI Agent frameworks 2026",
    "provider": "tavily",
    "max_results": 5
})

# Academic search
papers = academic_search.invoke({
    "query": "Transformer architecture",
    "provider": "openalex",
    "max_results": 10,
    "oa_only": True
})
```

### 2. 使用缓存包装器

```python
from cache.search_cache import cached_web_search, cached_academic_search

# Cached web search (7-day TTL)
results = cached_web_search("AI Agent", "tavily", max_results=5)

# Cached academic search
papers = cached_academic_search("Transformer", "openalex", max_results=10)
```

### 3. 创建 LangGraph Agent

```python
from tools.search_tools import create_search_agent
from langchain_openai import ChatOpenAI

llm = ChatOpenAI(model="gpt-4o-mini")
agent = create_search_agent(llm)

# Run agent
result = agent.invoke({
    "messages": [{"role": "user", "content": "What are the latest AI trends?"}]
})
```

### 4. 自定义 Agent 工作流

```python
from langgraph.graph import StateGraph, END
from tools.search_tools import web_search, academic_search

workflow = StateGraph(AgentState)

# Add nodes
workflow.add_node("search", search_node)
workflow.add_node("academic", academic_node)
workflow.add_node("synthesize", synthesize_node)

# Define edges
workflow.set_entry_point("search")
workflow.add_edge("search", "academic")
workflow.add_edge("academic", "synthesize")
workflow.add_edge("synthesize", END)

agent = workflow.compile()
```

## 运行示例

```bash
# 设置 API Keys
export OPENAI_API_KEY=your-key
export TAVILY_API_KEY=your-key
export OPENALEX_EMAIL=your-email

# 运行示例
python agent_example.py
```

## 缓存管理

### 查看缓存统计

```python
from cache.search_cache import get_cache

cache = get_cache()
stats = cache.get_stats()
print(stats)
# Output: {'hits': 10, 'misses': 5, 'evictions': 2, 'hit_rate': 0.67, 'total_queries': 15}
```

### 清理过期缓存

```python
from cache.search_cache import run_cache_maintenance

run_cache_maintenance()
# Output: [SearchCache] Evicted 12 expired entries
```

### 清空所有缓存

```python
from cache.search_cache import get_cache

cache = get_cache()
cache.clear()
```

## 测试

### 测试搜索工具

```bash
python tools/search_tools.py
```

### 测试缓存

```bash
python cache/search_cache.py
```

### 测试 Agent

```bash
python agent_example.py
```

## 架构说明

```
backend-python/
├── tools/
│   ├── __init__.py
│   └── search_tools.py          # LangGraph 搜索工具
├── cache/
│   ├── __init__.py
│   └── search_cache.py          # LanceDB 缓存层
├── agent_example.py             # Agent 使用示例
├── requirements.txt             # Python 依赖
└── README.md                    # 本文档
```

## 性能优化

### 缓存命中率优化

1. **语义相似度阈值**: 调整 `similarity_threshold` (默认 0.85)
2. **缓存预热**: 预先缓存常见查询
3. **定期维护**: 定时清理过期缓存

```python
# 调整相似度阈值
cached = cache.get(query, provider, similarity_threshold=0.75)

# 缓存预热
common_queries = ["AI Agent", "Transformer", "LLM"]
for q in common_queries:
    cached_web_search(q, "tavily")
```

### 并发控制

```python
import asyncio
from concurrent.futures import ThreadPoolExecutor

# 限制并发搜索请求
executor = ThreadPoolExecutor(max_workers=3)

async def search_concurrent(queries):
    loop = asyncio.get_event_loop()
    tasks = [
        loop.run_in_executor(executor, cached_web_search, q, "tavily")
        for q in queries
    ]
    return await asyncio.gather(*tasks)
```

## 故障排查

### 1. LanceDB 初始化失败

```bash
# 确保目录存在
mkdir -p ~/.ASchenmo-Academic/lancedb

# 检查权限
chmod 755 ~/.ASchenmo-Academic/lancedb
```

### 2. Sentence Transformers 下载慢

```bash
# 使用国内镜像
export HF_ENDPOINT=https://hf-mirror.com
```

### 3. API Key 错误

```bash
# 检查环境变量
echo $TAVILY_API_KEY
echo $OPENALEX_EMAIL

# 测试 API 连接
python -c "from tools.search_tools import web_search; print(web_search.invoke({'query': 'test', 'provider': 'tavily'}))"
```

## 集成到 Tauri 应用

Python 侧车可以通过以下方式与 Tauri 前端集成：

1. **HTTP API**: 使用 FastAPI 暴露搜索接口
2. **IPC 调用**: Tauri 通过 subprocess 调用 Python 脚本
3. **共享缓存**: 前端和 Python 共享 LanceDB 缓存

详见主项目 README。

## 许可证

MIT License

## 贡献

欢迎提交 Issue 和 Pull Request！
