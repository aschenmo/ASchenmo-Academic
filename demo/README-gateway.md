# ASchenmo 统一网关（第一版）

该网关用于把 `demo/complete-demo.html` 的所有核心请求统一收敛到 `/v1/*`，并避免前端直接请求第三方接口。

## 1. 启动

```bash
cd /home/chenmo/桌面/ASchenmo\ Academic
python3 demo/proxy_server.py
```

默认监听：`127.0.0.1:8787`

可选环境变量：

- `AA_PROXY_HOST`：默认 `127.0.0.1`
- `AA_PROXY_PORT`：默认 `8787`
- `AA_PROXY_CORS_ORIGIN`：默认 `*`
- `AA_TAVILY_API_KEY`
- `AA_BRAVE_API_KEY`
- `AA_PERPLEXITY_API_KEY`

## 2. 前端 API 基址

`complete-demo.html` 新增：

- `window.AA_API_BASE`（优先）
- `localStorage['aa_api_base']`（次优先）
- 都没有时默认同域相对路径

示例（浏览器控制台）：

```js
localStorage.setItem('aa_api_base', 'http://127.0.0.1:8787');
location.reload();
```

## 3. 新增统一接口

- `GET /v1/health`
- `POST /v1/chat/completions`
- `POST /v1/retrieval/query`
- `POST /v1/citations/pubmed/search`
- `POST /v1/images/generate`
- `POST /v1/documents/parse`（multipart: `file` + `engine` + `apiKey` + `baseUrl`）
- `POST /v1/charts/convert`
- `POST /v1/charts/export`
- `GET /v1/jobs/{job_id}`
- `GET /v1/assets/{asset_id}`

## 4. 兼容保留接口

为避免一次改动过大，旧接口仍保留：

- `/chat/completions`
- `/api/proxy`
- `/api/get`
- `/api/search`
- `/api/mineru/*`
- `/api/paddle/ocr/*`

## 5. 注意事项

- 该版本的异步任务（`/v1/jobs/*`）先使用内存存储，进程重启后任务记录会丢失。
- 生产环境建议把 `jobs` 改成 Redis/PostgreSQL 持久化。
- 医学推理接口仍在下一阶段接入；图表导出与文档解析已接入 `/v1/*`。

## 6. 图表导出示例

```bash
curl -sS -X POST http://127.0.0.1:8787/v1/charts/export \
  -H 'Content-Type: application/json' \
  -d '{
    "format":"svg",
    "filename":"demo-figure.svg",
    "text":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"320\" height=\"120\"><text x=\"20\" y=\"70\" font-size=\"28\">ASchenmo Chart</text></svg>"
  }'
```

代码转 Plotly JSON：

```bash
curl -sS -X POST http://127.0.0.1:8787/v1/charts/convert \
  -H 'Content-Type: application/json' \
  -d '{
    "source_lang":"python",
    "source_code":"import matplotlib.pyplot as plt\nplt.plot([1,2,3],[2,4,3])\nplt.title(\"Demo\")",
    "provider":{"baseUrl":"https://api.siliconflow.cn/v1","apiKey":"YOUR_KEY"},
    "model":"deepseek-ai/DeepSeek-V3.2"
  }'
```
