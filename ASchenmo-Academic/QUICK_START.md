# ASchenmo Academic - 快速开始指南

## 🚀 5 分钟快速启动

### 1. 安装依赖（首次运行）

```bash
# 进入项目目录
cd ASchenmo-Academic

# 安装前端依赖
npm install

# 安装 Python 依赖
cd backend-python
pip install -r requirements.txt
cd ..
```

### 2. 配置 API Keys

```bash
# 复制环境变量模板
cp .env.example .env

# 编辑配置文件
nano .env  # 或使用你喜欢的编辑器
```

**最小配置**（可选，不配置也能使用部分功能）:
```env
# PubMed（推荐配置，免费申请）
PUBMED_API_KEY_1=your_ncbi_api_key

# OpenAlex（可选，默认无需 Key）
OPENALEX_API_KEY=your_email@example.com

# Unpaywall（可选，默认无需 Key）
UNPAYWALL_EMAIL=your_email@example.com
```

### 3. 启动应用

```bash
# 开发模式
npm run tauri dev
```

---

## 📚 核心功能使用

### 功能 1: Web 搜索

**支持的搜索引擎**:
- Tavily Search
- Brave Search
- Perplexity AI
- Serper.dev

**使用方法**: 在聊天界面输入查询，系统自动调用搜索引擎

### 功能 2: 学术论文搜索

**支持的数据库**:
- OpenAlex（默认启用，无需 Key）
- Unpaywall（默认启用，无需 Key）
- CORE
- Semantic Scholar
- **PubMed**（推荐配置 API Key）

**使用方法**: 
```typescript
// 基础搜索
await searchAcademic({
  query: "machine learning",
  provider: "pubmed",
  maxResults: 20
});

// MeSH 术语搜索
await searchAcademic({
  query: "COVID-19",
  provider: "pubmed",
  useMesh: true,
  yearFrom: 2020,
  maxResults: 20
});
```

### 功能 3: 术语查询（完全免费）

**支持的功能**:
- 术语搜索（Wikidata）
- 术语翻译（中英互译）
- 术语定义（Wikipedia）
- 术语详情查询

**使用方法**:
1. 点击"📚 术语查询"按钮
2. 选择标签页（搜索/翻译/定义）
3. 输入术语并点击查询

**示例**:
```typescript
// 翻译中文术语
const translation = await translateTerminology({
  term: "量子计算",
  sourceLang: "zh",
  targetLang: "en"
});
// 结果: { target: "quantum computing", qid: "Q105583" }

// 获取定义
const definition = await getTerminologyDefinition({
  term: "人工智能",
  language: "zh"
});
// 结果: { summary: "人工智能是...", url: "https://zh.wikipedia.org/..." }
```

---

## 🔑 API Key 申请指南

### PubMed API Key（推荐）

1. 访问 [NCBI Account](https://www.ncbi.nlm.nih.gov/account/)
2. 注册账号（免费）
3. 进入 Settings → API Key Management
4. 创建新的 API Key
5. 复制 Key 到 `.env` 文件

**支持多账号**:
```env
PUBMED_API_KEY_1=first_key
PUBMED_API_KEY_2=second_key
PUBMED_API_KEY_3=third_key
# ... 最多 10 个
```

### 其他 API Keys（可选）

- **Tavily**: https://tavily.com/
- **Brave**: https://brave.com/search/api/
- **Perplexity**: https://www.perplexity.ai/
- **Serper**: https://serper.dev/
- **CORE**: https://core.ac.uk/services/api
- **Semantic Scholar**: https://www.semanticscholar.org/product/api

---

## 🎯 常见使用场景

### 场景 1: 中文术语 → 英文论文搜索

```typescript
// Step 1: 翻译术语
const translation = await translateTerminology({
  term: "深度学习",
  sourceLang: "zh",
  targetLang: "en"
});

// Step 2: 搜索论文
const papers = await searchAcademic({
  query: translation.target,  // "deep learning"
  provider: "pubmed",
  useMesh: true,
  maxResults: 20
});
```

### 场景 2: 高级过滤搜索

```typescript
// 搜索 2020-2025 年的开放获取论文
const papers = await searchAcademic({
  query: "quantum computing",
  provider: "pubmed",
  useMesh: true,
  oaOnly: true,
  yearFrom: 2020,
  yearTo: 2025,
  maxResults: 50
});
```

### 场景 3: 术语解释 + 相关论文

```typescript
// 并行获取定义和论文
const [definition, papers] = await Promise.all([
  getTerminologyDefinition({ term: "机器学习", language: "zh" }),
  searchAcademic({ query: "machine learning", provider: "pubmed" })
]);
```

---

## 🔧 故障排查

### 问题 1: 启动失败

**错误**: `ModuleNotFoundError: No module named 'lancedb'`

**解决**:
```bash
cd backend-python
pip install lancedb>=0.15.0
```

### 问题 2: PubMed 搜索失败

**可能原因**:
- 未配置 API Key
- API Key 限流（每秒 3 次请求）

**解决**:
1. 配置 API Key 到 `.env` 文件
2. 添加多个 API Key 以提高限额

### 问题 3: 术语查询无结果

**可能原因**:
- 术语拼写错误
- Wikidata 中不存在该术语

**解决**:
1. 检查拼写
2. 尝试使用不同语言（中文/英文）
3. 使用更通用的术语

---

## 📊 性能优化建议

### 1. 启用缓存

缓存已自动启用，无需配置。缓存文件位于：
- 搜索缓存: `backend-python/cache/search_db/`
- 术语缓存: `backend-python/cache/terminology_db/`

### 2. 多账号配置

配置多个 PubMed API Key 可以提高搜索速度：
```env
PUBMED_API_KEY_1=key1
PUBMED_API_KEY_2=key2
PUBMED_API_KEY_3=key3
```

### 3. 调整缓存 TTL

编辑缓存文件可以调整过期时间：
- 搜索缓存: 默认 7 天
- 术语缓存: 默认 30 天

---

## 📚 更多文档

- **完整实现总结**: `COMPLETE_IMPLEMENTATION_SUMMARY.md`
- **最终状态报告**: `FINAL_IMPLEMENTATION_STATUS.md`
- **交接总结**: `HANDOVER_SUMMARY.md`
- **PubMed 文档**: `PUBMED_IMPLEMENTATION.md`
- **术语查询文档**: `TERMINOLOGY_IMPLEMENTATION.md`
- **阶段报告**: `PHASE1_完成报告.md` - `PHASE8_完成报告.md`

---

## ✅ 检查清单

启动前确认：
- [ ] 已安装 Node.js 和 npm
- [ ] 已安装 Python 3.8+
- [ ] 已运行 `npm install`
- [ ] 已运行 `pip install -r requirements.txt`
- [ ] 已复制 `.env.example` 到 `.env`
- [ ] （可选）已配置 PubMed API Key

---

## 🎉 开始使用

```bash
# 启动应用
npm run tauri dev

# 在应用中:
# 1. 点击"设置"配置搜索引擎
# 2. 在聊天界面输入查询
# 3. 点击"📚 术语查询"使用术语功能
```

祝使用愉快！🚀
