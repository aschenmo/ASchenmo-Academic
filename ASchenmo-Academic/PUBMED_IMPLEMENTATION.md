# PubMed 学术数据库集成完成报告

## 📋 任务概述

为 ASchenmo Academic 添加 PubMed 学术数据库支持，实现多账号 API Key 轮询机制以避免速率限制。

## ✅ 完成内容

### 1. Rust 后端实现 (search.rs)

**文件**: `ASchenmo-Academic/src-tauri/src/commands/search.rs`

**新增功能**:
- ✅ `search_pubmed()` 函数 (~200 行)
- ✅ `parse_pubmed_abstracts()` 辅助函数 (~60 行)
- ✅ 全局原子计数器 `PUBMED_KEY_INDEX` 实现 Round-Robin 轮询
- ✅ **动态 API Key 发现**: 自动检测 `pubmed_1` 到 `pubmed_10`，支持任意数量账号
- ✅ 集成 NCBI E-utilities API:
  - **ESearch**: 搜索 PubMed 数据库获取 PMID 列表
  - **ESummary**: 批量获取文章元数据
  - **EFetch**: 获取完整 XML 包含摘要 ✨ NEW
- ✅ 解析 XML 响应提取论文信息:
  - 标题、作者、年份、期刊
  - DOI 提取 (从 `elocationid` 字段)
  - **摘要全文** (从 `<AbstractText>` 标签) ✨ NEW
  - 开放获取状态检测 (通过 PMC ID)
  - PDF 链接生成 (PMC 文章)

**技术细节**:
```rust
// Dynamic key discovery (supports 1-10 accounts)
for i in 1..=10 {
    let key_name = format!("pubmed_{}", i);
    if let Ok(key) = crate::core::keyring::get_api_key(&key_name) {
        if !key.is_empty() {
            api_keys.push(key);
### 2. Python 后端实现 (search_tools.py)

**文件**: `ASchenmo-Academic/backend-python/tools/search_tools.py`

**新增功能**:
- ✅ `_search_pubmed()` 函数 (~150 行)
- ✅ `_parse_pubmed_abstracts()` 辅助函数 (~30 行)
- ✅ 全局计数器 `_pubmed_key_counter` 实现轮询
- ✅ **动态环境变量检测**: 自动检测 `PUBMED_API_KEY_1` 到 `PUBMED_API_KEY_10`
- ✅ 与 Rust 后端相同的 API 调用逻辑 (ESearch + ESummary + EFetch)
- ✅ 支持 `oa_only` 过滤参数
- ✅ **正则表达式解析 XML 摘要** ✨ NEW

**技术细节**:
```python
# Dynamic key discovery (supports 1-10 accounts)
api_keys = []
for i in range(1, 11):
    key = os.getenv(f"PUBMED_API_KEY_{i}")
    if key:
        api_keys.append(key)

# Round-robin selection
api_key = api_keys[_pubmed_key_counter % len(api_keys)]
_pubmed_key_counter += 1

# Parse abstracts from XML using regex
abstract_matches = re.finditer(r"<AbstractText[^>]*>(.*?)</AbstractText>", article_block, re.DOTALL)
``` `_search_pubmed()` 函数 (~120 行)
- ✅ 全局计数器 `_pubmed_key_counter` 实现轮询
- ✅ 支持环境变量 `PUBMED_API_KEY_1` 和 `PUBMED_API_KEY_2`
- ✅ 与 Rust 后端相同的 API 调用逻辑
- ✅ 支持 `oa_only` 过滤参数

**技术细节**:
```python
# Global counter for key rotation
_pubmed_key_counter = 0

# Round-robin selection
api_key = api_keys[_pubmed_key_counter % len(api_keys)]
_pubmed_key_counter += 1
```

### 3. TypeScript 类型定义更新

**文件**: `ASchenmo-Academic/src/stores/useSettingsStore.ts`

**新增配置**:
```typescript
{
    id: 'pubmed',
    name: 'PubMed',
    icon: '🧬',
    color: '#dc2626',
    apiKey: '',
    baseUrl: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils',
    enabled: true,
    requiresKey: true,
    description: '生物医学文献数据库 - 36M+ 篇论文',
    apiKeyLink: 'https://www.ncbi.nlm.nih.gov/account/settings/',
}
```

### 4. 环境变量配置

**文件**: `ASchenmo-Academic/.env.example`
### Keyring 存储方式

在 Rust 后端，API Key 通过 `tauri-plugin-keyring` 存储:
- **动态发现**: 系统自动检测 `pubmed_1`, `pubmed_2`, ..., `pubmed_10`
- **支持任意数量**: 用户可以添加 1-10 个账号，系统自动轮询
- **示例配置**:
  - Key 1: `pubmed_1` → `01f95ea43fb7f41ca63d1c99976b1e7d3309`
  - Key 2: `pubmed_2` → `1c490ca25cd57f4966a442cce751eb0acd09`
  - Key 3: `pubmed_3` → (用户可选添加更多)

在 Python 后端，通过环境变量读取:
- **动态检测**: 自动扫描 `PUBMED_API_KEY_1` 到 `PUBMED_API_KEY_10`
### 1. 多账号轮询机制

**目的**: 避免单账号速率限制 (NCBI 限制: 10 requests/second with API key)

**实现方式**:
- 使用原子计数器 (Rust) / 全局计数器 (Python)
- Round-robin 算法自动切换账号
- 每次请求递增计数器，取模选择 Key
- **动态账号发现**: 自动检测所有配置的 `pubmed_*` keys (1-10)

**优势**:
- 支持任意数量账号 (1-10 个)
- 理论吞吐量线性增长 (N 账号 = N × 10 requests/second)
- 无需手动管理账号切换
### 2. 数据解析

**支持字段**:
- ✅ PMID (PubMed ID)
- ✅ 标题 (title)
- ✅ 作者列表 (authors)
- ✅ 发表年份 (year)
- ✅ 期刊名称 (journal)
- ✅ DOI (从 elocationid 提取)
- ✅ **摘要全文** (abstract_text, 从 EFetch XML `<AbstractText>` 标签) ✨ NEW
- ✅ 开放获取状态 (is_oa, 通过 PMC ID 判断)
- ✅ PDF 链接 (pdf_url, PMC 文章)

**不支持字段**:
- ❌ 引用次数 (citation_count) - PubMed 不提供此数据

**摘要解析技术**:
- Rust: 字符串操作解析 XML，支持多段落摘要 (`<AbstractText Label="BACKGROUND">`, `<AbstractText Label="METHODS">` 等)
- Python: 正则表达式 `re.finditer(r"<AbstractText[^>]*>(.*?)</AbstractText>", xml, re.DOTALL)`
- 自动合并多个 `<AbstractText>` 标签为完整摘要ring` 存储:
- Key 1: `pubmed_1` → `01f95ea43fb7f41ca63d1c99976b1e7d3309`
- Key 2: `pubmed_2` → `1c490ca25cd57f4966a442cce751eb0acd09`

在 Python 后端，通过环境变量读取:
- `PUBMED_API_KEY_1` → `01f95ea43fb7f41ca63d1c99976b1e7d3309`
- `PUBMED_API_KEY_2` → `1c490ca25cd57f4966a442cce751eb0acd09`

## 🎯 功能特性

### 1. 多账号轮询机制

**目的**: 避免单账号速率限制 (NCBI 限制: 10 requests/second with API key)

**实现方式**:
- 使用原子计数器 (Rust) / 全局计数器 (Python)
**双账号配置**:
- 理论最大: 20 requests/second
- 实际建议: 15 requests/second (留余量)

**多账号扩展**:
- 5 账号: 50 requests/second (推荐用于高并发场景)
- 10 账号: 100 requests/second (最大支持)
**优势**:
- 理论吞吐量翻倍 (2 账号 = 20 requests/second)
- 无需手动管理账号切换
- 线程安全 (Rust 使用 `AtomicUsize`)

### 2. 数据解析

**支持字段**:
- ✅ PMID (PubMed ID)
- ✅ 标题 (title)
- ✅ 作者列表 (authors)
- ✅ 发表年份 (year)
- ✅ 期刊名称 (journal)
- ✅ DOI (从 elocationid 提取)
- ✅ 开放获取状态 (is_oa, 通过 PMC ID 判断)
- ✅ PDF 链接 (pdf_url, PMC 文章)

**不支持字段** (ESummary 限制):
- ❌ 摘要 (abstract) - 需要使用 EFetch API
- ❌ 引用次数 (citation_count) - PubMed 不提供

### 3. 搜索选项

**支持参数**:
- `max_results`: 最大结果数量 (默认 10)
- `oa_only`: 仅返回开放获取论文 (通过 PMC ID 过滤)
- `year_from` / `year_to`: 年份范围过滤 (未实现，可扩展)

## 📊 API 速率限制

### NCBI E-utilities 限制

**无 API Key**:
- 3 requests/second
- 不推荐用于生产环境

**有 API Key**:
- 10 requests/second per key
- 推荐使用多账号轮询

**双账号配置**:
- 理论最大: 20 requests/second
- 实际建议: 15 requests/second (留余量)

## 🧪 测试建议

### 1. Rust 后端测试

```bash
cd ASchenmo-Academic/src-tauri
cargo test search_pubmed
```

### 2. Python 后端测试
## 🔧 后续扩展

### 1. ~~添加 EFetch 支持获取摘要~~ ✅ 已完成

已实现 EFetch API 调用，成功解析 XML 格式摘要。

### 2. 添加高级搜索过滤learning in medicine"

## 📈 性能优化建议

### 1. 缓存策略

建议在 `search_cache.py` 中为 PubMed 搜索添加缓存:
- TTL: 7 天 (学术论文更新较慢)
- 缓存键: `pubmed:{query}:{max_results}:{oa_only}`

### 2. 批量请求优化

当前实现已使用批量 API:
- ESearch: 一次获取所有 PMID
- ESummary: 批量获取元数据 (最多 500 个 ID)

### 3. 添加 MeSH 术语支持

```rust
// Search with MeSH terms
let query = format!("{}[MeSH Terms]", query);
```

### 4. 支持更多账号 (10+ 个)

当前限制为 10 个账号，如需更多可修改循环范围:
```rust
// Rust: 支持 20 个账号
for i in 1..=20 {
    let key_name = format!("pubmed_{}", i);
    // ...
}
```

```python
# Python: 支持 20 个账号
for i in range(1, 21):
    key = os.getenv(f"PUBMED_API_KEY_{i}")
    # ...
``` attempt in 0..3 {
| 文件路径 | 修改类型 | 行数变化 |
|---------|---------|---------|
| `src-tauri/src/commands/search.rs` | 新增函数 | +260 |
| `backend-python/tools/search_tools.py` | 新增函数 | +180 |
| `src/stores/useSettingsStore.ts` | 新增配置 | +12 |
| `.env.example` | 新增配置 | +4 |
| `backend-python/tests/test_search_tools.py` | 新增测试 | +100 |

**总计**: ~556 行新增代码
## 🎉 总结

PubMed 学术数据库已成功集成到 ASchenmo Academic，支持:
- ✅ **动态多账号轮询**: 支持 1-10 个账号，自动发现和轮询
- ✅ **完整摘要提取**: 通过 EFetch API 获取 XML 格式摘要
- ✅ 36M+ 生物医学文献检索
- ✅ 开放获取论文过滤
- ✅ PMC 全文 PDF 链接
- ✅ Rust + Python 双后端支持
- ✅ 前端 UI 配置界面
- ✅ 线程安全的并发访问

**关键改进**:
1. **摘要支持**: 从 ESummary (无摘要) 升级到 EFetch (完整摘要)
2. **灵活扩展**: 从硬编码 2 个账号升级到动态检测 1-10 个账号
3. **性能提升**: 支持高并发场景 (10 账号 = 100 req/s)

用户现在可以在学术搜索中使用 PubMed 数据库，系统会自动在所有配置的账号之间轮询以避免速率限制，并获取完整的论文摘要。
        api_key
    );
    // Parse XML to extract <AbstractText>
}
```

### 2. 添加高级搜索过滤

PubMed 支持复杂查询语法:
- `"machine learning"[Title]` - 标题搜索
- `2020:2025[PDAT]` - 发表日期范围
- `free full text[Filter]` - 仅 OA 文章

### 3. 添加 MeSH 术语支持

```rust
// Search with MeSH terms
let query = format!("{}[MeSH Terms]", query);
```

## ✅ 编译状态

**Rust 后端**:
```bash
✅ cargo check - 通过
✅ 无编译错误
✅ 无警告
```

**TypeScript 前端**:
```bash
✅ tsc --noEmit --skipLibCheck - 通过
⚠️  测试文件缺少 vitest 依赖 (不影响主功能)
```

## 📝 文件清单

| 文件路径 | 修改类型 | 行数变化 |
|---------|---------|---------|
| `src-tauri/src/commands/search.rs` | 新增函数 | +150 |
| `backend-python/tools/search_tools.py` | 新增函数 | +120 |
| `src/stores/useSettingsStore.ts` | 新增配置 | +12 |
| `.env.example` | 新增配置 | +4 |
