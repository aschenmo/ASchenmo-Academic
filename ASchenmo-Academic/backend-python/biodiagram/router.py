"""FastAPI router for BioDiagram generation."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

from .service import generate_biodiagram


router = APIRouter(prefix="/biodiagram", tags=["biodiagram"])


class GenerateRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    prompt: str
    doc_id: Optional[str] = None
    reference_text: Optional[str] = None


class GenerateResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    success: bool
    source_doc_id: Optional[str] = None
    source_doc_title: Optional[str] = None
    title: str
    diagram_json: Dict[str, Any]
    mxgraph_xml: str
    stats: Dict[str, Any]


@router.post("/generate", response_model=GenerateResponse)
async def generate(request: GenerateRequest) -> GenerateResponse:
    result = await generate_biodiagram(
        prompt=request.prompt,
        doc_id=request.doc_id,
        reference_text=request.reference_text,
    )
    return GenerateResponse(**result)

