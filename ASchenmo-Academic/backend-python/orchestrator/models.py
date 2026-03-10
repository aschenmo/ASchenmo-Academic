"""Pydantic models for workflow orchestrator requests/events."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


EventType = Literal[
    "node-start",
    "node-success",
    "node-error",
    "node-pending",
    "workflow-complete",
    "validation-error",
]


class TriggerConfig(BaseModel):
    model_config = ConfigDict(extra="allow")

    type: str = "manual"
    manualInput: Optional[str] = None
    cron: Optional[str] = None
    cronDescription: Optional[str] = None
    eventSource: Optional[str] = None
    eventFilter: Optional[str] = None
    webhookPath: Optional[str] = None
    moduleSource: Optional[str] = None
    moduleAction: Optional[str] = None


class EndNodeConfig(BaseModel):
    model_config = ConfigDict(extra="allow")

    outputAction: str = "notify"
    notifyMessage: Optional[str] = None
    knowledgeCollection: Optional[str] = None
    downloadFilename: Optional[str] = None
    downloadFormat: Optional[str] = None


class ConditionConfig(BaseModel):
    model_config = ConfigDict(extra="allow")

    field: str = ""
    operator: str = "not_empty"
    value: str = ""
    trueBranchLabel: Optional[str] = None
    falseBranchLabel: Optional[str] = None


class ApprovalConfig(BaseModel):
    model_config = ConfigDict(extra="allow")

    prompt: str = "请确认是否继续执行下一步。"
    requireInput: bool = False
    inputLabel: Optional[str] = None
    inputPlaceholder: Optional[str] = None


class NodeExecution(BaseModel):
    model_config = ConfigDict(extra="allow")

    mode: str = "sync"
    timeout: Optional[int] = 30
    retries: Optional[int] = 0
    model: Optional[str] = None
    concurrency: Optional[int] = None


class NodeOutput(BaseModel):
    model_config = ConfigDict(extra="allow")

    format: str = "json"
    display: str = "inline"
    transform: Optional[str] = None


class WorkflowNode(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str
    type: str
    name: str
    tool: Optional[str] = None
    params: Dict[str, Any] = Field(default_factory=dict)
    position: Dict[str, float] = Field(default_factory=dict)
    execution: NodeExecution = Field(default_factory=NodeExecution)
    output: NodeOutput = Field(default_factory=NodeOutput)
    triggerConfig: Optional[TriggerConfig] = None
    endConfig: Optional[EndNodeConfig] = None
    conditionConfig: Optional[ConditionConfig] = None
    approvalConfig: Optional[ApprovalConfig] = None
    outputVariable: Optional[str] = None


class WorkflowEdge(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str
    source: str
    target: str
    sourceHandle: Optional[str] = None
    targetHandle: Optional[str] = None
    dataMapping: Optional[Dict[str, str]] = None
    edgeType: Optional[str] = None
    label: Optional[str] = None


class WorkflowConfig(BaseModel):
    model_config = ConfigDict(extra="allow")

    defaultModel: str = "deepseek-v3"
    maxConcurrency: int = 3
    timeout: int = 300
    errorHandling: str = "continue"


class WorkflowDefinition(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str
    name: str
    description: Optional[str] = ""
    nodes: List[WorkflowNode] = Field(default_factory=list)
    edges: List[WorkflowEdge] = Field(default_factory=list)
    config: WorkflowConfig = Field(default_factory=WorkflowConfig)
    createdAt: Optional[str] = None
    updatedAt: Optional[str] = None
    version: Optional[int] = 1


class ExecuteWorkflowRequest(BaseModel):
    # P8: 'ignore' drops unknown fields silently (prevents typo bugs without breaking forward compat)
    model_config = ConfigDict(extra="ignore")

    workflow: WorkflowDefinition
    runId: Optional[str] = None
    input: Optional[Dict[str, Any]] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None


class ExecuteSingleNodeRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    workflow: WorkflowDefinition
    nodeId: str
    completedResults: Dict[str, Any] = Field(default_factory=dict)
    runId: Optional[str] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None


class ExecutionEvent(BaseModel):
    model_config = ConfigDict(extra="allow")

    type: EventType
    nodeId: str
    timestamp: int
    data: Optional[Any] = None
    error: Optional[str] = None


class HumanApprovalRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    runId: str
    nodeId: str
    approved: bool
    userInput: Optional[str] = None


class GenerateWorkflowRequest(BaseModel):
    """Request body for NL-to-workflow generation."""
    model_config = ConfigDict(extra="ignore")

    prompt: str
    context: Optional[str] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None
