"""Tests for backend orchestrator workflow parser."""

from orchestrator.models import WorkflowDefinition
from orchestrator.parser import WorkflowParser


def _workflow_payload():
    return {
        "id": "wf-1",
        "name": "Test",
        "nodes": [
            {
                "id": "start-node",
                "type": "start",
                "name": "开始",
                "tool": "trigger_manual",
                "params": {},
                "execution": {"mode": "sync", "timeout": 30, "retries": 0},
                "output": {"format": "json", "display": "inline"},
            },
            {
                "id": "node-1",
                "type": "tool",
                "name": "Search",
                "tool": "web_search",
                "params": {"query": "LLM"},
                "execution": {"mode": "sync", "timeout": 30, "retries": 0},
                "output": {"format": "json", "display": "inline"},
            },
            {
                "id": "end-node",
                "type": "end",
                "name": "结束",
                "tool": "end_node",
                "params": {},
                "execution": {"mode": "sync", "timeout": 30, "retries": 0},
                "output": {"format": "json", "display": "inline"},
            },
        ],
        "edges": [
            {"id": "e1", "source": "start-node", "target": "node-1"},
            {"id": "e2", "source": "node-1", "target": "end-node"},
        ],
        "config": {
            "defaultModel": "deepseek-v3",
            "maxConcurrency": 3,
            "timeout": 300,
            "errorHandling": "continue",
        },
    }


def test_parser_validate_success():
    workflow = WorkflowDefinition.model_validate(_workflow_payload())
    parser = WorkflowParser(workflow)
    assert parser.validate() == []


def test_parser_topological_levels():
    workflow = WorkflowDefinition.model_validate(_workflow_payload())
    parser = WorkflowParser(workflow)
    levels = parser.topological_levels()
    assert levels == [["start-node"], ["node-1"], ["end-node"]]


def test_parser_validate_cycle():
    payload = _workflow_payload()
    payload["edges"].append({"id": "e3", "source": "end-node", "target": "start-node"})
    workflow = WorkflowDefinition.model_validate(payload)
    parser = WorkflowParser(workflow)
    errors = parser.validate()
    assert any("循环" in error for error in errors)
