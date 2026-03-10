import asyncio
import base64
import io
import logging
import tempfile
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

router = APIRouter(prefix="/documents", tags=["documents"])

TEXT_FILETYPES = {
    "txt", "md", "markdown", "csv", "tsv", "json", "xml", "html", "htm",
    "rtf", "log", "yaml", "yml", "toml", "ini", "cfg", "conf", "tex", "bib",
}


class ExtractRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    filename: str
    filetype: str
    base64_content: str
    output_dir: Optional[str] = None
    engine: str = "auto"  # "local" | "cloud" | "auto"


class ExtractResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    ok: bool
    markdown: Optional[str] = None
    engine: str = "none"
    error: Optional[str] = None


# ── Cloud extraction ──────────────────────────────────────

async def _try_extract_with_cloud(file_path: Path, filetype: str, output_dir: Optional[str] = None) -> tuple[Optional[str], str]:
    """
    Try cloud services (PaddleOCR / MinerU) based on user settings.
    Returns (text, engine_name) or (None, "").
    """
    try:
        from utils.config import get_config
        from documents.cloud_clients import PaddleOCRClient, MinerUClient

        config = get_config()

        # Decide which service based on file type
        if filetype == "pdf":
            service = config.get_default_pdf_service()
        else:
            service = config.get_default_ocr_service()

        if not service:
            return None, ""

        sid = service.get("id", "")
        api_key = service.get("apiKey", "")
        base_url = service.get("baseUrl", "")

        if not api_key:
            logger.info(f"Cloud service '{sid}' has no API key configured, skipping")
            return None, ""

        if sid == "paddleocr":
            logger.info(f"Trying PaddleOCR Cloud for {file_path.name}")
            client = PaddleOCRClient(api_key, base_url)
            try:
                text = await client.process(str(file_path))
                return text, "paddleocr" if text else (None, "")
            finally:
                await client.close()

        elif sid == "mineru":
            logger.info(f"Trying MinerU Cloud for {file_path.name}")
            client = MinerUClient(api_key, base_url)
            try:
                text = await client.process(str(file_path), output_dir=output_dir)
                return text, "mineru" if text else (None, "")
            finally:
                await client.close()

    except Exception as e:
        logger.warning(f"Cloud extraction failed: {e}")

    return None, ""


# ── Local extraction ──────────────────────────────────────

async def _try_extract_with_kreuzberg(file_path: Path) -> Optional[str]:
    try:
        from kreuzberg import extract_file
        result = await extract_file(str(file_path))
        return result.content
    except ImportError:
        logger.warning("Kreuzberg not installed. Falling back to other extractors.")
        return None
    except Exception as e:
        logger.error(f"Kreuzberg extraction failed for {file_path}: {e}")
        return None


def _extract_with_fallback(file_bytes: bytes, filetype: str) -> Optional[str]:
    if filetype in TEXT_FILETYPES:
        try:
            return file_bytes.decode("utf-8")
        except UnicodeDecodeError:
            return file_bytes.decode("utf-8", errors="ignore")

    if filetype == "pdf":
        try:
            from pypdf import PdfReader  # type: ignore
        except Exception:
            return None

        reader = PdfReader(io.BytesIO(file_bytes))
        pages: list[str] = []
        for page in reader.pages:
            try:
                text = page.extract_text() or ""
            except Exception:
                text = ""
            if text:
                pages.append(text)
        if pages:
            return "\n\n".join(pages)

    return None


# ── Routes ────────────────────────────────────────────────

from documents.processor import get_processor

@router.post("/ingest")
async def ingest_document(doc_id: str, file_path: str):
    """Full pipeline: Extract -> Embed -> LanceDB."""
    processor = get_processor()
    success = await processor.process_document(file_path, doc_id)
    return {"ok": success, "doc_id": doc_id}


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    query: str
    doc_ids: list[str] = []
    limit: int = 5


@router.post("/search")
async def search_kb(request: SearchRequest):
    """Semantic search in LanceDB."""
    processor = get_processor()
    results = processor.search(request.query, request.doc_ids, limit=request.limit)
    serialized = []
    for r in results:
        serialized.append({
            "id": r.get("id"),
            "doc_id": r.get("doc_id"),
            "content": r.get("content"),
            "chunk_index": r.get("chunk_index"),
            "metadata": r.get("metadata"),
            "score": r.get("_distance", 1.0)
        })
    return {"ok": True, "results": serialized}


@router.post("/extract", response_model=ExtractResponse)
async def extract_document(request: ExtractRequest) -> ExtractResponse:
    try:
        filetype = (request.filetype or "").lower().strip().lstrip(".")
        file_bytes = base64.b64decode(request.base64_content.encode("utf-8"), validate=True)
    except Exception as exc:
        return ExtractResponse(ok=False, engine="decode", error=f"Base64 decode failed: {exc}")

    engine_mode = (request.engine or "auto").lower().strip()

    suffix = f".{filetype}" if filetype else ""
    with tempfile.NamedTemporaryFile(prefix="aschenmo_doc_", suffix=suffix, delete=False) as tmp:
        tmp.write(file_bytes)
        temp_path = Path(tmp.name)

    try:
        # ── Cloud path (engine=cloud or engine=auto) ──
        if engine_mode in ("cloud", "auto"):
            cloud_text, cloud_engine = await _try_extract_with_cloud(temp_path, filetype)
            if cloud_text and cloud_text.strip():
                logger.info(f"Cloud extraction succeeded via {cloud_engine} for {request.filename}")
                return ExtractResponse(ok=True, markdown=cloud_text, engine=cloud_engine)

        # ── Local path (engine=local or fallback from auto) ──
        if engine_mode in ("local", "auto"):
            text = await _try_extract_with_kreuzberg(temp_path)
            if text and text.strip():
                return ExtractResponse(ok=True, markdown=text, engine="kreuzberg")

        # ── Final fallback: pypdf / plain text ──
        fallback = _extract_with_fallback(file_bytes, filetype)
        if fallback and fallback.strip():
            return ExtractResponse(ok=True, markdown=fallback, engine="fallback")

        return ExtractResponse(
            ok=False,
            engine="none",
            error="No extractor available for this file type.",
        )
    finally:
        try:
            temp_path.unlink(missing_ok=True)
        except Exception:
            pass


# ══════════════════════════════════════════════════════════
#  Batch async extraction + task progress tracking
# ══════════════════════════════════════════════════════════

# In-memory task store (good enough for single-process sidecar)
_task_store: dict[str, dict] = {}


class BatchExtractItem(BaseModel):
    filename: str
    filetype: str
    base64_content: str
    output_dir: Optional[str] = None


class BatchExtractRequest(BaseModel):
    files: list[BatchExtractItem]


@router.post("/extract-batch")
async def extract_batch(request: BatchExtractRequest):
    """Submit multiple files for async cloud extraction. Returns task IDs immediately."""
    tasks = []
    for item in request.files:
        task_id = str(uuid.uuid4())
        _task_store[task_id] = {
            "id": task_id,
            "filename": item.filename,
            "status": "queued",   # queued -> extracting -> vectorizing -> done / failed
            "progress": 0,
            "engine": "",
            "markdown": None,
            "error": None,
        }
        tasks.append({"task_id": task_id, "filename": item.filename, "status": "queued"})
        # Fire and forget the async extraction
        asyncio.create_task(_run_batch_item(task_id, item))
    return {"ok": True, "tasks": tasks}


async def _run_batch_item(task_id: str, item: BatchExtractItem):
    """Background coroutine for a single batch item."""
    store = _task_store.get(task_id)
    if not store:
        return

    try:
        store["status"] = "extracting"
        store["progress"] = 10

        filetype = (item.filetype or "").lower().strip().lstrip(".")
        file_bytes = base64.b64decode(item.base64_content.encode("utf-8"), validate=True)

        suffix = f".{filetype}" if filetype else ""
        with tempfile.NamedTemporaryFile(prefix="aschenmo_batch_", suffix=suffix, delete=False) as tmp:
            tmp.write(file_bytes)
            temp_path = Path(tmp.name)

        store["progress"] = 20
        
        # Use output_dir if provided in item (need to add to BatchExtractItem)
        output_dir = getattr(item, 'output_dir', None)

        # Try cloud first
        cloud_text, cloud_engine = await _try_extract_with_cloud(temp_path, filetype, output_dir=output_dir)
        if cloud_text and cloud_text.strip():
            store["progress"] = 80
            store["engine"] = cloud_engine
            store["markdown"] = cloud_text
        else:
            # Fallback to local
            store["progress"] = 50
            text = await _try_extract_with_kreuzberg(temp_path)
            if text and text.strip():
                store["engine"] = "kreuzberg"
                store["markdown"] = text
            else:
                fallback = _extract_with_fallback(file_bytes, filetype)
                if fallback and fallback.strip():
                    store["engine"] = "fallback"
                    store["markdown"] = fallback

        # Cleanup temp file
        try:
            temp_path.unlink(missing_ok=True)
        except Exception:
            pass

        store["progress"] = 90

        if store["markdown"]:
            store["status"] = "done"
            store["progress"] = 100
            logger.info(f"Batch task {task_id}: {item.filename} done via {store['engine']}")
        else:
            store["status"] = "failed"
            store["error"] = "No extractor produced output"
            logger.warning(f"Batch task {task_id}: {item.filename} failed")

    except Exception as e:
        store["status"] = "failed"
        store["error"] = str(e)
        logger.error(f"Batch task {task_id} error: {e}")


@router.get("/task-status")
async def get_task_status(task_ids: str):
    """Query status of one or more tasks. task_ids is comma-separated."""
    ids = [tid.strip() for tid in task_ids.split(",") if tid.strip()]
    results = []
    for tid in ids:
        task = _task_store.get(tid)
        if task:
            results.append(task)
        else:
            results.append({"id": tid, "status": "unknown", "error": "Task not found"})
    return {"ok": True, "tasks": results}
