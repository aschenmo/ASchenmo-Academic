# ASchenmo Academic

> 桌面端学术研究助手 — 基于 Tauri v2 + React 19 + LanceDB + AnythingLLM

## 技术栈

| 层级 | 技术 | 版本 |
|------|------|------|
| 桌面框架 | Tauri v2 | 2.10.2 |
| 前端 | React + Vite + TypeScript | 19 + 7 |
| 样式 | TailwindCSS 3 | 3.4 |
| 状态管理 | Zustand | 5.0 |
| 后端主进程 | Rust | 1.93 |
| 数据库 | SQLite (rusqlite) | 0.32 |
| 向量引擎 | LanceDB | Phase 2 |
| RAG/知识库 | AnythingLLM embed | Phase 2 |
| AI 侧车 | Python 3.12 + LangGraph | Phase 2+ |

## 功能模块

1. **ChatAgent** — RAG 智能对话 + PubMed 深度思考
2. **KnowledgeBase** — 文献管理 + PDF 双栏阅读 + 语义检索
3. **SciPlotAgent** — 自然语言 → 科研图表
4. **BioDiagramAgent** — 生物机制图绘制 (Draw.io)
5. **UpscaylService** — 图像超分辨率
6. **KnowledgeGraph** — 文献知识图谱
7. **ReviewAssistant** — 综述写作助手
8. **AcademicOrchestrator** — 多 Agent 编排器

## 开发

```bash
# 安装依赖
pnpm install

# 开发模式（热更新）
pnpm tauri dev

# 构建发布包
pnpm tauri build
```

## 数据存储

所有数据存储于 `~/.ASchenmo-Academic/`:
- `database.sqlite` — SQLite 关系型数据
- `lancedb/` — 向量数据
- `docs/` — PDF 文档
- `charts/` — 生成的图表
- `exports/` — 导出文件

## License

MIT
