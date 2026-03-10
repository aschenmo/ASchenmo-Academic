"""BioDiagram generation service.

Pipeline:
1. Gather context text (reference text + KB parsed markdown by doc_id)
2. Extract entities/relations (LLM first, heuristic fallback)
3. Match icons from local bio_icons SQLite table
4. Build intermediate graph JSON
5. Render deterministic mxGraph XML
"""

from __future__ import annotations

import base64
import json
import os
import re
import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple
from xml.sax.saxutils import escape

try:
    import litellm
except Exception:  # pragma: no cover - optional dependency in local dev
    litellm = None


RELATION_PATTERNS: Sequence[Tuple[str, str]] = (
    (r"(.+?)\s+(?:activates?|promotes?|induces?|upregulates?)\s+(.+)", "activation"),
    (r"(.+?)\s+(?:inhibits?|suppresses?|downregulates?)\s+(.+)", "inhibition"),
    (r"(.+?)\s+(?:causes?|leads to|results in)\s+(.+)", "causal"),
    (r"(.+?)\s*(?:激活|促进|上调)\s*(.+)", "activation"),
    (r"(.+?)\s*(?:抑制|阻断|下调)\s*(.+)", "inhibition"),
    (r"(.+?)\s*(?:导致|引起)\s*(.+)", "causal"),
)


@dataclass
class DiagramNode:
    id: str
    label: str
    node_type: str
    icon_path: Optional[str]
    x: int
    y: int
    width: int = 140
    height: int = 80


@dataclass
class DiagramEdge:
    id: str
    source: str
    target: str
    relation: str
    label: str


def _kb_db_path() -> Path:
    return Path.home() / ".ASchenmo-Academic" / "database.sqlite"


def _load_doc_context(doc_id: Optional[str]) -> Tuple[Optional[str], str]:
    if not doc_id:
        return None, ""
    db_path = _kb_db_path()
    if not db_path.exists():
        return None, ""

    try:
        with sqlite3.connect(str(db_path)) as conn:
            row = conn.execute(
                "SELECT title, parsed_md FROM kb_documents WHERE id = ? LIMIT 1",
                (doc_id,),
            ).fetchone()
            if not row:
                return None, ""
            title = row[0] or None
            parsed_md = row[1] or ""
            return title, parsed_md
    except Exception:
        return None, ""


def _split_sentences(text: str) -> List[str]:
    raw = re.split(r"[\n。！？!?;；]+", text)
    return [s.strip() for s in raw if s.strip()]


def _clean_entity(raw: str) -> str:
    text = raw.strip()
    text = re.sub(r"^[\s\-\d\.\)\(,:，：]+", "", text)
    text = re.sub(r"[\s,，。；;:：]+$", "", text)
    return text[:80]


async def _extract_with_llm(prompt: str, context_text: str) -> Optional[Dict[str, Any]]:
    if litellm is None:
        return None
    api_key = os.getenv("OPENAI_API_KEY") or os.getenv("LITELLM_API_KEY")
    if not api_key:
        return None

    model = os.getenv("BIODIAGRAM_LLM_MODEL", os.getenv("DEFAULT_MODEL", "gpt-4o-mini"))
    user_prompt = (
        "你是生物机制图信息抽取器。"
        "请从以下内容中抽取实体和关系，输出严格 JSON。"
        "JSON schema: {\"title\": str, \"entities\": [{\"name\": str, \"type\": str}], "
        "\"relations\": [{\"source\": str, \"target\": str, \"relation\": str, \"label\": str}]}\n\n"
        f"用户需求: {prompt}\n\n"
        f"参考内容:\n{context_text[:6000]}"
    )

    try:
        resp = await litellm.acompletion(
            model=model,
            messages=[
                {"role": "system", "content": "输出严格 JSON，不要 markdown 代码块。"},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.2,
        )
        content = resp.choices[0].message.content or ""
        # Remove optional fenced wrappers
        content = content.strip().removeprefix("```json").removesuffix("```").strip()
        data = json.loads(content)
        if isinstance(data, dict) and "entities" in data and "relations" in data:
            return data
    except Exception:
        return None
    return None


def _extract_with_rules(prompt: str, context_text: str) -> Dict[str, Any]:
    text = f"{prompt}\n{context_text}"
    sentences = _split_sentences(text)
    entities: Dict[str, Dict[str, str]] = {}
    relations: List[Dict[str, str]] = []

    for sentence in sentences:
        for pattern, relation_type in RELATION_PATTERNS:
            m = re.search(pattern, sentence, flags=re.IGNORECASE)
            if not m:
                continue
            source = _clean_entity(m.group(1))
            target = _clean_entity(m.group(2))
            if not source or not target or source == target:
                continue
            entities.setdefault(source, {"name": source, "type": "molecule"})
            entities.setdefault(target, {"name": target, "type": "molecule"})
            relations.append(
                {
                    "source": source,
                    "target": target,
                    "relation": relation_type,
                    "label": relation_type,
                }
            )
            break

    # Fallback: build a simple linear flow from prompt keywords
    if not relations:
        tokens = re.findall(r"[A-Za-z][A-Za-z0-9_\-]{2,}|[\u4e00-\u9fff]{2,8}", prompt)
        uniq: List[str] = []
        for tok in tokens:
            if tok not in uniq:
                uniq.append(tok)
            if len(uniq) >= 4:
                break
        if len(uniq) < 2:
            uniq = ["Input Signal", "Cellular Response"]
        for tok in uniq:
            entities.setdefault(tok, {"name": tok, "type": "molecule"})
        for i in range(len(uniq) - 1):
            relations.append(
                {
                    "source": uniq[i],
                    "target": uniq[i + 1],
                    "relation": "causal",
                    "label": "causal",
                }
            )

    return {
        "title": "Auto-generated BioDiagram",
        "entities": list(entities.values()),
        "relations": relations,
    }


def _find_icon_for_entity(name: str) -> Optional[str]:
    db_path = _kb_db_path()
    if not db_path.exists():
        return None

    keywords = [k for k in re.findall(r"[A-Za-z0-9]+|[\u4e00-\u9fff]{1,8}", name.lower()) if len(k) >= 2]
    if not keywords:
        return None

    try:
        with sqlite3.connect(str(db_path)) as conn:
            for kw in keywords[:3]:
                like = f"%{kw}%"
                row = conn.execute(
                    """
                    SELECT file_path FROM bio_icons
                    WHERE lower(name) LIKE ? OR lower(category) LIKE ? OR lower(tags) LIKE ?
                    LIMIT 1
                    """,
                    (like, like, like),
                ).fetchone()
                if row and row[0]:
                    return row[0]
    except Exception:
        return None
    return None


def _icon_path_to_data_uri(icon_path: Optional[str]) -> Optional[str]:
    if not icon_path:
        return None
    path = Path(icon_path)
    if not path.exists():
        return None
    try:
        raw = path.read_bytes()
        encoded = base64.b64encode(raw).decode("ascii")
        return f"data:image/svg+xml;base64,{encoded}"
    except Exception:
        return None


def _layout_graph(entities: List[Dict[str, str]], relations: List[Dict[str, str]]) -> Tuple[List[DiagramNode], List[DiagramEdge]]:
    name_to_id: Dict[str, str] = {}
    nodes: List[DiagramNode] = []
    edges: List[DiagramEdge] = []

    # Build node order: keep entity order from extractor
    for idx, ent in enumerate(entities):
        label = ent.get("name", "").strip() or f"Entity {idx + 1}"
        node_id = f"n{idx + 1}"
        name_to_id[label] = node_id

        col = idx % 4
        row = idx // 4
        x = 60 + col * 240
        y = 80 + row * 180
        nodes.append(
            DiagramNode(
                id=node_id,
                label=label,
                node_type=ent.get("type", "molecule"),
                icon_path=_find_icon_for_entity(label),
                x=x,
                y=y,
            )
        )

    # Ensure relation entities exist
    for rel in relations:
        for key in ("source", "target"):
            label = rel.get(key, "").strip()
            if label and label not in name_to_id:
                idx = len(nodes)
                node_id = f"n{idx + 1}"
                name_to_id[label] = node_id
                col = idx % 4
                row = idx // 4
                nodes.append(
                    DiagramNode(
                        id=node_id,
                        label=label,
                        node_type="molecule",
                        icon_path=_find_icon_for_entity(label),
                        x=60 + col * 240,
                        y=80 + row * 180,
                    )
                )

    for idx, rel in enumerate(relations):
        src = name_to_id.get(rel.get("source", "").strip())
        tgt = name_to_id.get(rel.get("target", "").strip())
        if not src or not tgt or src == tgt:
            continue
        relation = rel.get("relation", "causal")
        label = rel.get("label", relation)
        edges.append(
            DiagramEdge(
                id=f"e{idx + 1}",
                source=src,
                target=tgt,
                relation=relation,
                label=label,
            )
        )

    return nodes, edges


def _edge_style(relation: str) -> str:
    base = "rounded=0;orthogonalLoop=1;jettySize=auto;html=1;endArrow=block;strokeWidth=2;"
    if relation == "inhibition":
        return base + "strokeColor=#dc2626;endArrow=block;endFill=0;"
    if relation == "activation":
        return base + "strokeColor=#16a34a;endArrow=block;endFill=1;"
    return base + "strokeColor=#2563eb;endArrow=block;endFill=1;"


def _build_mxgraph_xml(nodes: List[DiagramNode], edges: List[DiagramEdge]) -> str:
    lines: List[str] = [
        "<mxGraphModel dx=\"1200\" dy=\"900\" grid=\"1\" gridSize=\"10\" guides=\"1\" tooltips=\"1\" connect=\"1\" arrows=\"1\" fold=\"1\" page=\"1\" pageScale=\"1\" pageWidth=\"1600\" pageHeight=\"1200\" math=\"0\" shadow=\"0\">",
        "  <root>",
        "    <mxCell id=\"0\"/>",
        "    <mxCell id=\"1\" parent=\"0\"/>",
    ]

    for node in nodes:
        data_uri = _icon_path_to_data_uri(node.icon_path)
        label = escape(node.label)
        if data_uri:
            style = (
                "shape=image;verticalLabelPosition=bottom;verticalAlign=top;imageAspect=1;"
                f"aspect=fixed;image={data_uri};fontSize=12;html=1;spacingTop=4;"
            )
            width, height = 120, 120
        else:
            style = (
                "rounded=1;whiteSpace=wrap;html=1;fillColor=#f8fafc;strokeColor=#94a3b8;"
                "fontSize=13;fontColor=#0f172a;align=center;verticalAlign=middle;"
            )
            width, height = node.width, node.height

        lines.append(
            f"    <mxCell id=\"{node.id}\" value=\"{label}\" style=\"{style}\" vertex=\"1\" parent=\"1\">"
        )
        lines.append(
            f"      <mxGeometry x=\"{node.x}\" y=\"{node.y}\" width=\"{width}\" height=\"{height}\" as=\"geometry\"/>"
        )
        lines.append("    </mxCell>")

    for edge in edges:
        label = escape(edge.label)
        style = _edge_style(edge.relation)
        lines.append(
            f"    <mxCell id=\"{edge.id}\" value=\"{label}\" style=\"{style}\" edge=\"1\" parent=\"1\" source=\"{edge.source}\" target=\"{edge.target}\">"
        )
        lines.append("      <mxGeometry relative=\"1\" as=\"geometry\"/>")
        lines.append("    </mxCell>")

    lines.extend(["  </root>", "</mxGraphModel>"])
    return "\n".join(lines)


async def generate_biodiagram(
    prompt: str,
    doc_id: Optional[str] = None,
    reference_text: Optional[str] = None,
) -> Dict[str, Any]:
    doc_title, doc_md = _load_doc_context(doc_id)
    merged_context = "\n\n".join(
        part for part in [reference_text or "", doc_md] if part and part.strip()
    )

    extracted = await _extract_with_llm(prompt, merged_context)
    if extracted is None:
        extracted = _extract_with_rules(prompt, merged_context)

    entities = extracted.get("entities", [])
    relations = extracted.get("relations", [])
    nodes, edges = _layout_graph(entities, relations)
    mxgraph_xml = _build_mxgraph_xml(nodes, edges)

    return {
        "success": True,
        "source_doc_id": doc_id,
        "source_doc_title": doc_title,
        "title": extracted.get("title") or doc_title or "BioDiagram",
        "diagram_json": {
            "nodes": [
                {
                    "id": n.id,
                    "label": n.label,
                    "type": n.node_type,
                    "icon_path": n.icon_path,
                    "x": n.x,
                    "y": n.y,
                }
                for n in nodes
            ],
            "edges": [
                {
                    "id": e.id,
                    "source": e.source,
                    "target": e.target,
                    "relation": e.relation,
                    "label": e.label,
                }
                for e in edges
            ],
        },
        "mxgraph_xml": mxgraph_xml,
        "stats": {
            "entity_count": len(nodes),
            "relation_count": len(edges),
            "context_chars": len(merged_context),
        },
    }
