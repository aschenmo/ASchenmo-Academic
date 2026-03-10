"""FastAPI router for orchestrator workflow execution."""

from __future__ import annotations

import asyncio
import json
import logging
from typing import AsyncIterator

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from .executor import WorkflowRuntime
from .models import ExecuteSingleNodeRequest, ExecuteWorkflowRequest, GenerateWorkflowRequest
from .ai_assist import AiAssistRequest, suggest_node_config, generate_workflow_from_nl

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/orchestrator", tags=["orchestrator"])


def _mask_key(key: str | None) -> str:
    """P3: Mask API key for safe logging."""
    if not key:
        return "<none>"
    if len(key) <= 8:
        return "****"
    return f"{key[:4]}...{key[-4:]}"


@router.post("/execute")
async def execute_workflow(request: ExecuteWorkflowRequest):
    runtime = WorkflowRuntime(
        request.workflow, 
        api_key=request.api_key, 
        base_url=request.base_url, 
        model=request.model
    )
    events = []
    async for event in runtime.run_stream():
        events.append(event)
    return {"success": True, "events": events}


@router.post("/execute/stream")
async def execute_workflow_stream(request: ExecuteWorkflowRequest):
    logger.info("[Orchestrator] Execute stream: workflow=%s, model=%s, api_key=%s",
                request.workflow.name, request.model, _mask_key(request.api_key))
    runtime = WorkflowRuntime(
        request.workflow, 
        api_key=request.api_key, 
        base_url=request.base_url, 
        model=request.model
    )

    async def event_stream() -> AsyncIterator[str]:
        try:
            async for event in runtime.run_stream():
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except asyncio.CancelledError:
            # P2: Client disconnected — cancel the runtime to stop LLM calls
            logger.warning("[Orchestrator] Client disconnected, cancelling workflow execution")
            runtime.cancel()
            raise

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/execute-single")
async def execute_single_node(request: ExecuteSingleNodeRequest):
    runtime = WorkflowRuntime(
        request.workflow, 
        api_key=request.api_key, 
        base_url=request.base_url, 
        model=request.model
    )
    events = []
    async for event in runtime.run_single_node_stream(request.nodeId, request.completedResults):
        events.append(event)
    return {"success": True, "events": events}


@router.post("/execute-single/stream")
async def execute_single_node_stream(request: ExecuteSingleNodeRequest):
    logger.info("[Orchestrator] Execute single node: node=%s, model=%s, api_key=%s",
                request.nodeId, request.model, _mask_key(request.api_key))
    runtime = WorkflowRuntime(
        request.workflow, 
        api_key=request.api_key, 
        base_url=request.base_url, 
        model=request.model
    )

    async def event_stream() -> AsyncIterator[str]:
        try:
            async for event in runtime.run_single_node_stream(request.nodeId, request.completedResults):
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except asyncio.CancelledError:
            # P2: Client disconnected — cancel the runtime
            logger.warning("[Orchestrator] Client disconnected during single-node execution")
            runtime.cancel()
            raise

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/generate")
async def generate_workflow(request: GenerateWorkflowRequest):
    """Generates a workflow JSON from a natural language prompt."""
    return await generate_workflow_from_nl(
        prompt=request.prompt,
        api_key=request.api_key,
        base_url=request.base_url,
        model=request.model,
    )

@router.post("/ai-assist")
async def ai_assist(request: AiAssistRequest):
    return await suggest_node_config(request)
