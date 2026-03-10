"""Workflow parser and validation for orchestrator execution."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from typing import Dict, List, Optional, Set

from .models import WorkflowDefinition, WorkflowEdge, WorkflowNode


@dataclass
class ParsedWorkflow:
    workflow: WorkflowDefinition
    node_map: Dict[str, WorkflowNode]
    start_nodes: List[str]
    end_nodes: List[str]


class WorkflowParser:
    """Parses and validates workflow graph payloads from frontend."""

    def __init__(self, workflow: WorkflowDefinition):
        self.workflow = workflow
        self.node_map: Dict[str, WorkflowNode] = {node.id: node for node in workflow.nodes}
        self.start_nodes = [node.id for node in workflow.nodes if node.type == "start"]
        self.end_nodes = [node.id for node in workflow.nodes if node.type == "end"]

    def parse(self) -> ParsedWorkflow:
        return ParsedWorkflow(
            workflow=self.workflow,
            node_map=self.node_map,
            start_nodes=self.start_nodes,
            end_nodes=self.end_nodes,
        )

    def validate(self) -> List[str]:
        errors: List[str] = []

        if not self.workflow.nodes:
            errors.append("工作流为空，至少需要 1 个节点。")
            return errors

        if not self.start_nodes:
            errors.append("工作流缺少 START 节点。")

        if not self.end_nodes:
            errors.append("工作流缺少 END 节点。")

        for edge in self.workflow.edges:
            if edge.source not in self.node_map:
                errors.append(f"连线 {edge.id} 的 source 不存在: {edge.source}")
            if edge.target not in self.node_map:
                errors.append(f"连线 {edge.id} 的 target 不存在: {edge.target}")

        if self._has_cycle():
            errors.append("工作流图存在循环，当前解析器仅支持 DAG + 条件分支。")

        return errors

    def topological_levels(self, active_edges: Optional[List[WorkflowEdge]] = None) -> List[List[str]]:
        edges = active_edges if active_edges is not None else self.workflow.edges
        in_degree = {node.id: 0 for node in self.workflow.nodes}
        adj: Dict[str, List[str]] = {node.id: [] for node in self.workflow.nodes}

        for edge in edges:
            if edge.source not in in_degree or edge.target not in in_degree:
                continue
            in_degree[edge.target] += 1
            adj[edge.source].append(edge.target)

        queue = deque([node_id for node_id, degree in in_degree.items() if degree == 0])
        levels: List[List[str]] = []

        while queue:
            level_size = len(queue)
            current_level: List[str] = []
            for _ in range(level_size):
                node_id = queue.popleft()
                current_level.append(node_id)
                for nxt in adj.get(node_id, []):
                    in_degree[nxt] -= 1
                    if in_degree[nxt] == 0:
                        queue.append(nxt)
            levels.append(current_level)

        return levels

    def reachable_nodes(self, active_edges: Optional[List[WorkflowEdge]] = None) -> Set[str]:
        edges = active_edges if active_edges is not None else self.workflow.edges
        adj: Dict[str, List[str]] = {}
        for edge in edges:
            adj.setdefault(edge.source, []).append(edge.target)

        reachable: Set[str] = set()
        queue = deque(self.start_nodes)
        while queue:
            node_id = queue.popleft()
            if node_id in reachable:
                continue
            reachable.add(node_id)
            for nxt in adj.get(node_id, []):
                if nxt not in reachable:
                    queue.append(nxt)
        return reachable

    def _has_cycle(self) -> bool:
        levels = self.topological_levels(self.workflow.edges)
        visited_count = sum(len(level) for level in levels)
        return visited_count != len(self.workflow.nodes)
