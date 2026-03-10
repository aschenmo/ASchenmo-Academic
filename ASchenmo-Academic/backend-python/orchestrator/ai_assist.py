"""AI assistance logic for Orchestrator node configuration."""

from typing import Any, Dict, List, Optional
import json
import os
from pydantic import BaseModel
import litellm


class AiAssistRequest(BaseModel):
    node_id: str
    node_type: str
    tool_id: Optional[str] = None
    current_params: Dict[str, Any]
    error: Optional[str] = None
    workflow_context: Optional[str] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None


def _get_llm_kwargs(api_key: Optional[str], base_url: Optional[str], model: Optional[str]) -> dict:
    """Build kwargs for litellm.acompletion with API config from user settings.
    
    P10: Strips whitespace, handles empty strings, and raises clear errors.
    
    Provider prefix logic for litellm:
    - If a custom base_url is provided → prefix with "openai/" (OpenAI-compatible endpoint)
    - If model already has a provider prefix (e.g. "openai/gpt-4") → keep as-is
    - If model name matches a known native provider pattern → add that provider prefix
    - Otherwise → prefix with "openai/" as fallback (most compatible)
    """
    kwargs: dict = {}
    
    resolved_model = (model or "").strip() or os.getenv("ORCHESTRATOR_MODEL", "deepseek-chat")
    resolved_api_key = (api_key or "").strip() or os.getenv("OPENAI_API_KEY", "")
    resolved_base_url = (base_url or "").strip() or os.getenv("OPENAI_API_BASE", "")
    
    if not resolved_api_key:
        raise ValueError(
            "未配置 API 密钥：请在设置中添加 LLM Provider 并填写 API Key，"
            "或设置 OPENAI_API_KEY 环境变量。"
        )
    
    # Skip if model already has a provider prefix
    KNOWN_PREFIXES = ("openai/", "azure/", "anthropic/", "huggingface/", "deepseek/", 
                      "gemini/", "bedrock/", "cohere/", "replicate/", "together_ai/",
                      "volcengine/", "ollama/", "groq/", "mistral/")
    has_prefix = any(resolved_model.startswith(p) for p in KNOWN_PREFIXES)
    
    if not has_prefix:
        if resolved_base_url:
            # Custom OpenAI-compatible endpoint (SiliconFlow, ModelScope, vLLM, etc.)
            resolved_model = f"openai/{resolved_model}"
        else:
            # No base_url — try to detect provider from model name pattern
            resolved_model = _auto_prefix_model(resolved_model)
    
    kwargs["model"] = resolved_model
    kwargs["api_key"] = resolved_api_key
    if resolved_base_url:
        kwargs["api_base"] = resolved_base_url
    
    return kwargs


# ─── Known model name patterns → litellm provider prefix ─────────────

_MODEL_PROVIDER_MAP = [
    # (prefix_pattern, litellm_provider)
    ("deepseek", "deepseek"),
    ("gpt-", "openai"),
    ("o1-", "openai"),
    ("o3-", "openai"),
    ("o4-", "openai"),
    ("chatgpt-", "openai"),
    ("claude-", "anthropic"),
    ("gemini-", "gemini"),
    ("glm-", "openai"),        # Zhipu GLM through OpenAI-compatible
    ("qwen", "openai"),        # Qwen through OpenAI-compatible  
    ("command-", "cohere"),
    ("mistral", "mistral"),
    ("llama-", "openai"),      # Usually via OpenAI-compatible endpoint
]

def _auto_prefix_model(model_name: str) -> str:
    """Add the appropriate litellm provider prefix based on known model name patterns.
    
    If no pattern matches, defaults to 'openai/' since most custom providers
    expose an OpenAI-compatible API.
    """
    lower = model_name.lower()
    for pattern, provider in _MODEL_PROVIDER_MAP:
        if lower.startswith(pattern):
            return f"{provider}/{model_name}"
    # Fallback: assume OpenAI-compatible
    return f"openai/{model_name}"


async def suggest_node_config(request: AiAssistRequest) -> Dict[str, Any]:
    """Uses LLM to suggest node parameters or fix errors."""
    
    system_prompt = (
        "You are an AI assistant helping a researcher configure a workflow node for 'ASchenmo Academic'.\n"
        "Your goal is to suggest the best parameters for the given tool, or fix an existing error.\n"
        "Always return a JSON object with a 'suggested_params' field and a 'reasoning' field."
    )
    
    user_prompt = (
        f"Node ID: {request.node_id}\n"
        f"Node Type: {request.node_type}\n"
        f"Tool ID: {request.tool_id}\n"
        f"Current Params: {request.current_params}\n"
    )
    
    if request.error:
        user_prompt += f"Execution Error: {request.error}\n"
        user_prompt += "Please suggest a fix for this error."
    else:
        user_prompt += "Please suggest optimal parameters for this node based on its type and tool."

    if request.workflow_context:
        user_prompt += f"\nWorkflow Context: {request.workflow_context}"

    try:
        llm_kwargs = _get_llm_kwargs(request.api_key, request.base_url, request.model)
        response = await litellm.acompletion(
            **llm_kwargs,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt}
            ],
            response_format={"type": "json_object"}
        )
        
        content = response.choices[0].message.content
        return {"success": True, "data": content}
    except Exception as e:
        return {"success": False, "error": str(e)}


WORKFLOW_SYSTEM_PROMPT = """你是 ASchenmo Academic 学术编排器的 AI 核心。你的任务是将用户的自然语言描述转换为结构化的工作流 JSON。

## 可用节点工具 (tool id → 说明)

### 触发器 (type: "start")
- trigger_manual: 手动输入，用户提供初始文本
- trigger_schedule: 定时触发 (cron)
- trigger_event: 事件触发

### 搜索工具 (type: "tool")  
- web_search: 网络搜索 (params: query, provider[tavily/brave], max_results)
- academic_search: 学术搜索 (params: query, provider[openalex/pubmed/semantic_scholar], max_results, oa_only, year_from, year_to)

### 术语工具 (type: "tool")
- translate_terminology: 术语翻译 (params: term, source_lang, target_lang)
- search_terminology: 术语搜索 (params: query, language)

### AI 处理 (type: "tool")
- agent_processor: AI 大模型处理 (params: prompt, model). prompt 中可用 {{node_id.output.field}} 引用上游输出

### 上下文工具 (type: "tool")
- context_knowledge: 知识库 RAG 检索 (params: query)
- kreuzberg_extract: 文档解析 (params: file_path, ocr, output_format[markdown/json/text])
- context_chat: 对话上下文获取

### 数据工具 (type: "tool")
- data_merge: 合并多源数据
- data_filter: 过滤数据
- data_export: 导出数据

### 控制节点
- condition_branch: 条件分支 (type: "condition")
- loop_foreach: 循环处理 (type: "loop")
- approval_node: 人工审批 (type: "approval")

### 结束 (type: "end")
- end_node: 工作流结束

## 输出格式

你必须严格输出以下 JSON 格式，不包含任何其他文字：

```json
{
  "name": "工作流名称",
  "description": "简短描述",
  "nodes": [
    {"id": "node_1", "type": "start", "tool": "trigger_manual", "name": "开始", "params": {}},
    {"id": "node_2", "type": "tool", "tool": "academic_search", "name": "搜索论文", "params": {"query": "{{node_1.output.input_text}}", "provider": "openalex", "max_results": 20}},
    {"id": "node_3", "type": "tool", "tool": "agent_processor", "name": "总结分析", "params": {"prompt": "请根据以下学术搜索结果进行总结：\\n{{node_2.output}}", "model": "deepseek-chat"}},
    {"id": "node_4", "type": "end", "tool": "end_node", "name": "结束", "params": {}}
  ],
  "edges": [
    {"id": "e1-2", "source": "node_1", "target": "node_2"},
    {"id": "e2-3", "source": "node_2", "target": "node_3"},
    {"id": "e3-4", "source": "node_3", "target": "node_4"}
  ]
}
```

## 规则
1. 必须以 trigger_manual 开始，以 end_node 结束
2. 节点之间必须通过 edges 连接，形成完整的 DAG
3. AI 处理节点 (agent_processor) 的 prompt 使用 {{node_id.output}} 引用上游节点结果
4. 根据用户需求合理选择工具，保持流程简洁
5. 仅返回 JSON，不包含 ```json 标记或任何解释文字"""


async def generate_workflow_from_nl(
    prompt: str,
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
    model: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Generates a workflow JSON structure from a natural language description.
    Uses user-configured API credentials forwarded from the Rust layer.
    """

    try:
        llm_kwargs = _get_llm_kwargs(api_key, base_url, model)
        response = await litellm.acompletion(
            **llm_kwargs,
            messages=[
                {"role": "system", "content": WORKFLOW_SYSTEM_PROMPT},
                {"role": "user", "content": f"用户需求: {prompt}"}
            ]
            # Removed response_format={"type": "json_object"} as it breaks many custom providers
        )
        
        content = response.choices[0].message.content
        
        # Robustly extract JSON from markdown code blocks if the model outputs them
        import re
        json_match = re.search(r'```(?:json)?\s*(.*?)\s*```', content, re.DOTALL)
        if json_match:
            content = json_match.group(1)
        
        content = content.strip()
            
        parsed = json.loads(content)
        
        # Validate basic structure
        if "nodes" not in parsed or not isinstance(parsed["nodes"], list):
            return {"error": "AI 返回的 JSON 缺少 nodes 数组"}
        if "edges" not in parsed or not isinstance(parsed["edges"], list):
            return {"error": "AI 返回的 JSON 缺少 edges 数组"}
        if len(parsed["nodes"]) == 0:
            return {"error": "AI 生成了空的工作流"}
            
        return parsed
    except json.JSONDecodeError as e:
        return {"error": f"AI 返回的内容不是有效 JSON: {str(e)}\n原始内容片段: {content[:100]}..."}
    except Exception as e:
        import traceback
        traceback.print_exc()
        return {"error": f"工作流生成失败: {str(e)}"}
