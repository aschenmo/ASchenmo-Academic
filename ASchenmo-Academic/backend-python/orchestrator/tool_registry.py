"""
P9: Tool Registry Pattern — Decouples tool dispatch from executor logic.

To add a new tool:
  1. Create a handler function and decorate it with @register_tool("tool_id")
  2. Register the UI metadata in frontend toolRegistry.ts

That's it — no need to modify executor.py's if-elif chain.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Callable, Coroutine, Dict, Optional, Union

logger = logging.getLogger(__name__)

# Type alias for tool handlers
ToolHandler = Callable[..., Union[Any, Coroutine[Any, Any, Any]]]

_TOOL_REGISTRY: Dict[str, ToolHandler] = {}


def register_tool(tool_id: str):
    """Decorator: register a tool handler function.

    The handler receives (params: dict, **kwargs) where kwargs may include
    api_key, base_url, model for LLM-based tools.

    Usage:
        @register_tool("web_search")
        def handle_web_search(params: dict, **kwargs) -> Any:
            ...

        @register_tool("agent_processor")
        async def handle_agent_processor(params: dict, **kwargs) -> Any:
            ...
    """
    def decorator(func: ToolHandler) -> ToolHandler:
        if tool_id in _TOOL_REGISTRY:
            logger.warning("Tool '%s' is being re-registered (overwritten)", tool_id)
        _TOOL_REGISTRY[tool_id] = func
        return func
    return decorator


def get_registered_tool(tool_id: str) -> Optional[ToolHandler]:
    """Look up a registered tool handler by its ID."""
    return _TOOL_REGISTRY.get(tool_id)


def list_registered_tools() -> list[str]:
    """Return all registered tool IDs."""
    return list(_TOOL_REGISTRY.keys())


async def dispatch_tool(tool_id: str, params: Dict[str, Any], **kwargs: Any) -> Any:
    """Dispatch to the registered tool handler.

    Raises ValueError if the tool_id is not registered.
    Automatically handles sync → async wrapping via asyncio.to_thread.
    """
    handler = _TOOL_REGISTRY.get(tool_id)
    if handler is None:
        raise ValueError(f"未知工具: {tool_id} (已注册: {', '.join(_TOOL_REGISTRY.keys())})")

    if asyncio.iscoroutinefunction(handler):
        return await handler(params, **kwargs)
    else:
        return await asyncio.to_thread(handler, params, **kwargs)


# ─── Built-in Tool Registrations ─────────────────────────────────────

@register_tool("web_search")
def _handle_web_search(params: dict, **kwargs: Any) -> Any:
    from tools.search_tools import web_search
    return web_search.invoke({
        "query": str(params.get("query", "")),
        "provider": str(params.get("provider", "tavily")),
        "max_results": int(params.get("max_results", 5)),
    })


@register_tool("academic_search")
def _handle_academic_search(params: dict, **kwargs: Any) -> Any:
    from tools.search_tools import academic_search
    return academic_search.invoke({
        "query": str(params.get("query", "")),
        "provider": str(params.get("provider", "openalex")),
        "max_results": int(params.get("max_results", 20)),
        "oa_only": bool(params.get("oa_only", False)),
        "year_from": int(params["year_from"]) if params.get("year_from") is not None else None,
        "year_to": int(params["year_to"]) if params.get("year_to") is not None else None,
        "use_mesh": bool(params.get("use_mesh", False)),
        "field_filter": params.get("field_filter"),
    })


@register_tool("translate_terminology")
def _handle_translate(params: dict, **kwargs: Any) -> Any:
    from tools.terminology_tools import translate_terminology
    return translate_terminology.invoke({
        "term": str(params.get("term", "")),
        "source_lang": str(params.get("source_lang", "zh")),
        "target_lang": str(params.get("target_lang", "en")),
    })


@register_tool("get_definition")
def _handle_definition(params: dict, **kwargs: Any) -> Any:
    from tools.terminology_tools import get_terminology_definition
    return get_terminology_definition.invoke({
        "term": str(params.get("term", "")),
        "language": str(params.get("language", "zh")),
    })


@register_tool("search_terminology")
def _handle_terminology_search(params: dict, **kwargs: Any) -> Any:
    from tools.terminology_tools import search_terminology
    return search_terminology.invoke({
        "query": str(params.get("query", "")),
        "language": str(params.get("language", "both")),
        "max_results": int(params.get("limit", 10)),
    })


@register_tool("context_knowledge")
def _handle_context_knowledge(params: dict, **kwargs: Any) -> Any:
    query = str(params.get("query", ""))
    return f"### 知识库检索结果\n检索词: *{query}*\n当前后端返回占位结果，后续将对接本地 RAG。"


@register_tool("context_pdf")
def _handle_context_pdf(params: dict, **kwargs: Any) -> Any:
    from tools.document_tools import invoke
    return invoke({
        "file_path": str(params.get("file_path", params.get("pdf_id", ""))),
        "ocr": bool(params.get("ocr", True)),
    })


@register_tool("kreuzberg_extract")
def _handle_kreuzberg(params: dict, **kwargs: Any) -> Any:
    from tools.document_tools import invoke
    return invoke({
        "file_path": str(params.get("file_path", params.get("pdf_id", ""))),
        "ocr": bool(params.get("ocr", True)),
    })


@register_tool("context_chat")
def _handle_context_chat(params: dict, **kwargs: Any) -> Any:
    return "### 最近对话上下文\n当前后端返回占位上下文。"


@register_tool("agent_processor")
async def _handle_agent_processor(params: dict, **kwargs: Any) -> Any:
    import litellm
    from .ai_assist import _get_llm_kwargs

    prompt_template = str(params.get("prompt", ""))
    api_key = kwargs.get("api_key")
    base_url = kwargs.get("base_url")
    model = kwargs.get("model")

    # Priority 1: Frontend injected node-specific credentials
    node_api_key = params.get("_api_key", api_key)
    node_base_url = params.get("_base_url", base_url)
    node_model = params.get("_actual_model")

    # Priority 2: fallback chain
    if not node_model:
        raw_model_id = str(params.get("model_id", ""))
        if "/" in raw_model_id:
            node_model = raw_model_id.split("/", 1)[1]
        else:
            node_model = str(params.get("model", "")) or model or "gpt-4o-mini"

    llm_kwargs = _get_llm_kwargs(node_api_key, node_base_url, node_model)

    try:
        response = await litellm.acompletion(
            **llm_kwargs,
            messages=[{"role": "user", "content": prompt_template}],
        )
        return {
            "text": response.choices[0].message.content,
            "model": response.model,
            "usage": response.usage.model_dump() if response.usage else None,
        }
    except Exception as e:
        raise RuntimeError(f"LLM Processor Failed: {str(e)}")


@register_tool("data_merge")
def _handle_data_merge(params: dict, **kwargs: Any) -> Any:
    return {"text": '[Placeholder] 数据工具 "data_merge" 结果。'}


@register_tool("data_filter")
def _handle_data_filter(params: dict, **kwargs: Any) -> Any:
    return {"text": '[Placeholder] 数据工具 "data_filter" 结果。'}


@register_tool("data_export")
def _handle_data_export(params: dict, **kwargs: Any) -> Any:
    return {"text": '[Placeholder] 数据工具 "data_export" 结果。'}
