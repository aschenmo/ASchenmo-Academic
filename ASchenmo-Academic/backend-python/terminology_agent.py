"""
Terminology Agent with Explicit Workflow Logic
包含明确工作流逻辑的术语查询 Agent
"""

import os
from typing import TypedDict, Annotated, Sequence
from langgraph.graph import StateGraph, END
from langgraph.prebuilt import create_react_agent
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage, BaseMessage
from langchain_openai import ChatOpenAI

from tools.terminology_tools import (
    search_terminology,
    translate_terminology,
    get_terminology_definition,
    get_terminology_details,
)
from tools.search_tools import academic_search
from agent_config import AgentConfig


# ============================================================================
# Agent State
# ============================================================================

class TerminologyAgentState(TypedDict):
    """Terminology agent state"""
    messages: Sequence[BaseMessage]
    query: str
    is_chinese: bool
    needs_translation: bool
    needs_definition: bool
    needs_papers: bool
    translation_result: dict
    definition_result: dict
    papers_result: list
    final_answer: str


# ============================================================================
# Workflow Nodes
# ============================================================================

def analyze_query_node(state: TerminologyAgentState) -> TerminologyAgentState:
    """
    Analyze user query to determine workflow
    分析用户查询，确定工作流
    """
    query = state["query"]
    
    # Detect Chinese characters
    is_chinese = any('\u4e00' <= char <= '\u9fff' for char in query)
    
    # Detect intent
    needs_translation = is_chinese and ("搜索" in query or "论文" in query or "研究" in query)
    needs_definition = "什么是" in query or "定义" in query or "解释" in query
    needs_papers = "论文" in query or "研究" in query or "文献" in query
    
    state["is_chinese"] = is_chinese
    state["needs_translation"] = needs_translation
    state["needs_definition"] = needs_definition
    state["needs_papers"] = needs_papers
    
    return state


def translate_node(state: TerminologyAgentState) -> TerminologyAgentState:
    """
    Translate Chinese term to English
    翻译中文术语为英文
    """
    if not state["needs_translation"]:
        return state
    
    query = state["query"]
    
    # Extract term from query (simple heuristic)
    # Remove common words
    term = query.replace("的", "").replace("最新", "").replace("研究", "").replace("论文", "").strip()
    
    try:
        result = translate_terminology.invoke({
            "term": term,
            "source_lang": "zh",
            "target_lang": "en"
        })
        
        if "error" not in result:
            state["translation_result"] = result
            print(f"✅ Translation: {result['source']} → {result['target']}")
        else:
            print(f"❌ Translation failed: {result['error']}")
            state["translation_result"] = {"error": result["error"]}
    except Exception as e:
        print(f"❌ Translation error: {e}")
        state["translation_result"] = {"error": str(e)}
    
    return state


def definition_node(state: TerminologyAgentState) -> TerminologyAgentState:
    """
    Get terminology definition
    获取术语定义
    """
    if not state["needs_definition"]:
        return state
    
    query = state["query"]
    
    # Extract term from query
    term = query.replace("什么是", "").replace("？", "").replace("?", "").strip()
    
    try:
        result = get_terminology_definition.invoke({
            "term": term,
            "language": "zh" if state["is_chinese"] else "en"
        })
        
        if "error" not in result:
            state["definition_result"] = result
            print(f"✅ Definition: {result['term']}")
        else:
            print(f"❌ Definition failed: {result['error']}")
            state["definition_result"] = {"error": result["error"]}
    except Exception as e:
        print(f"❌ Definition error: {e}")
        state["definition_result"] = {"error": str(e)}
    
    return state


def search_papers_node(state: TerminologyAgentState) -> TerminologyAgentState:
    """
    Search academic papers
    搜索学术论文
    """
    if not state["needs_papers"]:
        return state
    
    # Determine search query
    if state.get("translation_result") and "target" in state["translation_result"]:
        # Use translated term
        search_query = state["translation_result"]["target"]
    else:
        # Use original query (if English)
        search_query = state["query"]
    
    try:
        result = academic_search.invoke({
            "query": search_query,
            "provider": "pubmed",
            "use_mesh": True,
            "max_results": 10
        })
        
        if isinstance(result, list) and len(result) > 0:
            state["papers_result"] = result
            print(f"✅ Found {len(result)} papers")
        else:
            print(f"❌ No papers found")
            state["papers_result"] = []
    except Exception as e:
        print(f"❌ Paper search error: {e}")
        state["papers_result"] = []
    
    return state


def synthesize_node(state: TerminologyAgentState) -> TerminologyAgentState:
    """
    Synthesize final answer
    综合生成最终答案
    """
    parts = []
    
    # Add translation
    if state.get("translation_result") and "target" in state["translation_result"]:
        trans = state["translation_result"]
        parts.append(f"**术语翻译**: {trans['source']} → {trans['target']}")
        if trans.get("description"):
            parts.append(f"**描述**: {trans['description']}")
    
    # Add definition
    if state.get("definition_result") and "summary" in state["definition_result"]:
        defn = state["definition_result"]
        parts.append(f"\n**定义**: {defn['summary'][:300]}...")
        parts.append(f"**来源**: {defn['url']}")
    
    # Add papers
    if state.get("papers_result") and len(state["papers_result"]) > 0:
        parts.append(f"\n**相关论文** (共 {len(state['papers_result'])} 篇):")
        for i, paper in enumerate(state["papers_result"][:5], 1):
            title = paper.get("title", "N/A")
            authors = ", ".join(paper.get("authors", [])[:3])
            year = paper.get("year", "N/A")
            parts.append(f"{i}. {title}")
            parts.append(f"   作者: {authors} | 年份: {year}")
    
    final_answer = "\n".join(parts)
    state["final_answer"] = final_answer
    state["messages"].append(AIMessage(content=final_answer))
    
    return state


# ============================================================================
# Build Agent Graph
# ============================================================================

def create_terminology_agent_graph():
    """
    Create terminology agent with explicit workflow
    创建包含明确工作流的术语 Agent
    """
    workflow = StateGraph(TerminologyAgentState)
    
    # Add nodes
    workflow.add_node("analyze", analyze_query_node)
    workflow.add_node("translate", translate_node)
    workflow.add_node("definition", definition_node)
    workflow.add_node("search_papers", search_papers_node)
    workflow.add_node("synthesize", synthesize_node)
    
    # Define edges (workflow)
    workflow.set_entry_point("analyze")
    workflow.add_edge("analyze", "translate")
    workflow.add_edge("translate", "definition")
    workflow.add_edge("definition", "search_papers")
    workflow.add_edge("search_papers", "synthesize")
    workflow.add_edge("synthesize", END)
    
    return workflow.compile()


# ============================================================================
# Simple ReAct Agent (Alternative)
# ============================================================================

def create_simple_terminology_agent():
    """
    Create simple ReAct agent with system prompt
    创建简单的 ReAct Agent（带系统提示词）
    """
    # Initialize LLM
    llm = ChatOpenAI(
        model=os.getenv("DEFAULT_MODEL", "gpt-4o-mini"),
        temperature=0.7,
    )
    
    # Get system message
    system_message = AgentConfig.get_system_message(AgentConfig.TERMINOLOGY_AGENT)
    
    # Create agent with tools
    tools = [
        search_terminology,
        translate_terminology,
        get_terminology_definition,
        get_terminology_details,
        academic_search,
    ]
    
    agent = create_react_agent(
        llm,
        tools=tools,
        state_modifier=system_message
    )
    
    return agent


# ============================================================================
# Usage Examples
# ============================================================================

def example_explicit_workflow():
    """Example: Explicit workflow agent"""
    print("=" * 60)
    print("Example 1: Explicit Workflow Agent")
    print("=" * 60)
    
    agent = create_terminology_agent_graph()
    
    # Test query
    query = "量子计算的最新研究"
    
    result = agent.invoke({
        "messages": [HumanMessage(content=query)],
        "query": query,
        "is_chinese": False,
        "needs_translation": False,
        "needs_definition": False,
        "needs_papers": False,
        "translation_result": {},
        "definition_result": {},
        "papers_result": [],
        "final_answer": "",
    })
    
    print(f"\nQuery: {query}")
    print(f"\nWorkflow:")
    print(f"- Is Chinese: {result['is_chinese']}")
    print(f"- Needs Translation: {result['needs_translation']}")
    print(f"- Needs Definition: {result['needs_definition']}")
    print(f"- Needs Papers: {result['needs_papers']}")
    print(f"\nFinal Answer:")
    print(result["final_answer"])


def example_react_agent():
    """Example: ReAct agent with system prompt"""
    print("\n" + "=" * 60)
    print("Example 2: ReAct Agent with System Prompt")
    print("=" * 60)
    
    agent = create_simple_terminology_agent()
    
    # Test query
    query = "什么是深度学习？"
    
    result = agent.invoke({
        "messages": [HumanMessage(content=query)]
    })
    
    print(f"\nQuery: {query}")
    print(f"\nResponse:")
    print(result["messages"][-1].content)


def example_workflow_validation():
    """Example: Validate agent workflow"""
    print("\n" + "=" * 60)
    print("Example 3: Workflow Validation")
    print("=" * 60)
    
    from agent_config import WorkflowValidator
    
    # Simulate agent steps
    steps = [
        {"tool": "translate_terminology", "params": {"source_lang": "zh", "target_lang": "en"}},
        {"tool": "academic_search", "params": {"provider": "pubmed", "use_mesh": True}}
    ]
    
    is_valid = WorkflowValidator.validate_chinese_to_english_search(steps)
    print(f"Workflow valid: {is_valid}")
    
    # Check MeSH usage
    mesh_valid = WorkflowValidator.validate_mesh_search(steps[1])
    print(f"MeSH usage valid: {mesh_valid}")


# ============================================================================
# Main
# ============================================================================

if __name__ == "__main__":
    # Check API keys
    if not os.getenv("OPENAI_API_KEY"):
        print("⚠️  OPENAI_API_KEY not set. Please set it to run examples.")
        print("   export OPENAI_API_KEY=your-key")
        exit(1)
    
    try:
        # Example 1: Explicit workflow
        example_explicit_workflow()
        
        # Example 2: ReAct agent
        # example_react_agent()
        
        # Example 3: Workflow validation
        example_workflow_validation()
        
    except Exception as e:
        print(f"\n❌ Error: {e}")
        import traceback
        traceback.print_exc()
