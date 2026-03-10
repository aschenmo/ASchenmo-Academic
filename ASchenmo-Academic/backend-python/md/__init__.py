"""
md/router.py — FastAPI routes for Markdown AI writing assistant.
"""

from fastapi import APIRouter
from pydantic import BaseModel
from typing import Optional
from tools.md_tools import rewrite_selection, expand_paragraph, generate_outline, translate_text

router = APIRouter(prefix="/md", tags=["markdown"])


class RewriteRequest(BaseModel):
    text: str
    style: str = "academic"  # academic | concise | elaborate | formal

class ExpandRequest(BaseModel):
    text: str
    context: Optional[str] = None

class OutlineRequest(BaseModel):
    topic: str

class TranslateRequest(BaseModel):
    text: str
    target_lang: str = "en"

class MdActionResponse(BaseModel):
    success: bool
    result: str
    error: Optional[str] = None


@router.post("/rewrite", response_model=MdActionResponse)
async def api_rewrite(request: RewriteRequest):
    """改写选区文本"""
    result = await rewrite_selection(request.text, request.style)
    return MdActionResponse(**result)


@router.post("/expand", response_model=MdActionResponse)
async def api_expand(request: ExpandRequest):
    """扩写段落"""
    result = await expand_paragraph(request.text, request.context or "")
    return MdActionResponse(**result)


@router.post("/outline", response_model=MdActionResponse)
async def api_outline(request: OutlineRequest):
    """生成综述大纲"""
    result = await generate_outline(request.topic)
    return MdActionResponse(**result)


@router.post("/translate", response_model=MdActionResponse)
async def api_translate(request: TranslateRequest):
    """翻译文本"""
    result = await translate_text(request.text, request.target_lang)
    return MdActionResponse(**result)
