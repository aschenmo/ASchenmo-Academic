"""
LangGraph Agent Example with Search Tools
Demonstrates how to create and use a search-enabled agent
"""

import os
from typing import TypedDict, Annotated
from langgraph.graph import StateGraph, END
from langgraph.prebuilt import create_react_agent
from langchain_core.messages import HumanMessage, AIMessage
from langchain_openai import ChatOpenAI

from tools.search_tools import web_search, academic_search
from cache.search_cache import cached_web_search, cached_academic_search, run_cache_maintenance


# ============================================================================
# Agent State
# ============================================================================

class AgentState(TypedDict):
    """Agent state schema"""
    messages: list
    query: str
    search_results: list
    academic_papers: list


# ============================================================================
# Simple React Agent
# ============================================================================

def create_simple_search_agent():
    """
    Create a simple ReAct agent with search tools
    
    Returns:
        LangGraph agent executor
    """
    # Initialize LLM
    llm = ChatOpenAI(
        model=os.getenv("DEFAULT_MODEL", "gpt-4o-mini"),
        temperature=0.7,
    )
    
    # Create agent with tools
    tools = [web_search, academic_search]
    agent = create_react_agent(llm, tools=tools)
    
    return agent


# ============================================================================
# Custom Agent with Caching
# ============================================================================

def create_cached_search_agent():
    """
    Create a custom agent with cached search
    
    Returns:
        LangGraph StateGraph
    """
    # Initialize LLM
    llm = ChatOpenAI(
        model=os.getenv("DEFAULT_MODEL", "gpt-4o-mini"),
        temperature=0.7,
    )
    
    # Define agent nodes
    def search_node(state: AgentState) -> AgentState:
        """Perform web search"""
        query = state["query"]
        results = cached_web_search(query, "tavily", max_results=5)
        state["search_results"] = results
        return state
    
    def academic_node(state: AgentState) -> AgentState:
        """Perform academic search"""
        query = state["query"]
        papers = cached_academic_search(query, "openalex", max_results=5)
        state["academic_papers"] = papers
        return state
    
    def synthesize_node(state: AgentState) -> AgentState:
        """Synthesize results with LLM"""
        query = state["query"]
        search_results = state.get("search_results", [])
        academic_papers = state.get("academic_papers", [])
        
        # Build context
        context_parts = []
        
        if search_results:
            web_context = "\n\n".join([
                f"[{i+1}] {r['title']}\n{r['content'][:200]}..."
                for i, r in enumerate(search_results[:3])
            ])
            context_parts.append(f"【联网搜索结果】\n{web_context}")
        
        if academic_papers:
            academic_context = "\n\n".join([
                f"[论文{i+1}] {p['title']}\n作者: {', '.join(p['authors'][:3])}\n期刊: {p.get('journal', 'N/A')} ({p['year']})"
                for i, p in enumerate(academic_papers[:3])
            ])
            context_parts.append(f"【学术检索结果】\n{academic_context}")
        
        full_context = "\n\n".join(context_parts)
        
        # Generate response
        prompt = f"""基于以下搜索结果回答用户问题。

{full_context}

用户问题: {query}

请提供准确、全面的回答，并引用来源。"""
        
        response = llm.invoke([HumanMessage(content=prompt)])
        state["messages"].append(AIMessage(content=response.content))
        
        return state
    
    # Build graph
    workflow = StateGraph(AgentState)
    
    workflow.add_node("search", search_node)
    workflow.add_node("academic", academic_node)
    workflow.add_node("synthesize", synthesize_node)
    
    workflow.set_entry_point("search")
    workflow.add_edge("search", "academic")
    workflow.add_edge("academic", "synthesize")
    workflow.add_edge("synthesize", END)
    
    return workflow.compile()


# ============================================================================
# Usage Examples
# ============================================================================

def example_simple_agent():
    """Example: Simple ReAct agent"""
    print("=" * 60)
    print("Example 1: Simple ReAct Agent")
    print("=" * 60)
    
    agent = create_simple_search_agent()
    
    # Run agent
    query = "What are the latest AI agent frameworks in 2026?"
    result = agent.invoke({
        "messages": [HumanMessage(content=query)]
    })
    
    print(f"\nQuery: {query}")
    print(f"\nResponse: {result['messages'][-1].content}")


def example_cached_agent():
    """Example: Custom agent with caching"""
    print("\n" + "=" * 60)
    print("Example 2: Cached Search Agent")
    print("=" * 60)
    
    agent = create_cached_search_agent()
    
    # Run agent
    query = "Transformer architecture research papers"
    result = agent.invoke({
        "query": query,
        "messages": [],
        "search_results": [],
        "academic_papers": [],
    })
    
    print(f"\nQuery: {query}")
    print(f"\nResponse: {result['messages'][-1].content}")
    
    # Show cache stats
    from cache.search_cache import get_cache
    cache = get_cache()
    print(f"\nCache Stats: {cache.get_stats()}")


def example_cache_maintenance():
    """Example: Cache maintenance"""
    print("\n" + "=" * 60)
    print("Example 3: Cache Maintenance")
    print("=" * 60)
    
    run_cache_maintenance()


# ============================================================================
# Main
# ============================================================================

if __name__ == "__main__":
    # Set API keys (example)
    # os.environ["OPENAI_API_KEY"] = "your-key"
    # os.environ["TAVILY_API_KEY"] = "your-key"
    # os.environ["OPENALEX_EMAIL"] = "your-email"
    
    # Check if API keys are set
    if not os.getenv("OPENAI_API_KEY"):
        print("⚠️  OPENAI_API_KEY not set. Please set it to run examples.")
        print("   export OPENAI_API_KEY=your-key")
        exit(1)
    
    if not os.getenv("TAVILY_API_KEY"):
        print("⚠️  TAVILY_API_KEY not set. Web search will fail.")
        print("   export TAVILY_API_KEY=your-key")
    
    # Run examples
    try:
        # Example 1: Simple agent
        # example_simple_agent()
        
        # Example 2: Cached agent
        example_cached_agent()
        
        # Example 3: Cache maintenance
        example_cache_maintenance()
        
    except Exception as e:
        print(f"\n❌ Error: {e}")
        import traceback
        traceback.print_exc()
