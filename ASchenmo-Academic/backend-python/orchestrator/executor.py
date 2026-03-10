"""Workflow runtime executor using LangGraph with streaming execution events."""

from __future__ import annotations

import asyncio
import json
import re
import time
from typing import Any, AsyncIterator, Dict, List, Optional, Set, Tuple, TypedDict, Union

import litellm
from langgraph.graph import END, StateGraph
from langgraph.checkpoint.memory import MemorySaver
from langgraph.types import interrupt

from .models import ExecutionEvent, WorkflowDefinition, WorkflowEdge, WorkflowNode
from .parser import WorkflowParser
from .tool_registry import dispatch_tool, get_registered_tool


VAR_PATTERN = re.compile(r"\{\{([A-Za-z0-9_.-]+)\}\}")


class WorkflowState(TypedDict):
    """LangGraph state for workflow execution."""
    completed_results: Dict[str, Any]
    active_edges: List[WorkflowEdge]
    # P7: Changed from Set to List for JSON serialization compatibility with checkpointers
    skipped_nodes: List[str]
    last_node_id: Optional[str]
    error: Optional[str]
    # Internal map for quick access
    node_map: Dict[str, WorkflowNode]
    # Data from human approvals
    approval_data: Dict[str, Any]
    # Flag to stop execution
    stop_execution: bool


def _invoke_web_search(payload: Dict[str, Any]) -> Any:
    from tools.search_tools import web_search
    return web_search.invoke(payload)


def _invoke_academic_search(payload: Dict[str, Any]) -> Any:
    from tools.search_tools import academic_search
    return academic_search.invoke(payload)


def _invoke_translate(payload: Dict[str, Any]) -> Any:
    from tools.terminology_tools import translate_terminology
    return translate_terminology.invoke(payload)


def _invoke_definition(payload: Dict[str, Any]) -> Any:
    from tools.terminology_tools import get_terminology_definition
    return get_terminology_definition.invoke(payload)


def _invoke_terminology_search(payload: Dict[str, Any]) -> Any:
    from tools.terminology_tools import search_terminology
    return search_terminology.invoke(payload)


def _invoke_document_intelligence(payload: Dict[str, Any]) -> Any:
    from tools.document_tools import invoke
    return invoke(payload)


def make_event(
    event_type: str,
    node_id: str,
    *,
    data: Any = None,
    error: Optional[str] = None,
) -> Dict[str, Any]:
    event = ExecutionEvent(
        type=event_type,  # type: ignore[arg-type]
        nodeId=node_id,
        timestamp=int(time.time() * 1000),
        data=data,
        error=error,
    )
    return event.model_dump()


def read_path_value(source: Any, segments: List[str]) -> Any:
    value = source
    for segment in segments:
        if isinstance(value, dict) and segment in value:
            value = value[segment]
            continue
        if isinstance(value, list):
            if segment.isdigit():
                index = int(segment)
                if 0 <= index < len(value):
                    value = value[index]
                    continue
            if segment == "length":
                value = len(value)
                continue
        if isinstance(value, (str, bytes)) and segment == "length":
            value = len(value)
            continue
        return None
    return value


def resolve_output_path(
    source_value: Any,
    path_segments: List[str],
    source_node_id: Optional[str] = None,
    source_alias: Optional[str] = None,
) -> Any:
    if not path_segments:
        return source_value

    segments = list(path_segments)
    if source_node_id and segments and segments[0] == source_node_id:
        segments = segments[1:]
    elif source_alias and segments and segments[0] == source_alias:
        segments = segments[1:]

    if segments and segments[0] in {"output", "result"}:
        segments = segments[1:]

    if not segments:
        return source_value
    return read_path_value(source_value, segments)


def evaluate_condition(node: WorkflowNode, resolved_params: Dict[str, Any]) -> bool:
    config = node.conditionConfig
    if not config or not config.field:
        return False

    field_segments = [seg for seg in config.field.split(".") if seg]
    actual_value = read_path_value(resolved_params, field_segments) if field_segments else resolved_params.get(config.field)
    target_value = config.value

    if actual_value is None:
        actual_value = ""

    op = config.operator
    if op == "equals":
        return str(actual_value) == str(target_value)
    if op == "not_equals":
        return str(actual_value) != str(target_value)
    if op == "contains":
        return str(target_value) in str(actual_value)
    if op == "gt":
        try:
            return float(actual_value) > float(target_value)
        except (ValueError, TypeError): return False
    if op == "lt":
        try:
            return float(actual_value) < float(target_value)
        except (ValueError, TypeError): return False
    if op == "gte":
        try:
            return float(actual_value) >= float(target_value)
        except (ValueError, TypeError): return False
    if op == "lte":
        try:
            return float(actual_value) <= float(target_value)
        except (ValueError, TypeError): return False
    if op == "is_empty":
        return actual_value in ("", None, []) or (isinstance(actual_value, dict) and len(actual_value) == 0)
    if op == "not_empty":
        return not (actual_value in ("", None, []) or (isinstance(actual_value, dict) and len(actual_value) == 0))
    return False


def merge_data_mapping(
    workflow: WorkflowDefinition,
    node: WorkflowNode,
    completed_results: Dict[str, Any],
) -> Dict[str, Any]:
    params: Dict[str, Any] = dict(node.params or {})

    if node.type == "start" and node.triggerConfig and node.triggerConfig.type == "manual":
        params["input_text"] = node.triggerConfig.manualInput or ""

    for edge in workflow.edges:
        if edge.target != node.id or not edge.dataMapping:
            continue
        if edge.source not in completed_results:
            continue

        source_value = completed_results.get(edge.source)
        source_node = next((n for n in workflow.nodes if n.id == edge.source), None)
        source_alias = source_node.outputVariable.strip() if source_node and source_node.outputVariable else None

        for target_field, source_expr in edge.dataMapping.items():
            match = re.match(r"^\{\{(.+)\}\}$", source_expr)
            if not match:
                params[target_field] = source_expr
                continue

            path = [p for p in match.group(1).split(".") if p]
            value = resolve_output_path(source_value, path, edge.source, source_alias)
            if value is not None:
                params[target_field] = value

    def resolve_var(path_str: str) -> Any:
        path = [p for p in path_str.split(".") if p]
        if not path:
            return None

        var_name = path[0]
        source_node = next(
            (
                n
                for n in workflow.nodes
                if n.id == var_name or (n.outputVariable and n.outputVariable.strip() == var_name)
            ),
            None,
        )
        if not source_node:
            return None
        if source_node.id not in completed_results:
            return None

        source_value = completed_results[source_node.id]
        alias = source_node.outputVariable.strip() if source_node.outputVariable else None
        return resolve_output_path(source_value, path, source_node.id, alias)

    for key, raw_value in list(params.items()):
        if not isinstance(raw_value, str):
            continue

        exact = re.match(r"^\{\{([A-Za-z0-9_.-]+)\}\}$", raw_value)
        if exact:
            resolved = resolve_var(exact.group(1))
            if resolved is not None:
                params[key] = resolved
                continue

        def _replace(match: re.Match[str]) -> str:
            resolved = resolve_var(match.group(1))
            if resolved is None:
                return match.group(0)
            if isinstance(resolved, (dict, list)):
                return json.dumps(resolved, ensure_ascii=False)
            return str(resolved)

        params[key] = VAR_PATTERN.sub(_replace, raw_value)

    return params


async def execute_tool(
    node: WorkflowNode, 
    params: Dict[str, Any], 
    api_key: Optional[str] = None, 
    base_url: Optional[str] = None,
    model: Optional[str] = None
) -> Any:
    if node.type == "start":
        return {
            "message": "工作流开始",
            "trigger": node.triggerConfig.model_dump() if node.triggerConfig else None,
            "initialParams": params,
        }

    if node.type == "end":
        return {
            "message": "工作流结束",
            "action": node.endConfig.outputAction if node.endConfig else None,
            "endConfig": node.endConfig.model_dump() if node.endConfig else None,
            "finalParams": params,
        }

    if node.type == "condition":
        result = evaluate_condition(node, params)
        field = node.conditionConfig.field if node.conditionConfig else ""
        return {
            "condition_met": result,
            "field": field,
            "evaluated_value": read_path_value(params, [p for p in field.split(".") if p]) if field else None,
        }

    if node.type == "loop":
        return {"message": "[Placeholder] 循环节点执行", "loopItems": params.get("items")}

    if node.type == "approval":
        config = node.approvalConfig
        return {
            "type": "approval_request",
            "prompt": config.prompt if config else "请审批工作流继续执行。",
            "requireInput": config.requireInput if config else False,
            "inputLabel": config.inputLabel if config else None,
            "status": "pending",
        }

    tool_id = node.tool or ""

    # P9: Delegate to the tool registry for extensible tool dispatch
    if get_registered_tool(tool_id):
        return await dispatch_tool(tool_id, params, api_key=api_key, base_url=base_url, model=model)

    raise ValueError(f"未知工具: {tool_id}")


class WorkflowRuntime:
    """Executes workflow using LangGraph compiled graphs."""

    def __init__(
        self, 
        workflow: WorkflowDefinition, 
        api_key: Optional[str] = None, 
        base_url: Optional[str] = None, 
        model: Optional[str] = None
    ):
        self.workflow = workflow
        self.parser = WorkflowParser(workflow)
        self.node_map = self.parser.node_map
        self.api_key = api_key
        self.base_url = base_url
        self.model = model
        # P2: Cancellation flag for SSE client disconnect
        self._cancelled = False

    def cancel(self):
        """Signal the runtime to stop execution (called on client disconnect)."""
        self._cancelled = True

    async def _node_runner(self, node_id: str, state: WorkflowState) -> Dict[str, Any]:
        """Core executor for a single node inside LangGraph."""
        if self._cancelled or state.get("stop_execution"):
            return {"stop_execution": True}

        node = self.node_map.get(node_id)
        if not node:
            return {"error": f"Node not found: {node_id}", "stop_execution": True}

        retries = max(0, int(node.execution.retries or 0))
        timeout_seconds = max(1, int(node.execution.timeout or self.workflow.config.timeout or 300))
        
        last_error = None
        result = None
        
        for attempt in range(retries + 1):
            if self._cancelled:
                return {"stop_execution": True}
            try:
                resolved_params = merge_data_mapping(self.workflow, node, state["completed_results"])
                result = await asyncio.wait_for(
                    execute_tool(node, resolved_params, api_key=self.api_key, base_url=self.base_url, model=self.model), 
                    timeout=timeout_seconds
                )
                last_error = None
                break
            except Exception as exc:
                last_error = exc
                if attempt >= retries:
                    break
                # P11: Exponential backoff between retries
                backoff = min(2 ** attempt, 30)
                await asyncio.sleep(backoff)
        
        if last_error:
            stop = self.workflow.config.errorHandling == "stop"
            return {
                "last_node_id": node_id,
                "error": str(last_error),
                "stop_execution": stop
            }

        # Handle Human Approval
        if isinstance(result, dict) and result.get("type") == "approval_request":
            # This triggers an interrupt in LangGraph
            # The value passed to interrupt is what will be returned to the client
            # When resumed, the value provided to graph.athread.update_state or resume will be 'value'
            approval_input = interrupt(result)
            
            # Store approval input if any
            new_results = dict(state["completed_results"])
            new_results[node_id] = {**result, "status": "approved", "userInput": approval_input}
            return {
                "completed_results": new_results,
                "last_node_id": node_id,
                "error": None
            }

        new_results = dict(state["completed_results"])
        new_results[node_id] = result
        
        return {
            "completed_results": new_results,
            "last_node_id": node_id,
            "error": None
        }

    def _build_graph(self) -> StateGraph:
        """Builds LangGraph from workflow definition."""
        workflow_graph = StateGraph(WorkflowState)
        
        # Add nodes
        for node in self.workflow.nodes:
            # Use a factory function to capture the node_id correctly in the closure
            def make_node_func(nid):
                async def node_func(state: WorkflowState):
                    return await self._node_runner(nid, state)
                return node_func
            
            workflow_graph.add_node(node.id, make_node_func(node.id))

        # Add edges
        for edge in self.workflow.edges:
            source_node = self.node_map.get(edge.source)
            if not source_node:
                continue
            
            if source_node.type == "condition":
                continue
            
            workflow_graph.add_edge(edge.source, edge.target)

        # Handle conditional edges
        for node in self.workflow.nodes:
            if node.type == "condition":
                def route_condition(state: WorkflowState, nid=node.id) -> str:
                    result = state["completed_results"].get(nid)
                    if not result or not result.get("condition_met"):
                        return "false"
                    return "true"

                branches = {}
                for edge in self.workflow.edges:
                    if edge.source == node.id:
                        handle = (edge.sourceHandle or "").lower()
                        if handle in {"true", "false"}:
                            branches[handle] = edge.target
                
                if branches:
                    workflow_graph.add_conditional_edges(node.id, route_condition, branches)

        # Entry point
        start_nodes = [n.id for n in self.workflow.nodes if n.type == "start"]
        if start_nodes:
            workflow_graph.set_entry_point(start_nodes[0])

        # End nodes
        for node in self.workflow.nodes:
            if node.type == "end":
                workflow_graph.add_edge(node.id, END)

        return workflow_graph

    def compile_graph(self, checkpointer: Optional[Any] = None):
        """Compiles the graph with optional checkpointer."""
        return self._build_graph().compile(checkpointer=checkpointer)

    async def run_stream(self, thread_id: Optional[str] = None) -> AsyncIterator[Dict[str, Any]]:
        """Executes the LangGraph and yields events."""
        validation_errors = self.parser.validate()
        if validation_errors:
            for message in validation_errors:
                yield make_event("validation-error", "", error=message)
            yield make_event("workflow-complete", "", data={"status": "validation_failed", "errors": validation_errors})
            return

        initial_state: WorkflowState = {
            "completed_results": {},
            "active_edges": list(self.workflow.edges),
            "skipped_nodes": [],  # P7: List instead of Set for serialization
            "last_node_id": None,
            "error": None,
            "node_map": self.node_map,
            "approval_data": {},
            "stop_execution": False
        }
        
        config = {"configurable": {"thread_id": thread_id or str(time.time())}}
        checkpointer = MemorySaver()
        graph = self.compile_graph(checkpointer=checkpointer)

        try:
            async for event in graph.astream(initial_state, config=config, stream_mode="updates"):
                # LangGraph 0.2+ astream with updates yields dict of {node_id: update}
                for node_id, state_update in event.items():
                    if "error" in state_update and state_update["error"]:
                        yield make_event("node-error", node_id, error=state_update["error"])
                        if state_update.get("stop_execution"):
                            yield make_event("workflow-complete", "", data={"status": "failed", "failedNode": node_id, "error": state_update["error"]})
                            return
                    else:
                        result = state_update.get("completed_results", {}).get(node_id)
                        if result and isinstance(result, dict) and result.get("type") == "approval_request":
                            yield make_event("node-pending", node_id, data={"result": result})
                        else:
                            yield make_event("node-start", node_id)
                            yield make_event("node-success", node_id, data={"result": result})

            yield make_event("workflow-complete", "", data={"status": "success", "completedNodes": len(self.workflow.nodes)})
        except Exception as e:
            yield make_event("workflow-complete", "", data={"status": "failed", "error": str(e)})

    async def run_single_node_stream(self, node_id: str, completed_results: Optional[Dict[str, Any]] = None) -> AsyncIterator[Dict[str, Any]]:
        """Backward compatibility for single node execution."""
        node = self.node_map.get(node_id)
        if not node:
            yield make_event("validation-error", node_id, error=f"Node not found: {node_id}")
            return

        yield make_event("node-start", node_id, data={"mode": "single"})
        
        state: WorkflowState = {
            "completed_results": dict(completed_results or {}),
            "active_edges": [],
            "skipped_nodes": [],  # P7: List instead of Set for serialization
            "last_node_id": None,
            "error": None,
            "node_map": self.node_map,
            "stop_execution": False
        }
        
        update = await self._node_runner(node_id, state)
        if update.get("error"):
            yield make_event("node-error", node_id, error=update["error"])
            yield make_event("workflow-complete", "", data={"status": "failed", "failedNode": node_id, "error": update["error"]})
        else:
            result = update["completed_results"][node_id]
            yield make_event("node-success", node_id, data={"result": result})
            yield make_event("workflow-complete", "", data={"status": "success", "mode": "single", "nodeId": node_id})
