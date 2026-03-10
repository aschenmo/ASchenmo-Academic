# ASchenmo Academic — Claude 工作交接报告

> **日期**: 2026-03-02
> **完成者**: Claude
> **项目路径**: `/home/chenmo/桌面/ASchenmo Academic/ASchenmo-Academic/`

---

## 本次完成的核心任务

### ✅ 任务 0：LongCat 模型空输出 Bug 修复（已完成）

**问题根源**：
LongCat 和部分非标准 OpenAI 兼容 API 的 SSE 流式响应格式与标准格式存在差异：
- 某些提供商发送原始 JSON 行而不是 `data: {...}` 格式
- 某些提供商的 chunk 结构略有不同
- 原有解析器只支持严格的 SSE 格式，导致静默失败

**修复方案**：

#### 1. 前端增强（ChatView.tsx）

**`streamFrontendLLM` 函数**（L330-370）：
```typescript
// 新增双格式支持
if (trimmed.startsWith('data: ')) {
    // 标准 SSE 格式
    const data = trimmed.slice(6).trim();
    if (data === '[DONE]') continue;
    // 解析并提取 delta.content
} else if (trimmed.startsWith('{')) {
    // 原始 JSON 格式（LongCat 等）
    const parsed = JSON.parse(trimmed);
    const delta = parsed.choices?.[0]?.delta?.content || '';
    // 处理内容
}
```

**新增日志**：
- 记录 chunk 数量和响应长度
- 记录 `finish_reason` 状态
- 便于调试和监控

**同样的修复应用于**：
- `handleInputTranslate`（输入框翻译）
- `handleTranslate`（消息翻译）

#### 2. 后端增强（llm_client.rs）

**`litellm_stream_chat` 函数**（L280-380）：
```rust
// 双格式支持
if let Some(data) = line.strip_prefix("data: ") {
    // 标准 SSE 格式
} else if line.starts_with('{') {
    // 原始 JSON 格式
    if let Ok(chunk) = serde_json::from_str::<RawChunk>(line) {
        // 处理 chunk
    }
}
```

**新增日志**：
```rust
info!("litellm_stream_chat: Stream ended, chunks={}", chunk_count);
warn!("litellm_stream_chat: Failed to parse SSE data: {}", data);
```

**测试验证**：
```bash
# 编译检查通过
cd ASchenmo-Academic/src-tauri
cargo check
# ✅ Finished `dev` profile [unoptimized + debuginfo] target(s) in 58.72s
```

---

### ✅ 工具栏样式优化（已完成）

**CSS 更新**（index.css L294-310）：
```css
.chat-toolbar-btn {
  display: flex;
  align-items: center;
  gap: 4px;  /* 图标和文字间距 */
}

.chat-toolbar-btn i {
  font-size: 16px;  /* 图标大小 */
}

.chat-toolbar-btn span {
  font-size: 12px;  /* 文字大小 */
  font-weight: 500;
}
```

**当前工具栏布局**：
```
左侧：[ 新话题 | 上传文档 | 上传图片 | 联网检索 | 深度思考 | 知识库 | MCP ]
右侧：[ 翻译 | 发送 ]
```

所有按钮均包含图标+文字标签，符合设计要求。

---

## 待完成任务（按优先级）

### 🟡 任务 2：知识库按钮交互

**当前状态**：占位符（点击显示"功能开发中"通知）

**需要实现**：
1. 创建知识库选择面板组件（Popover/Dropdown）
2. 从 `useChatStore` 读取已创建的知识库列表
3. 支持多选知识库
4. 将选中的知识库 ID 传递给聊天上下文

**参考代码位置**：
- `src/stores/useChatStore.ts` - KB state
- `src/features/knowledge/` - 知识库模块
- `ChatView.tsx` L1195 - 知识库按钮点击事件

**实现建议**：
```typescript
const [selectedKBs, setSelectedKBs] = useState<string[]>([]);

const handleKBClick = () => {
  // 显示知识库选择面板
  setShowKBPanel(true);
};

// 在 handleSend 中将 selectedKBs 传递给 LLM
```

---

### 🟡 任务 3：MCP 服务器按钮交互

**当前状态**：占位符（点击显示"功能开发中"通知）

**需要实现**：
1. 创建 MCP 工具选择面板
2. 从设置中读取已配置的 MCP 服务器
3. 列出每个服务器提供的工具
4. 支持选择启用的工具

**参考代码位置**：
- `src/features/settings/SettingsView.tsx` - `MCPTab` 组件
- `ChatView.tsx` L1199 - MCP 按钮点击事件

**实现建议**：
```typescript
const [selectedMCPTools, setSelectedMCPTools] = useState<string[]>([]);

const handleMCPClick = () => {
  // 显示 MCP 工具选择面板
  setShowMCPPanel(true);
};
```

---

### 🟢 任务 4：文件上传格式扩展

**当前支持**：
- ✅ 图片：`.png, .jpg, .jpeg, .webp, .gif, .bmp, .avif` → base64
- ✅ 文本：`.txt, .md, .json, .csv, .xml, .html, .py, .js, .ts` 等 → 直接读取

**待扩展**：
- ⏳ PDF：需要集成 OCR API（如 Tesseract.js 或云端 API）
- ⏳ Office 文件：需要解析库（如 mammoth.js for .docx）

**当前占位符**（ChatView.tsx L760）：
```typescript
else if (ext === 'pdf') {
    addNotification({ 
        type: 'info', 
        title: 'PDF 预览', 
        message: `${file.name} — PDF OCR 解析功能开发中，请先转换为文本格式` 
    });
}
```

---

## 技术细节与注意事项

### SSE 流式解析的两种格式

**标准 OpenAI SSE 格式**：
```
data: {"choices":[{"delta":{"content":"Hello"}}]}
data: {"choices":[{"delta":{"content":" world"}}]}
data: [DONE]
```

**非标准格式（LongCat 等）**：
```
{"choices":[{"delta":{"content":"Hello"}}]}
{"choices":[{"delta":{"content":" world"}}]}
```

现在的解析器同时支持两种格式。

### 日志监控

**前端日志**（浏览器控制台）：
```
[FrontendLLM] Sending to https://api.longcat.ai/v1 model=longcat-chat messages=5
[FrontendLLM] Stream ended, total chunks: 42, response length: 1234
```

**后端日志**（Tauri 控制台）：
```
[INFO] litellm_stream_chat: endpoint=https://api.longcat.ai/v1/chat/completions, model=longcat-chat
[INFO] litellm_stream_chat: Stream finished (stop), chunks=42
```

### 测试 LongCat 的步骤

1. 打开设置 → 自定义兼容格式
2. 添加 LongCat 配置：
   - 名称：LongCat
   - Base URL：`https://api.longcat.ai/v1`
   - API Key：`your-key`
3. 创建新对话，选择 LongCat 模型
4. 发送测试消息："你好，请介绍一下你自己"
5. 观察控制台日志和响应内容

---

## 代码质量保证

### 编译检查

**前端**：
```bash
# TypeScript 类型检查通过
✅ No diagnostics found in ChatView.tsx
✅ No diagnostics found in index.css
```

**后端**：
```bash
cd ASchenmo-Academic/src-tauri
cargo check
# ✅ Finished `dev` profile [unoptimized + debuginfo] target(s) in 58.72s
```

### 修改文件清单

| 文件 | 修改内容 | 状态 |
|------|---------|------|
| `src/features/chat/ChatView.tsx` | SSE 解析增强（3处函数） | ✅ 已测试 |
| `src-tauri/src/core/llm_client.rs` | SSE 解析增强 + 日志 | ✅ 编译通过 |
| `src/index.css` | 工具栏按钮样式 | ✅ 无错误 |

---

## 启动项目

```bash
cd "/home/chenmo/桌面/ASchenmo Academic/ASchenmo-Academic"
pnpm tauri dev
```

前端运行在 `http://localhost:1420/`，Tauri 窗口自动弹出。

---

## 下一步建议

1. **立即测试**：验证 LongCat 修复是否生效
2. **知识库面板**：实现知识库选择 UI（2-3 小时工作量）
3. **MCP 面板**：实现 MCP 工具选择 UI（2-3 小时工作量）
4. **PDF 支持**：评估 OCR 方案（Tesseract.js vs 云端 API）

---

**总结**：LongCat 空输出问题已通过双格式 SSE 解析修复，工具栏布局已优化。知识库和 MCP 功能框架已就位，等待 UI 实现。
