#!/usr/bin/env python3
import json
import os
import sys
import time
import uuid
import base64
import mimetypes
from threading import Lock
from http.server import BaseHTTPRequestHandler, HTTPServer
from socketserver import ThreadingMixIn
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError


def _read_json(handler: BaseHTTPRequestHandler):
    length = int(handler.headers.get("Content-Length", "0") or "0")
    if length <= 0:
        return None
    raw = handler.rfile.read(length)
    try:
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return None


# --- Search API keys (from env) ---
_TAVILY_API_KEY = os.environ.get("AA_TAVILY_API_KEY", "").strip()
_BRAVE_API_KEY = os.environ.get("AA_BRAVE_API_KEY", "").strip()
_PERPLEXITY_API_KEY = os.environ.get("AA_PERPLEXITY_API_KEY", "").strip()

# --- In-memory async jobs store ---
_JOBS = {}
_JOBS_LOCK = Lock()
_ASSETS = {}
_ASSETS_LOCK = Lock()


def _new_request_id() -> str:
    return "req_" + uuid.uuid4().hex[:24]


def _new_job_id() -> str:
    return "job_" + uuid.uuid4().hex[:24]


def _set_job(job_id: str, data: dict):
    with _JOBS_LOCK:
        _JOBS[job_id] = data


def _get_job(job_id: str):
    with _JOBS_LOCK:
        return _JOBS.get(job_id)


def _set_asset(asset_id: str, data: dict):
    with _ASSETS_LOCK:
        _ASSETS[asset_id] = data


def _get_asset(asset_id: str):
    with _ASSETS_LOCK:
        return _ASSETS.get(asset_id)


def _search_tavily(query: str, limit: int, api_key: str = ""):
    """Tavily Search API — optimized for AI, returns structured results."""
    key = api_key or _TAVILY_API_KEY
    if not key:
        raise RuntimeError("Missing Tavily API key")
    payload = json.dumps({
        "query": query,
        "max_results": limit,
        "search_depth": "basic",
        "include_answer": True,
        "include_raw_content": False
    }).encode("utf-8")
    req = Request(
        "https://api.tavily.com/search",
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {key}",
        },
        data=payload,
    )
    with urlopen(req, timeout=12) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    results = []
    for r in data.get("results", [])[:limit]:
        results.append({
            "title": r.get("title", ""),
            "url": r.get("url", ""),
            "snippet": r.get("content", ""),
        })
    return results


def _search_brave(query: str, limit: int, api_key: str = ""):
    """Brave Search API — fallback, 2000 req/month free."""
    key = api_key or _BRAVE_API_KEY
    if not key:
        raise RuntimeError("Missing Brave API key")
    from urllib.parse import quote_plus
    url = f"https://api.search.brave.com/res/v1/web/search?q={quote_plus(query)}&count={limit}"
    req = Request(url, method="GET", headers={
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
        "X-Subscription-Token": key,
    })
    with urlopen(req, timeout=12) as resp:
        raw = resp.read()
        # Handle gzip
        if resp.headers.get("Content-Encoding") == "gzip":
            import gzip
            raw = gzip.decompress(raw)
        data = json.loads(raw.decode("utf-8"))
    results = []
    for r in data.get("web", {}).get("results", [])[:limit]:
        results.append({
            "title": r.get("title", ""),
            "url": r.get("url", ""),
            "snippet": r.get("description", ""),
        })
    return results


def _search_perplexity(query: str, limit: int, api_key: str = ""):
    """Perplexity Sonar API — AI-powered search with citations."""
    key = api_key or _PERPLEXITY_API_KEY
    if not key:
        raise RuntimeError("Missing Perplexity API key")
    payload = json.dumps({
        "model": "sonar",
        "messages": [{"role": "user", "content": query}],
        "max_tokens": 1024,
    }).encode("utf-8")
    req = Request(
        "https://api.perplexity.ai/chat/completions",
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {key}",
        },
        data=payload,
    )
    with urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    answer = data.get("choices", [{}])[0].get("message", {}).get("content", "")
    citations = data.get("citations", [])
    results = []
    for i, url in enumerate(citations[:limit]):
        results.append({
            "title": f"来源 {i + 1}",
            "url": url,
            "snippet": "",
        })
    if answer:
        results.insert(0, {
            "title": "Perplexity AI 摘要",
            "url": "",
            "snippet": answer[:2000],
        })
    return results


def _web_search(query: str, limit: int = 5, engine: str = "", api_key: str = ""):
    """Search with specified engine, or try Tavily → Brave → Perplexity."""
    if engine == "tavily":
        return _search_tavily(query, limit, api_key), "tavily"
    if engine == "brave":
        return _search_brave(query, limit, api_key), "brave"
    if engine == "perplexity":
        return _search_perplexity(query, limit, api_key), "perplexity"

    # Auto: try all in order
    for name, fn in [("tavily", _search_tavily), ("brave", _search_brave), ("perplexity", _search_perplexity)]:
        try:
            results = fn(query, limit)
            if results:
                return results, name
        except Exception as e:
            print(f"[Search] {name} failed: {e}")

    return [], "none"


def _host_matches_blacklist(host: str, pattern: str) -> bool:
    host = (host or "").lower()
    pattern = (pattern or "").lower().strip()
    if not host or not pattern:
        return False
    if pattern.startswith("*."):
        return host == pattern[2:] or host.endswith("." + pattern[2:])
    if pattern.startswith("."):
        return host.endswith(pattern)
    return host == pattern or host.endswith("." + pattern)


def _apply_blacklist(results, blacklist):
    if not blacklist:
        return results
    blocked = [b.strip() for b in blacklist if b and b.strip()]
    if not blocked:
        return results
    filtered = []
    for r in results:
        try:
            host = urlparse(r.get("url", "")).hostname or ""
        except Exception:
            host = ""
        if host and any(_host_matches_blacklist(host, p) for p in blocked):
            continue
        filtered.append(r)
    return filtered


class ProxyHandler(BaseHTTPRequestHandler):
    server_version = "AAProxy/0.1"

    def _cors(self):
        cors_env = os.environ.get("AA_PROXY_CORS_ORIGIN", "")
        # 支持通配符 * （本地开发模式）
        if cors_env.strip() == "*" or not cors_env.strip():
            self.send_header("Access-Control-Allow-Origin", "*")
        else:
            allowed_origins = {o.strip() for o in cors_env.split(",") if o.strip()}
            origin = self.headers.get("Origin", "")
            if origin in allowed_origins:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            else:
                # 来源不在白名单，返回第一个，浏览器会拦截
                self.send_header("Access-Control-Allow-Origin", next(iter(allowed_origins), "*"))
                self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type,Authorization")
        self.send_header("Access-Control-Max-Age", "86400")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": True}).encode("utf-8"))
            return

        if self.path == "/v1/health":
            self._json_response(200, {"ok": True, "request_id": _new_request_id()})
            return

        if self.path.startswith("/v1/jobs/"):
            job_id = self.path.split("/v1/jobs/", 1)[1].split("?", 1)[0].strip()
            if not job_id:
                self._json_response(400, {"error": "Missing job id", "request_id": _new_request_id()})
                return
            self._v1_job_get(job_id)
            return

        if self.path.startswith("/v1/assets/"):
            asset_id = self.path.split("/v1/assets/", 1)[1].split("?", 1)[0].strip()
            if not asset_id:
                self._json_response(400, {"error": "Missing asset id", "request_id": _new_request_id()})
                return
            asset = _get_asset(asset_id)
            if not asset:
                self._json_response(404, {"error": "Asset not found", "request_id": _new_request_id()})
                return
            path = asset.get("path")
            if not path or not os.path.isfile(path):
                self._json_response(404, {"error": "Asset file missing", "request_id": _new_request_id()})
                return
            with open(path, "rb") as f:
                data = f.read()
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", asset.get("mime_type") or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Content-Disposition", f"attachment; filename=\"{asset.get('filename') or (asset_id + '.bin')}\"")
            self.end_headers()
            self.wfile.write(data)
            return

        # Web search: /api/search?q=<query>&limit=<n>&engine=<tavily|brave|perplexity>&apiKey=<key>&blacklist=a.com,*.b.com
        if self.path.startswith("/api/search?"):
            from urllib.parse import parse_qs
            qs = parse_qs(urlparse(self.path).query)
            query = qs.get("q", [None])[0]
            limit = int(qs.get("limit", ["5"])[0])
            engine = qs.get("engine", [""])[0]
            api_key = qs.get("apiKey", [""])[0]
            blacklist_raw = qs.get("blacklist", [""])[0]
            blacklist = [x.strip() for x in blacklist_raw.split(",")] if blacklist_raw else []
            if not query:
                self.send_response(400)
                self._cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"error": "Missing q param"}).encode("utf-8"))
                return
            try:
                results, source = _web_search(query, limit, engine, api_key)
                results = _apply_blacklist(results, blacklist)
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"results": results, "source": source}, ensure_ascii=False).encode("utf-8"))
            except Exception as e:
                self.send_response(500)
                self._cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
            return

        # Scrape page content: /api/scrape?url=<encoded_url>
        if self.path.startswith("/api/scrape?"):
            from urllib.parse import parse_qs
            import re as _re
            qs = parse_qs(urlparse(self.path).query)
            target = qs.get("url", [None])[0]
            if not target:
                self.send_response(400)
                self._cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"error": "Missing url param"}).encode("utf-8"))
                return
            try:
                req = Request(target, headers={"User-Agent": "Mozilla/5.0 (compatible; AABot/1.0)"})
                with urlopen(req, timeout=15) as resp:
                    html = resp.read().decode("utf-8", errors="replace")
                # Simple text extraction: strip tags
                text = _re.sub(r'<script[^>]*>[\s\S]*?</script>', '', html, flags=_re.I)
                text = _re.sub(r'<style[^>]*>[\s\S]*?</style>', '', text, flags=_re.I)
                text = _re.sub(r'<[^>]+>', ' ', text)
                text = _re.sub(r'\s+', ' ', text).strip()
                # Limit to ~4000 chars
                text = text[:4000]
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"content": text}, ensure_ascii=False).encode("utf-8"))
            except Exception as e:
                self.send_response(500)
                self._cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
            return

        # Generic GET proxy: /api/get?url=<encoded_url>&apiKey=<key>&headers=<json>
        if self.path.startswith("/api/get?"):
            from urllib.parse import parse_qs
            qs = parse_qs(urlparse(self.path).query)
            target_url = qs.get("url", [None])[0]
            api_key = qs.get("apiKey", [None])[0]
            extra_headers_json = qs.get("headers", [None])[0]

            if not target_url:
                self.send_response(400)
                self._cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"error": "Missing url param"}).encode("utf-8"))
                return

            headers = {}
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"
            if extra_headers_json:
                try:
                    headers.update(json.loads(extra_headers_json))
                except Exception:
                    pass

            try:
                req = Request(target_url, method="GET", headers=headers)
                with urlopen(req, timeout=60) as resp:
                    status = resp.status
                    ct = resp.headers.get("Content-Type", "application/json")
                    out = resp.read()
                self.send_response(status)
                self._cors()
                self.send_header("Content-Type", ct)
                self.end_headers()
                self.wfile.write(out)
            except HTTPError as e:
                out = e.read() if hasattr(e, "read") else b""
                self.send_response(e.code)
                self._cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(out or json.dumps({"error": str(e)}).encode("utf-8"))
            except Exception as e:
                self.send_response(502)
                self._cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
            return

        # Paddle OCR poll
        if self.path.startswith("/api/paddle/ocr/poll?"):
            self._handle_paddle_ocr_poll()
            return

        # MinerU poll
        if self.path.startswith("/api/mineru/poll?"):
            self._handle_mineru_poll()
            return

        # MinerU 图片服务: /api/mineru/images/<hash>/<filename>
        if self.path.startswith("/api/mineru/images/"):
            self._handle_mineru_image()
            return

        # MinerU extract-md: 下载 zip → 解压 → 返回 full.md + 图片
        if self.path.startswith("/api/mineru/extract-md?"):
            self._handle_mineru_extract_md()
            return

        self.send_response(404)
        self._cors()
        self.end_headers()

    def _handle_paddle_ocr_submit(self):
        """处理 Paddle OCR 提交：前端发 FormData，代理转发给 Paddle OCR API"""
        import requests as _req
        import re

        content_type = self.headers.get("Content-Type", "")
        content_length = int(self.headers.get("Content-Length", "0"))

        try:
            # 读取原始 body
            raw_body = self.rfile.read(content_length)

            # 从 Content-Type 提取 boundary
            m = re.search(r'boundary=(.+)', content_type)
            if not m:
                self._json_response(400, {"error": "Missing boundary in Content-Type"})
                return
            boundary = m.group(1).strip()
            if boundary.startswith('"') and boundary.endswith('"'):
                boundary = boundary[1:-1]

            # 手动解析 multipart/form-data
            parts = raw_body.split(("--" + boundary).encode())
            fields = {}
            file_bytes = None
            file_name = "upload.pdf"

            for part in parts:
                if not part or part.strip() in (b"", b"--", b"--\r\n"):
                    continue
                # 分离 header 和 body
                if b"\r\n\r\n" not in part:
                    continue
                header_section, body_section = part.split(b"\r\n\r\n", 1)
                # 去掉尾部 \r\n
                if body_section.endswith(b"\r\n"):
                    body_section = body_section[:-2]

                header_text = header_section.decode("utf-8", errors="replace")
                # 提取 name
                name_match = re.search(r'name="([^"]+)"', header_text)
                if not name_match:
                    continue
                field_name = name_match.group(1)

                # 检查是否是文件
                filename_match = re.search(r'filename="([^"]*)"', header_text)
                if filename_match:
                    file_name = filename_match.group(1) or "upload.pdf"
                    file_bytes = body_section
                else:
                    fields[field_name] = body_section.decode("utf-8", errors="replace")

            target_url = fields.get("targetUrl", "")
            api_key = fields.get("apiKey", "")
            model = fields.get("model", "PaddleOCR-VL-1.5")
            optional_payload = fields.get("optionalPayload", "{}")

            if not file_bytes:
                self._json_response(400, {"error": "Missing file field"})
                return
            if not target_url or not api_key:
                self._json_response(400, {"error": f"Missing targetUrl or apiKey. Got fields: {list(fields.keys())}"})
                return

            print(f"[Paddle OCR] file={file_name} size={len(file_bytes)} model={model} url={target_url}")

            # 转发给 Paddle OCR API
            resp = _req.post(
                target_url,
                headers={"Authorization": f"bearer {api_key}"},
                data={"model": model, "optionalPayload": optional_payload},
                files={"file": (file_name, file_bytes, "application/pdf")},
                timeout=60,
            )
            print(f"[Paddle OCR] upstream status={resp.status_code} body={resp.text[:500]}")

            self.send_response(resp.status_code)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(resp.content)

        except Exception as e:
            import traceback
            traceback.print_exc()
            print(f"[Paddle OCR] error: {e}")
            self._json_response(500, {"error": str(e)})

    def _handle_paddle_ocr_poll(self):
        """处理 Paddle OCR 轮询"""
        import requests as _req
        from urllib.parse import parse_qs

        qs = parse_qs(urlparse(self.path).query)
        job_id = qs.get("jobId", [None])[0]
        api_key = qs.get("apiKey", [None])[0]
        target_url = qs.get("targetUrl", [None])[0]

        if not job_id or not api_key or not target_url:
            self._json_response(400, {"error": "Missing jobId, apiKey or targetUrl"})
            return

        try:
            resp = _req.get(
                f"{target_url}/{job_id}",
                headers={"Authorization": f"bearer {api_key}"},
                timeout=30,
            )
            self.send_response(resp.status_code)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(resp.content)
        except Exception as e:
            print(f"[Paddle OCR Poll] error: {e}")
            self._json_response(500, {"error": str(e)})

    def _json_response(self, code, obj):
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if isinstance(obj, dict) and obj.get("request_id"):
            self.send_header("X-Request-Id", str(obj["request_id"]))
        self.end_headers()
        self.wfile.write(json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    def _public_base(self):
        proto = self.headers.get("X-Forwarded-Proto", "http")
        host = self.headers.get("Host", "127.0.0.1:8787")
        return f"{proto}://{host}"

    def _parse_multipart_form(self):
        import re
        content_type = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in content_type:
            return None, None, "Content-Type must be multipart/form-data"
        m = re.search(r'boundary=(.+)', content_type)
        if not m:
            return None, None, "Missing boundary in Content-Type"
        boundary = m.group(1).strip()
        if boundary.startswith('"') and boundary.endswith('"'):
            boundary = boundary[1:-1]

        content_length = int(self.headers.get("Content-Length", "0") or "0")
        if content_length <= 0:
            return None, None, "Empty body"
        raw_body = self.rfile.read(content_length)
        parts = raw_body.split(("--" + boundary).encode())
        fields = {}
        file_part = None
        for part in parts:
            if not part or part.strip() in (b"", b"--", b"--\r\n"):
                continue
            if b"\r\n\r\n" not in part:
                continue
            header_section, body_section = part.split(b"\r\n\r\n", 1)
            if body_section.endswith(b"\r\n"):
                body_section = body_section[:-2]
            header_text = header_section.decode("utf-8", errors="replace")
            name_match = re.search(r'name="([^"]+)"', header_text)
            if not name_match:
                continue
            field_name = name_match.group(1)
            filename_match = re.search(r'filename="([^"]*)"', header_text)
            if filename_match:
                file_name = filename_match.group(1) or "upload.pdf"
                file_part = {
                    "field_name": field_name,
                    "filename": file_name,
                    "content": body_section,
                }
            else:
                fields[field_name] = body_section.decode("utf-8", errors="replace")
        return fields, file_part, None

    def _submit_mineru_job(self, file_bytes, file_name, api_key, model_version="pipeline"):
        import hashlib
        import requests

        headers_auth = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        }
        data_id = hashlib.md5(file_name.encode()).hexdigest()[:16]
        batch_file_payload = json.dumps({
            "files": [{"name": file_name, "data_id": data_id}],
            "model_version": model_version,
        }).encode("utf-8")

        file_url_req = Request(
            f"{self._MINERU_API_BASE}/file-urls/batch",
            method="POST",
            headers=headers_auth,
            data=batch_file_payload,
        )
        with urlopen(file_url_req, timeout=30) as resp:
            file_url_data = json.loads(resp.read().decode("utf-8"))
        if file_url_data.get("code") != 0:
            raise RuntimeError(f"MinerU file-urls failed: {file_url_data}")

        data = file_url_data.get("data", {})
        presigned_url = ""
        object_name = ""
        batch_id = ""
        if isinstance(data, dict):
            batch_id = data.get("batch_id", "")
            for _, val in data.items():
                if isinstance(val, list) and val:
                    item = val[0]
                    if isinstance(item, dict):
                        presigned_url = item.get("presigned_url", "") or item.get("url", "")
                        object_name = item.get("object_name", "") or item.get("file_name", "") or item.get("name", "")
                    elif isinstance(item, str) and item.startswith("http"):
                        presigned_url = item
                        object_name = file_name
                    if presigned_url:
                        break
                elif isinstance(val, str) and val.startswith("http"):
                    presigned_url = val
                    object_name = file_name
                    break
        elif isinstance(data, list) and data:
            item = data[0]
            if isinstance(item, dict):
                presigned_url = item.get("presigned_url", "") or item.get("url", "")
                object_name = item.get("object_name", "") or item.get("file_name", "") or item.get("name", "")
            elif isinstance(item, str) and item.startswith("http"):
                presigned_url = item
                object_name = file_name

        if not presigned_url:
            raise RuntimeError(f"Cannot find presigned_url in MinerU response: {str(data)[:300]}")
        if not batch_id:
            raise RuntimeError("No batch_id in MinerU response")
        if not object_name:
            object_name = file_name

        upload_resp = requests.put(presigned_url, data=file_bytes, headers={}, timeout=120)
        if upload_resp.status_code not in (200, 201, 204):
            raise RuntimeError(f"MinerU file upload failed: HTTP {upload_resp.status_code}")
        return batch_id

    def _submit_paddle_job(self, file_bytes, file_name, api_key, target_url, model="PaddleOCR-VL-1.5", optional_payload=None):
        import requests
        optional_payload = optional_payload or {
            "useDocOrientationClassify": False,
            "useDocUnwarping": False,
            "useChartRecognition": False,
        }
        resp = requests.post(
            target_url,
            headers={"Authorization": f"bearer {api_key}"},
            data={"model": model, "optionalPayload": json.dumps(optional_payload, ensure_ascii=False)},
            files={"file": (file_name, file_bytes, "application/pdf")},
            timeout=120,
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Paddle submit failed: HTTP {resp.status_code} {resp.text[:240]}")
        data = resp.json()
        job_id = ((data.get("data") or {}).get("jobId")) or data.get("jobId")
        if not job_id:
            raise RuntimeError(f"Paddle submit missing jobId: {str(data)[:240]}")
        return job_id

    def _extract_mineru_markdown(self, zip_url, public_base):
        import io
        import zipfile
        import hashlib
        import tempfile
        import re
        import requests as _req

        resp = _req.get(zip_url, timeout=120, stream=True)
        if resp.status_code != 200:
            raise RuntimeError(f"Download zip failed: HTTP {resp.status_code}")
        zip_bytes = resp.content

        zip_hash = hashlib.md5(zip_url.encode()).hexdigest()[:12]
        markdown = ""
        md_dir = ""
        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
            names = zf.namelist()
            md_candidates = [n for n in names if n.endswith("full.md")] or [n for n in names if n.endswith(".md")]
            if md_candidates:
                md_name = md_candidates[0]
                md_dir = os.path.dirname(md_name)
                markdown = zf.read(md_name).decode("utf-8", errors="replace")
            else:
                json_candidates = [n for n in names if n.endswith("content_list.json")]
                if json_candidates:
                    content = zf.read(json_candidates[0]).decode("utf-8", errors="replace")
                    data = json.loads(content)
                    parts = []
                    for item in data:
                        if isinstance(item, dict) and item.get("text"):
                            parts.append(item["text"])
                        elif isinstance(item, str):
                            parts.append(item)
                    markdown = "\n\n".join(parts)
                    md_dir = os.path.dirname(json_candidates[0])
            if not markdown:
                raise RuntimeError("No markdown found in MinerU zip")

            img_extensions = {'.png', '.jpg', '.jpeg', '.gif', '.bmp', '.svg', '.webp', '.tiff'}
            img_dir = os.path.join(tempfile.gettempdir(), "mineru_images", zip_hash)
            os.makedirs(img_dir, exist_ok=True)
            for name in names:
                ext = os.path.splitext(name)[1].lower()
                if ext in img_extensions:
                    img_data = zf.read(name)
                    rel_path = name[len(md_dir) + 1:] if (md_dir and name.startswith(md_dir + "/")) else name
                    out_path = os.path.join(img_dir, rel_path)
                    os.makedirs(os.path.dirname(out_path), exist_ok=True)
                    with open(out_path, "wb") as f:
                        f.write(img_data)

        def replace_img_path(match):
            alt = match.group(1)
            img_path = match.group(2)
            clean_path = img_path.lstrip("./")
            new_url = f"{public_base}/api/mineru/images/{zip_hash}/{clean_path}"
            return f"![{alt}]({new_url})"

        markdown = re.sub(r'!\[([^\]]*)\]\(([^)]+)\)', replace_img_path, markdown)
        return markdown

    def _extract_paddle_markdown(self, json_url):
        req = Request(json_url, method="GET")
        with urlopen(req, timeout=120) as resp:
            content = resp.read().decode("utf-8", errors="replace")
        lines = content.strip().split("\n")
        parts = []
        for line in lines:
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except Exception:
                continue
            result = (row.get("result") or {})
            for item in result.get("layoutParsingResults", []):
                md_text = (((item or {}).get("markdown") or {}).get("text") or "").strip()
                if md_text:
                    parts.append(md_text)
        return "\n\n---\n\n".join(parts).strip()

    def _v1_charts_export(self, body):
        request_id = _new_request_id()
        fmt = (body.get("format") or "svg").strip().lower()
        filename = (body.get("filename") or f"chart-{int(time.time())}.{fmt}").strip()
        content_b64 = (body.get("content_base64") or "").strip()
        data_url = (body.get("data_url") or "").strip()
        text_content = body.get("text")
        chart_spec = body.get("chart")

        ext_map = {
            "svg": "svg",
            "png": "png",
            "jpg": "jpg",
            "jpeg": "jpeg",
            "pdf": "pdf",
            "json": "json",
        }
        if fmt not in ext_map:
            self._json_response(400, {"error": f"Unsupported format: {fmt}", "request_id": request_id})
            return
        ext = ext_map[fmt]

        try:
            data_bytes = b""
            mime_type = body.get("mime_type") or mimetypes.types_map.get(f".{ext}") or "application/octet-stream"

            if data_url.startswith("data:"):
                header, b64data = data_url.split(",", 1)
                if ";base64" in header:
                    data_bytes = base64.b64decode(b64data)
                else:
                    data_bytes = b64data.encode("utf-8")
                try:
                    mime_type = header[5:].split(";")[0] or mime_type
                except Exception:
                    pass
            elif content_b64:
                data_bytes = base64.b64decode(content_b64)
            elif text_content is not None:
                data_bytes = str(text_content).encode("utf-8")
            elif chart_spec is not None:
                # Fallback: export spec JSON for later rendering.
                data_bytes = json.dumps(chart_spec, ensure_ascii=False, indent=2).encode("utf-8")
                ext = "json"
                mime_type = "application/json"
            else:
                self._json_response(400, {"error": "Missing export content", "request_id": request_id})
                return

            if not data_bytes:
                self._json_response(400, {"error": "Empty export content", "request_id": request_id})
                return

            safe_name = filename.replace("/", "_").replace("\\", "_")
            if "." not in safe_name:
                safe_name = f"{safe_name}.{ext}"
            elif not safe_name.lower().endswith(f".{ext}"):
                safe_name = f"{safe_name.rsplit('.', 1)[0]}.{ext}"

            os.makedirs("/tmp/aa_exports", exist_ok=True)
            asset_id = "asset_" + uuid.uuid4().hex[:24]
            file_path = os.path.join("/tmp/aa_exports", f"{asset_id}.{ext}")
            with open(file_path, "wb") as f:
                f.write(data_bytes)

            _set_asset(asset_id, {
                "id": asset_id,
                "path": file_path,
                "mime_type": mime_type,
                "filename": safe_name,
                "size": len(data_bytes),
                "created_at": int(time.time()),
            })

            job_id = _new_job_id()
            base = self._public_base()
            _set_job(job_id, {
                "id": job_id,
                "kind": "chart_export",
                "status": "succeeded",
                "created_at": int(time.time()),
                "updated_at": int(time.time()),
                "result": {
                    "format": ext,
                    "asset_id": asset_id,
                    "download_url": f"{base}/v1/assets/{asset_id}",
                    "filename": safe_name,
                    "size": len(data_bytes),
                }
            })

            self._json_response(200, {
                "request_id": request_id,
                "job_id": job_id,
                "status": "succeeded",
                "result": {
                    "format": ext,
                    "asset_id": asset_id,
                    "download_url": f"{base}/v1/assets/{asset_id}",
                    "filename": safe_name,
                    "size": len(data_bytes),
                }
            })
        except Exception as e:
            self._json_response(500, {"error": str(e), "request_id": request_id})

    def _v1_charts_convert(self, body):
        request_id = _new_request_id()
        source_lang = (body.get("source_lang") or "python").strip().lower()
        source_code = (body.get("source_code") or "").strip()
        provider = body.get("provider") or {}
        if not source_code:
            self._json_response(400, {"error": "Missing source_code", "request_id": request_id})
            return

        base_url = (provider.get("baseUrl") or provider.get("url") or "").rstrip("/")
        api_key = (provider.get("apiKey") or provider.get("key") or "").strip()
        model = (body.get("model") or provider.get("model") or "").strip()
        if not base_url or not api_key or not model:
            self._json_response(400, {"error": "Missing provider.baseUrl/apiKey/model", "request_id": request_id})
            return

        system_prompt = (
            "你是科研绘图代码转换器。将用户给出的代码转换为 Plotly JSON 规范。"
            "只返回严格 JSON，不要 markdown，不要解释。"
            "JSON 结构必须为 {\"data\": [...], \"layout\": {...}}。"
        )
        user_prompt = (
            f"源语言: {source_lang}\n"
            "请将以下代码转换为 Plotly JSON:\n"
            f"{source_code}\n"
            "注意：\n"
            "1) 保留图表含义；2) 数值数组必须可执行；3) 标题和轴标签尽可能补全；4) 仅输出 JSON。"
        )

        target_url = f"{base_url}/chat/completions"
        payload = {
            "model": model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt}
            ],
            "temperature": 0.1,
            "stream": False,
            "max_tokens": 1800
        }

        try:
            with self._proxy_post_json(target_url, payload, api_key=api_key, extra_headers=None, stream=False) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                upstream = json.loads(raw)
            text = (((upstream.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
            if not text:
                self._json_response(502, {"error": "Empty model output", "request_id": request_id})
                return

            # Try strict JSON parse first, then fenced block extraction.
            chart_spec = None
            try:
                chart_spec = json.loads(text)
            except Exception:
                import re as _re
                m = _re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text, flags=_re.I)
                if m:
                    try:
                        chart_spec = json.loads(m.group(1))
                    except Exception:
                        chart_spec = None
            if not isinstance(chart_spec, dict):
                self._json_response(502, {
                    "error": "Model output is not valid JSON",
                    "request_id": request_id,
                    "raw_output": text[:1600]
                })
                return

            if "data" not in chart_spec:
                chart_spec["data"] = []
            if "layout" not in chart_spec:
                chart_spec["layout"] = {}

            self._json_response(200, {
                "request_id": request_id,
                "source_lang": source_lang,
                "chart": chart_spec
            })
        except HTTPError as e:
            out = e.read().decode("utf-8", errors="replace") if hasattr(e, "read") else str(e)
            self._json_response(e.code, {"error": out[:600], "request_id": request_id})
        except Exception as e:
            self._json_response(500, {"error": str(e), "request_id": request_id})

    def _proxy_post_json(self, target_url, payload, api_key="", extra_headers=None, stream=False):
        headers = {
            "Content-Type": "application/json",
        }
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        if isinstance(extra_headers, dict):
            headers.update(extra_headers)
        if stream:
            headers["Accept"] = "text/event-stream"

        req = Request(
            target_url,
            method="POST",
            headers=headers,
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        )
        timeout = 120 if stream else 30
        return urlopen(req, timeout=timeout)

    def _v1_chat(self, body):
        request_id = _new_request_id()
        provider = body.get("provider") or {}
        payload = body.get("payload")
        model = body.get("model")
        messages = body.get("messages")
        stream = bool(body.get("stream"))
        extra_headers = body.get("extraHeaders") or {}

        # Compatibility with legacy body format
        target_url = body.get("targetUrl")
        api_key = body.get("apiKey")
        if not target_url:
            base_url = (provider.get("baseUrl") or provider.get("url") or "").rstrip("/")
            if base_url:
                target_url = f"{base_url}/chat/completions"
            api_key = api_key or provider.get("apiKey") or provider.get("key")

        if not payload:
            payload = {
                "model": model,
                "messages": messages or [],
                "stream": stream,
            }
            for k in ("temperature", "max_tokens", "top_p", "presence_penalty", "frequency_penalty"):
                if k in body:
                    payload[k] = body[k]
        else:
            if stream:
                payload["stream"] = True

        if not target_url:
            self._json_response(400, {"error": "Missing provider/baseUrl or targetUrl", "request_id": request_id})
            return
        if not isinstance(payload, dict):
            self._json_response(400, {"error": "Invalid payload", "request_id": request_id})
            return

        parsed = urlparse(target_url)
        if parsed.scheme not in ("http", "https"):
            self._json_response(400, {"error": "Invalid targetUrl scheme", "request_id": request_id})
            return

        try:
            with self._proxy_post_json(
                target_url=target_url,
                payload=payload,
                api_key=api_key,
                extra_headers=extra_headers,
                stream=stream,
            ) as resp:
                status = resp.status
                content_type = resp.headers.get("Content-Type", "application/json")

                if stream and "text/event-stream" in (content_type or ""):
                    self.send_response(status)
                    self._cors()
                    self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                    self.send_header("Cache-Control", "no-cache")
                    self.send_header("Connection", "keep-alive")
                    self.send_header("X-Request-Id", request_id)
                    self.end_headers()
                    while True:
                        chunk = b""
                        try:
                            chunk = resp.read1(4096)
                        except Exception:
                            chunk = b""
                        if not chunk:
                            break
                        try:
                            self.wfile.write(chunk)
                            self.wfile.flush()
                        except (BrokenPipeError, ConnectionResetError):
                            break
                    return

                out = resp.read()
                self.send_response(status)
                self._cors()
                self.send_header("Content-Type", content_type)
                self.send_header("X-Request-Id", request_id)
                self.end_headers()
                self.wfile.write(out)

        except HTTPError as e:
            out = e.read() if hasattr(e, "read") else b""
            self.send_response(e.code)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("X-Request-Id", request_id)
            self.end_headers()
            self.wfile.write(out or json.dumps({"error": str(e), "request_id": request_id}).encode("utf-8"))
        except URLError as e:
            self._json_response(502, {"error": f"Upstream connection failed: {e}", "request_id": request_id})
        except Exception as e:
            self._json_response(500, {"error": str(e), "request_id": request_id})

    def _v1_retrieval_query(self, body):
        request_id = _new_request_id()
        query = (body.get("query") or "").strip()
        if not query:
            self._json_response(400, {"error": "Missing query", "request_id": request_id})
            return
        limit = int(body.get("limit", 5) or 5)
        engine = (body.get("engine") or "").strip()
        api_key = (body.get("apiKey") or "").strip()
        blacklist = body.get("blacklist") or []
        if isinstance(blacklist, str):
            blacklist = [x.strip() for x in blacklist.split(",") if x.strip()]

        try:
            results, source = _web_search(query, limit, engine, api_key)
            results = _apply_blacklist(results, blacklist)
            self._json_response(200, {
                "request_id": request_id,
                "query": query,
                "source": source,
                "results": results
            })
        except Exception as e:
            self._json_response(500, {"error": str(e), "request_id": request_id})

    def _v1_pubmed_search(self, body):
        from urllib.parse import quote_plus
        request_id = _new_request_id()
        query = (body.get("query") or "").strip()
        retmax = int(body.get("retmax", 8) or 8)
        retmax = max(1, min(retmax, 20))
        if not query:
            self._json_response(400, {"error": "Missing query", "request_id": request_id})
            return
        try:
            esearch_url = (
                "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
                f"?db=pubmed&retmode=json&sort=relevance&retmax={retmax}&term={quote_plus(query)}"
            )
            with urlopen(Request(esearch_url, method="GET"), timeout=20) as resp:
                esearch = json.loads(resp.read().decode("utf-8", errors="replace"))
            id_list = (((esearch.get("esearchresult") or {}).get("idlist")) or [])
            if not id_list:
                self._json_response(200, {"request_id": request_id, "query": query, "results": []})
                return

            ids = ",".join(id_list)
            esummary_url = (
                "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"
                f"?db=pubmed&retmode=json&id={ids}"
            )
            with urlopen(Request(esummary_url, method="GET"), timeout=20) as resp:
                esummary = json.loads(resp.read().decode("utf-8", errors="replace"))
            result_map = (esummary.get("result") or {})
            results = []
            for pmid in id_list:
                item = result_map.get(pmid) or {}
                authors = [a.get("name") for a in (item.get("authors") or []) if isinstance(a, dict) and a.get("name")]
                results.append({
                    "pmid": pmid,
                    "title": item.get("title") or "",
                    "journal": item.get("fulljournalname") or item.get("source") or "",
                    "pubdate": item.get("pubdate") or "",
                    "doi": item.get("elocationid") or "",
                    "authors": authors[:8],
                    "url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
                })
            self._json_response(200, {"request_id": request_id, "query": query, "results": results})
        except Exception as e:
            self._json_response(500, {"error": str(e), "request_id": request_id})

    def _v1_images_generate(self, body):
        request_id = _new_request_id()
        provider = body.get("provider") or {}
        base_url = (provider.get("baseUrl") or provider.get("url") or "").rstrip("/")
        api_key = provider.get("apiKey") or provider.get("key") or body.get("apiKey")
        model = body.get("model") or "Tongyi-MAI/Z-Image-Turbo"
        prompt = (body.get("prompt") or "").strip()
        size = body.get("size") or "1024x1024"
        n = int(body.get("n", 1) or 1)

        if not base_url:
            self._json_response(400, {"error": "Missing provider.baseUrl", "request_id": request_id})
            return
        if not api_key:
            self._json_response(400, {"error": "Missing provider.apiKey", "request_id": request_id})
            return
        if not prompt:
            self._json_response(400, {"error": "Missing prompt", "request_id": request_id})
            return

        target_url = f"{base_url}/images/generations"
        payload = {
            "model": model,
            "prompt": prompt,
            "parameters": {"n": n, "size": size}
        }
        extra_headers = {"X-ModelScope-Async-Mode": "true"}

        try:
            with self._proxy_post_json(target_url, payload, api_key=api_key, extra_headers=extra_headers, stream=False) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
            task_id = data.get("task_id")
            if not task_id:
                self._json_response(502, {"error": "Upstream did not return task_id", "upstream": data, "request_id": request_id})
                return

            job_id = _new_job_id()
            _set_job(job_id, {
                "id": job_id,
                "kind": "image_generation",
                "status": "running",
                "created_at": int(time.time()),
                "updated_at": int(time.time()),
                "provider_base_url": base_url,
                "api_key": api_key,
                "upstream_task_id": task_id,
            })
            self._json_response(200, {
                "request_id": request_id,
                "job_id": job_id,
                "status": "running",
                "upstream_task_id": task_id,
            })
        except HTTPError as e:
            out = e.read().decode("utf-8", errors="replace") if hasattr(e, "read") else str(e)
            self._json_response(e.code, {"error": out[:500], "request_id": request_id})
        except Exception as e:
            self._json_response(500, {"error": str(e), "request_id": request_id})

    def _v1_documents_parse(self):
        request_id = _new_request_id()
        fields, file_part, parse_err = self._parse_multipart_form()
        if parse_err:
            self._json_response(400, {"error": parse_err, "request_id": request_id})
            return
        if not file_part or not file_part.get("content"):
            self._json_response(400, {"error": "Missing file", "request_id": request_id})
            return

        file_name = file_part["filename"]
        file_bytes = file_part["content"]
        engine = (fields.get("engine") or "mineru").strip().lower()
        api_key = (fields.get("apiKey") or "").strip()
        base_url = (fields.get("baseUrl") or "").strip()
        if not api_key:
            self._json_response(400, {"error": "Missing apiKey", "request_id": request_id})
            return

        try:
            if engine == "paddle":
                target_url = base_url.rstrip("/") if base_url else "https://paddleocr.aistudio-app.com/api/v2/ocr/jobs"
                model = (fields.get("model") or "PaddleOCR-VL-1.5").strip()
                upstream_job_id = self._submit_paddle_job(
                    file_bytes=file_bytes,
                    file_name=file_name,
                    api_key=api_key,
                    target_url=target_url,
                    model=model,
                )
                job_id = _new_job_id()
                _set_job(job_id, {
                    "id": job_id,
                    "kind": "document_parse",
                    "engine": "paddle",
                    "status": "running",
                    "created_at": int(time.time()),
                    "updated_at": int(time.time()),
                    "source_file_name": file_name,
                    "source_size": len(file_bytes),
                    "api_key": api_key,
                    "target_url": target_url.rstrip("/"),
                    "upstream_job_id": upstream_job_id,
                })
                self._json_response(200, {
                    "request_id": request_id,
                    "job_id": job_id,
                    "status": "running",
                    "engine": "paddle",
                    "upstream_job_id": upstream_job_id,
                })
                return

            # Default: MinerU
            model_version = (fields.get("modelVersion") or "pipeline").strip()
            batch_id = self._submit_mineru_job(
                file_bytes=file_bytes,
                file_name=file_name,
                api_key=api_key,
                model_version=model_version,
            )
            job_id = _new_job_id()
            _set_job(job_id, {
                "id": job_id,
                "kind": "document_parse",
                "engine": "mineru",
                "status": "running",
                "created_at": int(time.time()),
                "updated_at": int(time.time()),
                "source_file_name": file_name,
                "source_size": len(file_bytes),
                "api_key": api_key,
                "model_version": model_version,
                "batch_id": batch_id,
            })
            self._json_response(200, {
                "request_id": request_id,
                "job_id": job_id,
                "status": "running",
                "engine": "mineru",
                "batch_id": batch_id,
            })
        except HTTPError as e:
            out = e.read().decode("utf-8", errors="replace") if hasattr(e, "read") else str(e)
            self._json_response(e.code, {"error": out[:400], "request_id": request_id})
        except Exception as e:
            self._json_response(500, {"error": str(e), "request_id": request_id})

    def _v1_job_get(self, job_id):
        request_id = _new_request_id()
        job = _get_job(job_id)
        if not job:
            self._json_response(404, {"error": "Job not found", "request_id": request_id})
            return

        if job.get("kind") == "image_generation" and job.get("status") in ("queued", "running"):
            base_url = job.get("provider_base_url", "").rstrip("/")
            api_key = job.get("api_key")
            task_id = job.get("upstream_task_id")
            poll_url = f"{base_url}/tasks/{task_id}"
            headers = {
                "Authorization": f"Bearer {api_key}",
                "X-ModelScope-Task-Type": "image_generation",
            }
            try:
                req = Request(poll_url, method="GET", headers=headers)
                with urlopen(req, timeout=30) as resp:
                    data = json.loads(resp.read().decode("utf-8", errors="replace"))
                task_status = data.get("task_status")
                job["updated_at"] = int(time.time())
                job["upstream"] = data
                if task_status == "SUCCEED":
                    job["status"] = "succeeded"
                    output_images = data.get("output_images") or []
                    job["result"] = {"output_images": output_images}
                elif task_status == "FAILED":
                    job["status"] = "failed"
                    job["error"] = data.get("message") or "image generation failed"
                else:
                    job["status"] = "running"
                _set_job(job_id, job)
            except Exception as e:
                job["updated_at"] = int(time.time())
                job["error"] = f"poll failed: {e}"
                _set_job(job_id, job)

        if job.get("kind") == "document_parse" and job.get("status") in ("queued", "running"):
            engine = job.get("engine")
            try:
                if engine == "mineru":
                    batch_id = job.get("batch_id")
                    api_key = job.get("api_key")
                    req = Request(
                        f"{self._MINERU_API_BASE}/extract-results/batch/{batch_id}",
                        method="GET",
                        headers={"Authorization": f"Bearer {api_key}"},
                    )
                    with urlopen(req, timeout=30) as resp:
                        payload = json.loads(resp.read().decode("utf-8", errors="replace"))

                    data = payload.get("data")
                    state = ""
                    full_zip_url = ""
                    err_msg = ""
                    if isinstance(data, dict):
                        state = (data.get("state") or "").lower()
                        full_zip_url = data.get("full_zip_url") or ""
                        err_msg = data.get("err_msg") or ""
                    elif isinstance(data, list) and data:
                        first = data[0] if isinstance(data[0], dict) else {}
                        state = (first.get("state") or "").lower()
                        full_zip_url = first.get("full_zip_url") or ""
                        err_msg = first.get("err_msg") or ""

                    job["updated_at"] = int(time.time())
                    job["upstream"] = payload
                    if state in ("done", "succeed", "succeeded") and full_zip_url:
                        proto = self.headers.get("X-Forwarded-Proto", "http")
                        host = self.headers.get("Host", "127.0.0.1:8787")
                        public_base = f"{proto}://{host}"
                        markdown = self._extract_mineru_markdown(full_zip_url, public_base)
                        job["status"] = "succeeded"
                        job["result"] = {
                            "engine": "mineru",
                            "markdown": markdown,
                            "full_zip_url": full_zip_url,
                        }
                    elif state in ("failed",):
                        job["status"] = "failed"
                        job["error"] = err_msg or "MinerU parse failed"
                    else:
                        job["status"] = "running"
                    _set_job(job_id, job)

                elif engine == "paddle":
                    upstream_job_id = job.get("upstream_job_id")
                    api_key = job.get("api_key")
                    target_url = (job.get("target_url") or "").rstrip("/")
                    req = Request(
                        f"{target_url}/{upstream_job_id}",
                        method="GET",
                        headers={"Authorization": f"bearer {api_key}"},
                    )
                    with urlopen(req, timeout=30) as resp:
                        payload = json.loads(resp.read().decode("utf-8", errors="replace"))
                    data = payload.get("data") or {}
                    state = (data.get("state") or "").lower()
                    job["updated_at"] = int(time.time())
                    job["upstream"] = payload

                    if state == "done":
                        json_url = ((data.get("resultUrl") or {}).get("jsonUrl")) or ""
                        markdown = self._extract_paddle_markdown(json_url) if json_url else ""
                        job["status"] = "succeeded"
                        job["result"] = {
                            "engine": "paddle",
                            "markdown": markdown,
                            "json_url": json_url,
                        }
                    elif state == "failed":
                        job["status"] = "failed"
                        job["error"] = data.get("errorMsg") or "Paddle parse failed"
                    else:
                        job["status"] = "running"
                    _set_job(job_id, job)
            except Exception as e:
                job["updated_at"] = int(time.time())
                job["error"] = f"poll failed: {e}"
                _set_job(job_id, job)

        resp_obj = {
            "request_id": request_id,
            "job_id": job_id,
            "status": job.get("status"),
            "kind": job.get("kind"),
            "created_at": job.get("created_at"),
            "updated_at": job.get("updated_at"),
            "result": job.get("result"),
            "error": job.get("error"),
        }
        self._json_response(200, resp_obj)

    # ===================== MinerU v4 API =====================

    _MINERU_API_BASE = "https://mineru.net/api/v4"

    def _handle_mineru_submit(self):
        """处理 MinerU 提交：前端发 FormData (file + apiKey + modelVersion)，
        先获取文件上传 URL，上传文件，再提交解析任务。"""
        import re
        import base64

        content_type = self.headers.get("Content-Type", "")
        content_length = int(self.headers.get("Content-Length", "0"))

        try:
            raw_body = self.rfile.read(content_length)

            # 解析 multipart/form-data
            m = re.search(r'boundary=(.+)', content_type)
            if not m:
                self._json_response(400, {"error": "Missing boundary in Content-Type"})
                return
            boundary = m.group(1).strip()
            if boundary.startswith('"') and boundary.endswith('"'):
                boundary = boundary[1:-1]

            parts = raw_body.split(("--" + boundary).encode())
            fields = {}
            file_bytes = None
            file_name = "upload.pdf"

            for part in parts:
                if not part or part.strip() in (b"", b"--", b"--\r\n"):
                    continue
                if b"\r\n\r\n" not in part:
                    continue
                header_section, body_section = part.split(b"\r\n\r\n", 1)
                if body_section.endswith(b"\r\n"):
                    body_section = body_section[:-2]

                header_text = header_section.decode("utf-8", errors="replace")
                name_match = re.search(r'name="([^"]+)"', header_text)
                if not name_match:
                    continue
                field_name = name_match.group(1)

                filename_match = re.search(r'filename="([^"]*)"', header_text)
                if filename_match:
                    file_name = filename_match.group(1) or "upload.pdf"
                    file_bytes = body_section
                else:
                    fields[field_name] = body_section.decode("utf-8", errors="replace")

            api_key = fields.get("apiKey", "")
            model_version = fields.get("modelVersion", "pipeline")
            is_ocr = fields.get("isOcr", "false").lower() == "true"
            enable_formula = fields.get("enableFormula", "true").lower() == "true"
            enable_table = fields.get("enableTable", "true").lower() == "true"

            if not file_bytes:
                self._json_response(400, {"error": "Missing file field"})
                return
            if not api_key:
                self._json_response(400, {"error": "Missing apiKey"})
                return

            print(f"[MinerU] file={file_name} size={len(file_bytes)} model={model_version}")

            headers_auth = {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            }

            # Step 1: 获取文件上传预签名 URL
            import hashlib
            data_id = hashlib.md5(file_name.encode()).hexdigest()[:16]
            batch_file_payload = json.dumps({
                "files": [{
                    "name": file_name,
                    "data_id": data_id,
                }],
                "model_version": model_version,
            }).encode("utf-8")

            file_url_req = Request(
                f"{self._MINERU_API_BASE}/file-urls/batch",
                method="POST",
                headers=headers_auth,
                data=batch_file_payload,
            )
            with urlopen(file_url_req, timeout=30) as resp:
                file_url_data = json.loads(resp.read().decode("utf-8"))

            if file_url_data.get("code") != 0:
                self._json_response(502, {"error": f"MinerU file-urls failed: {file_url_data}"})
                return

            print(f"[MinerU] file-urls full response: {json.dumps(file_url_data, ensure_ascii=False)}", flush=True)

            # 提取 data
            data = file_url_data.get("data", {})
            print(f"[MinerU] data type={type(data).__name__}, data={data}", flush=True)

            # 找到包含上传信息的列表
            presigned_url = ""
            object_name = ""

            if isinstance(data, dict):
                # 遍历所有字段找列表
                for key, val in data.items():
                    print(f"[MinerU]   data['{key}'] = {type(val).__name__}: {str(val)[:200]}", flush=True)
                    if isinstance(val, list) and len(val) > 0:
                        item = val[0]
                        if isinstance(item, dict):
                            presigned_url = item.get("presigned_url", "") or item.get("url", "")
                            object_name = item.get("object_name", "") or item.get("file_name", "") or item.get("name", "")
                        elif isinstance(item, str) and item.startswith("http"):
                            presigned_url = item
                            object_name = file_name
                        if presigned_url:
                            break
                    elif isinstance(val, str) and val.startswith("http"):
                        presigned_url = val
                        object_name = file_name
                        break
            elif isinstance(data, list) and len(data) > 0:
                item = data[0]
                if isinstance(item, dict):
                    presigned_url = item.get("presigned_url", "") or item.get("url", "")
                    object_name = item.get("object_name", "") or item.get("file_name", "") or item.get("name", "")
                elif isinstance(item, str) and item.startswith("http"):
                    presigned_url = item
                    object_name = file_name

            print(f"[MinerU] presigned_url={presigned_url[:100]}... object_name={object_name}", flush=True)

            if not presigned_url:
                self._json_response(502, {"error": f"Cannot find presigned_url in response data: {json.dumps(data, ensure_ascii=False)[:500]}"})
                return
            if not object_name:
                object_name = file_name

            # 从 step 1 响应中提取 batch_id（直接就是轮询用的 ID）
            batch_id = ""
            if isinstance(data, dict):
                batch_id = data.get("batch_id", "")

            print(f"[MinerU] Got presigned URL, batch_id={batch_id}, uploading file...", flush=True)

            # Step 2: 上传文件到预签名 URL (PUT) — 不加额外 header 以匹配 OSS 签名
            # 使用 requests 库避免 urllib 自动添加 Content-Type
            import requests
            try:
                # 显式移除 headers，确保没有任何多余 header
                upload_resp = requests.put(
                    presigned_url, 
                    data=file_bytes,
                    headers={}, 
                    timeout=120
                )
                upload_status = upload_resp.status_code
                if upload_status not in (200, 201, 204):
                    print(f"[MinerU] Upload failed: {upload_resp.text}", flush=True)
            except Exception as e:
                print(f"[MinerU] Upload exception: {e}", flush=True)
                self._json_response(502, {"error": f"File upload exception: {str(e)}"})
                return
            
            if upload_status not in (200, 201, 204):
                self._json_response(502, {"error": f"File upload failed with status {upload_status}"})
                return

            print(f"[MinerU] File uploaded successfully. batch_id={batch_id}", flush=True)

            if not batch_id:
                self._json_response(502, {"error": "No batch_id in file-urls response"})
                return

            self._json_response(200, {"batch_id": batch_id})

        except HTTPError as e:
            body = e.read().decode("utf-8", errors="replace") if hasattr(e, "read") else ""
            print(f"[MinerU] HTTPError {e.code}: {body[:500]}")
            self._json_response(e.code, {"error": f"MinerU API error {e.code}: {body[:300]}"})
        except Exception as e:
            import traceback
            traceback.print_exc()
            print(f"[MinerU] error: {e}")
            self._json_response(500, {"error": str(e)})

    def _handle_mineru_image(self):
        """提供 MinerU 解压出的图片文件。
        GET /api/mineru/images/<hash>/<path>
        """
        import mimetypes
        # 路径格式: /api/mineru/images/<hash>/<filename>
        path_part = self.path[len("/api/mineru/images/"):]
        # 安全检查：防止路径遍历
        if ".." in path_part or path_part.startswith("/"):
            self._json_response(400, {"error": "Invalid path"})
            return

        import tempfile
        img_path = os.path.join(tempfile.gettempdir(), "mineru_images", path_part)

        if not os.path.isfile(img_path):
            self.send_response(404)
            self._cors()
            self.end_headers()
            return

        mime_type = mimetypes.guess_type(img_path)[0] or "application/octet-stream"
        with open(img_path, "rb") as f:
            data = f.read()

        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", mime_type)
        self.send_header("Cache-Control", "public, max-age=86400")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _handle_mineru_extract_md(self):
        """下载 MinerU 结果 zip，解压提取 full.md 和图片，返回 markdown 文本。
        GET /api/mineru/extract-md?url=<zip_url>
        通过服务端下载，绕过用户本地代理。
        图片保存到临时目录，markdown 中的图片路径替换为可访问的 URL。
        """
        from urllib.parse import parse_qs
        import zipfile
        import io
        import hashlib
        import tempfile
        import re

        qs = parse_qs(urlparse(self.path).query)
        zip_url = qs.get("url", [None])[0]

        if not zip_url:
            self._json_response(400, {"error": "Missing url param"})
            return

        print(f"[MinerU extract-md] Downloading zip from: {zip_url[:120]}...", flush=True)

        try:
            import requests as _req
            resp = _req.get(zip_url, timeout=120, stream=True)
            if resp.status_code != 200:
                self._json_response(502, {"error": f"Download failed: HTTP {resp.status_code}"})
                return

            zip_bytes = resp.content
            print(f"[MinerU extract-md] Downloaded {len(zip_bytes)} bytes", flush=True)

            # 生成唯一 hash 作为图片目录名
            zip_hash = hashlib.md5(zip_url.encode()).hexdigest()[:12]

            markdown = ""
            md_dir = ""  # markdown 文件所在目录（zip 内路径）
            try:
                with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
                    names = zf.namelist()
                    print(f"[MinerU extract-md] Zip contents ({len(names)} files): {names[:20]}{'...' if len(names) > 20 else ''}", flush=True)

                    # 优先找 full.md
                    md_candidates = [n for n in names if n.endswith("full.md")]
                    if not md_candidates:
                        md_candidates = [n for n in names if n.endswith(".md")]

                    if md_candidates:
                        md_name = md_candidates[0]
                        md_dir = os.path.dirname(md_name)
                        markdown = zf.read(md_name).decode("utf-8", errors="replace")
                        print(f"[MinerU extract-md] Extracted '{md_name}' ({len(markdown)} chars), md_dir='{md_dir}'", flush=True)
                    else:
                        # 尝试读 content_list.json
                        json_candidates = [n for n in names if n.endswith("content_list.json")]
                        if json_candidates:
                            content = zf.read(json_candidates[0]).decode("utf-8", errors="replace")
                            data = json.loads(content)
                            parts = []
                            for item in data:
                                if isinstance(item, dict) and item.get("text"):
                                    parts.append(item["text"])
                                elif isinstance(item, str):
                                    parts.append(item)
                            markdown = "\n\n".join(parts)
                            md_dir = os.path.dirname(json_candidates[0])
                            print(f"[MinerU extract-md] Built markdown from content_list.json ({len(markdown)} chars)", flush=True)

                    # 提取图片文件到临时目录
                    img_extensions = {'.png', '.jpg', '.jpeg', '.gif', '.bmp', '.svg', '.webp', '.tiff'}
                    img_dir = os.path.join(tempfile.gettempdir(), "mineru_images", zip_hash)
                    os.makedirs(img_dir, exist_ok=True)
                    img_count = 0

                    for name in names:
                        ext = os.path.splitext(name)[1].lower()
                        if ext in img_extensions:
                            # 保持相对路径结构
                            img_data = zf.read(name)
                            # 计算相对于 md 文件的路径
                            if md_dir and name.startswith(md_dir + "/"):
                                rel_path = name[len(md_dir) + 1:]
                            else:
                                rel_path = name
                            out_path = os.path.join(img_dir, rel_path)
                            os.makedirs(os.path.dirname(out_path), exist_ok=True)
                            with open(out_path, "wb") as f:
                                f.write(img_data)
                            img_count += 1

                    print(f"[MinerU extract-md] Extracted {img_count} images to {img_dir}", flush=True)

            except zipfile.BadZipFile:
                markdown = zip_bytes.decode("utf-8", errors="replace")
                print(f"[MinerU extract-md] Not a zip, treating as plain text ({len(markdown)} chars)", flush=True)

            if not markdown:
                self._json_response(502, {"error": "No markdown found in zip"})
                return

            # 替换 markdown 中的图片路径为可访问的 URL
            # MinerU 的图片路径通常是 images/xxx.png 或 ./images/xxx.png
            proto = self.headers.get("X-Forwarded-Proto", "http")
            host = self.headers.get("Host", "127.0.0.1:8787")
            public_base = f"{proto}://{host}"
            def replace_img_path(match):
                alt = match.group(1)
                img_path = match.group(2)
                # 去掉 ./ 前缀
                clean_path = img_path.lstrip("./")
                new_url = f"{public_base}/api/mineru/images/{zip_hash}/{clean_path}"
                return f"![{alt}]({new_url})"

            markdown = re.sub(r'!\[([^\]]*)\]\(([^)]+)\)', replace_img_path, markdown)

            # 返回 markdown 文本
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "text/markdown; charset=utf-8")
            self.end_headers()
            self.wfile.write(markdown.encode("utf-8"))

        except Exception as e:
            import traceback
            traceback.print_exc()
            print(f"[MinerU extract-md] error: {e}", flush=True)
            self._json_response(502, {"error": f"Download/extract failed: {str(e)}"})

    def _handle_mineru_poll(self):
        """轮询 MinerU 解析结果: GET /api/v4/extract-results/batch/{batch_id}"""
        from urllib.parse import parse_qs

        qs = parse_qs(urlparse(self.path).query)
        batch_id = qs.get("batchId", [None])[0]
        api_key = qs.get("apiKey", [None])[0]

        if not batch_id or not api_key:
            self._json_response(400, {"error": "Missing batchId or apiKey"})
            return

        try:
            req = Request(
                f"{self._MINERU_API_BASE}/extract-results/batch/{batch_id}",
                method="GET",
                headers={"Authorization": f"Bearer {api_key}"},
            )
            with urlopen(req, timeout=30) as resp:
                status = resp.status
                out = resp.read()

            self.send_response(status)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(out)

        except HTTPError as e:
            body = e.read().decode("utf-8", errors="replace") if hasattr(e, "read") else ""
            print(f"[MinerU Poll] HTTPError {e.code}: {body[:500]}")
            self._json_response(e.code, {"error": f"MinerU poll error {e.code}: {body[:300]}"})
        except Exception as e:
            print(f"[MinerU Poll] error: {e}")
            self._json_response(500, {"error": str(e)})

    def do_POST(self):
        if self.path == "/v1/chat/completions":
            body = _read_json(self) or {}
            self._v1_chat(body)
            return

        if self.path == "/v1/retrieval/query":
            body = _read_json(self) or {}
            self._v1_retrieval_query(body)
            return

        if self.path == "/v1/citations/pubmed/search":
            body = _read_json(self) or {}
            self._v1_pubmed_search(body)
            return

        if self.path == "/v1/images/generate":
            body = _read_json(self) or {}
            self._v1_images_generate(body)
            return

        if self.path == "/v1/charts/convert":
            body = _read_json(self) or {}
            self._v1_charts_convert(body)
            return

        if self.path == "/v1/charts/export":
            body = _read_json(self) or {}
            self._v1_charts_export(body)
            return

        if self.path == "/v1/documents/parse":
            self._v1_documents_parse()
            return

        # ---- Paddle OCR submit ----
        if self.path == "/api/paddle/ocr/submit":
            self._handle_paddle_ocr_submit()
            return

        # ---- MinerU submit ----
        if self.path == "/api/mineru/submit":
            self._handle_mineru_submit()
            return

        if self.path not in ("/chat/completions", "/api/proxy"):
            self.send_response(404)
            self._cors()
            self.end_headers()
            return

        body = _read_json(self)
        if not body:
            self.send_response(400)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Invalid JSON body"}).encode("utf-8"))
            return

        target_url = body.get("targetUrl")
        payload = body.get("payload")
        api_key = body.get("apiKey")
        extra_headers = body.get("extraHeaders") or {}
        stream = bool(payload.get("stream")) if isinstance(payload, dict) else False

        if not target_url or not isinstance(target_url, str):
            self.send_response(400)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Missing targetUrl"}).encode("utf-8"))
            return

        if not payload or not isinstance(payload, dict):
            self.send_response(400)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Missing payload"}).encode("utf-8"))
            return

        parsed = urlparse(target_url)
        if parsed.scheme not in ("http", "https"):
            self.send_response(400)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "Invalid targetUrl scheme"}).encode("utf-8"))
            return

        headers = {
            "Content-Type": "application/json",
        }
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        if isinstance(extra_headers, dict):
            headers.update(extra_headers)

        if stream:
            headers["Accept"] = "text/event-stream"

        try:
            req = Request(
                target_url,
                method="POST",
                headers=headers,
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            )
            timeout = 120 if stream else 30
            with urlopen(req, timeout=timeout) as resp:
                status = resp.status
                content_type = resp.headers.get("Content-Type", "application/json")

                if stream and "text/event-stream" in (content_type or ""):
                    self.send_response(status)
                    self._cors()
                    self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                    self.send_header("Cache-Control", "no-cache")
                    self.send_header("Connection", "keep-alive")
                    self.send_header("Transfer-Encoding", "identity")
                    self.end_headers()

                    # Use resp.read1() to read decoded (un-chunked) data in chunks
                    while True:
                        try:
                            chunk = resp.read1(4096)
                        except Exception:
                            chunk = b""
                        if not chunk:
                            break
                        try:
                            self.wfile.write(chunk)
                            self.wfile.flush()
                        except (BrokenPipeError, ConnectionResetError):
                            break
                    return

                out = resp.read()

            self.send_response(status)
            self._cors()
            self.send_header("Content-Type", content_type)
            self.end_headers()
            try:
                self.wfile.write(out)
            except (BrokenPipeError, ConnectionResetError):
                return
        except HTTPError as e:
            out = e.read() if hasattr(e, "read") else b""
            self.send_response(e.code)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            try:
                self.wfile.write(out)
            except Exception:
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
        except URLError as e:
            self.send_response(502)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"error": f"Upstream connection failed: {e}"}).encode("utf-8"))
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as e:
            self.send_response(500)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))


def main():
    port = int(os.environ.get("AA_PROXY_PORT", "8787"))
    host = os.environ.get("AA_PROXY_HOST", "127.0.0.1")
    class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
        daemon_threads = True
    httpd = ThreadedHTTPServer((host, port), ProxyHandler)
    print(f"AA proxy listening on http://{host}:{port}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
