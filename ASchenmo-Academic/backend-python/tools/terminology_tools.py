"""
Terminology Query Tools - Wikidata/Wikipedia Integration
支持中英文科学术语查询、翻译、定义解释
"""

import os
import httpx
from typing import List, Dict, Optional, Literal
from langchain_core.tools import tool
from cache.terminology_cache import get_cache


# Get global cache instance
_cache = get_cache()


# ============================================================================
# Wikidata Terminology Tools
# ============================================================================

@tool
def search_terminology(
    query: str,
    language: Literal["zh", "en", "both"] = "both",
    max_results: int = 10
) -> List[Dict]:
    """
    搜索科学术语，支持中英文查询和翻译。
    
    使用 Wikidata API 查询结构化术语数据，包括标签、别名、描述、QID。
    
    Args:
        query: 术语查询关键词（中文或英文）
        language: 返回语言 (zh=中文, en=英文, both=双语)
        max_results: 最大结果数量
        
    Returns:
        术语列表，每个术语包含 qid, label_zh, label_en, description_zh, description_en, aliases
        
    Examples:
        >>> search_terminology("人工智能", language="both")
        [{"qid": "Q11660", "label_zh": "人工智能", "label_en": "artificial intelligence", ...}]
        
        >>> search_terminology("quantum computing", language="zh")
        [{"qid": "Q105583", "label_zh": "量子计算", ...}]
    """
    # Check cache first
    cached = _cache.get_search(query, language)
    if cached is not None:
        return cached
    
    try:
        results = _search_wikidata_entities(query, language, max_results)
        # Cache results
        _cache.set_search(query, language, results)
        return results
    except Exception as e:
        return [{"error": f"Terminology search failed: {str(e)}"}]


@tool
def get_terminology_details(
    qid: str,
    language: Literal["zh", "en", "both"] = "both"
) -> Dict:
    """
    获取术语详细信息（通过 Wikidata QID）。
    
    Args:
        qid: Wikidata 实体 ID (例如 Q11660)
        language: 返回语言
        
    Returns:
        术语详细信息，包含标签、描述、别名、属性、关联实体
        
    Examples:
        >>> get_terminology_details("Q11660", language="both")
        {"qid": "Q11660", "label_zh": "人工智能", "label_en": "artificial intelligence", ...}
    """
    try:
        return _get_wikidata_entity_details(qid, language)
    except Exception as e:
        return {"error": f"Failed to get terminology details: {str(e)}"}


@tool
def translate_terminology(
    term: str,
    source_lang: Literal["zh", "en"] = "zh",
    target_lang: Literal["zh", "en"] = "en"
) -> Dict:
    """
    翻译科学术语（中英互译）。
    
    使用 Wikidata 多语言标签进行精确术语翻译。
    
    Args:
        term: 待翻译术语
        source_lang: 源语言
        target_lang: 目标语言
        
    Returns:
        翻译结果，包含原文、译文、QID、置信度
        
    Examples:
        >>> translate_terminology("人工智能", source_lang="zh", target_lang="en")
        {"source": "人工智能", "target": "artificial intelligence", "qid": "Q11660", ...}
    """
    # Check cache first
    cached = _cache.get_translation(term, source_lang, target_lang)
    if cached is not None:
        return cached
    
    try:
        # Search in source language
        results = _search_wikidata_entities(term, source_lang, max_results=5)
        
        if not results or "error" in results[0]:
            return {"error": "Term not found in Wikidata"}
        
        # Get best match
        best_match = results[0]
        qid = best_match.get("qid")
        
        if not qid:
            return {"error": "No QID found"}
        
        # Get details in target language
        details = _get_wikidata_entity_details(qid, target_lang)
        
        source_label = best_match.get(f"label_{source_lang}", term)
        target_label = details.get(f"label_{target_lang}", "")
        
        result = {
            "source": source_label,
            "target": target_label,
            "qid": qid,
            "description": details.get(f"description_{target_lang}", ""),
            "confidence": "high" if target_label else "low",
        }
        
        # Cache result
        _cache.set_translation(term, source_lang, target_lang, result)
        return result
    except Exception as e:
        return {"error": f"Translation failed: {str(e)}"}


@tool
def get_terminology_definition(
    term: str,
    language: Literal["zh", "en"] = "zh"
) -> Dict:
    """
    获取术语详细定义和解释（通过 Wikipedia）。
    
    Args:
        term: 术语名称
        language: 语言
        
    Returns:
        术语定义，包含摘要、完整URL、相关链接
        
    Examples:
        >>> get_terminology_definition("人工智能", language="zh")
        {"term": "人工智能", "summary": "...", "url": "https://zh.wikipedia.org/...", ...}
    """
    # Check cache first
    cached = _cache.get_definition(term, language)
    if cached is not None:
        return cached
    
    try:
        result = _get_wikipedia_definition(term, language)
        # Cache result
        _cache.set_definition(term, language, result)
        return result
    except Exception as e:
        return {"error": f"Failed to get definition: {str(e)}"}


# ============================================================================
# Internal Implementation Functions
# ============================================================================

def _search_wikidata_entities(
    query: str,
    language: str,
    max_results: int
) -> List[Dict]:
    """Search Wikidata entities using wbsearchentities API"""
    
    # Determine search language
    search_lang = "zh" if language in ["zh", "both"] else "en"
    
    url = "https://www.wikidata.org/w/api.php"
    params = {
        "action": "wbsearchentities",
        "search": query,
        "language": search_lang,
        "limit": max_results,
        "format": "json",
        "uselang": search_lang,
    }
    
    with httpx.Client() as client:
        response = client.get(url, params=params, timeout=30.0)
        response.raise_for_status()
        data = response.json()
        
        results = []
        for item in data.get("search", []):
            qid = item.get("id")
            
            # Get labels in both languages if needed
            result = {
                "qid": qid,
                "label_" + search_lang: item.get("label", ""),
                "description_" + search_lang: item.get("description", ""),
                "aliases": item.get("aliases", []),
                "url": item.get("concepturi", ""),
            }
            
            # Fetch other language if "both" is requested
            if language == "both":
                other_lang = "en" if search_lang == "zh" else "zh"
                other_data = _get_entity_labels(qid, other_lang)
                result[f"label_{other_lang}"] = other_data.get("label", "")
                result[f"description_{other_lang}"] = other_data.get("description", "")
            
            results.append(result)
        
        return results


def _get_entity_labels(qid: str, language: str) -> Dict:
    """Get entity labels in specific language"""
    url = "https://www.wikidata.org/w/api.php"
    params = {
        "action": "wbgetentities",
        "ids": qid,
        "props": "labels|descriptions",
        "languages": language,
        "format": "json",
    }
    
    with httpx.Client() as client:
        response = client.get(url, params=params, timeout=30.0)
        response.raise_for_status()
        data = response.json()
        
        entity = data.get("entities", {}).get(qid, {})
        labels = entity.get("labels", {}).get(language, {})
        descriptions = entity.get("descriptions", {}).get(language, {})
        
        return {
            "label": labels.get("value", ""),
            "description": descriptions.get("value", ""),
        }


def _get_wikidata_entity_details(qid: str, language: str) -> Dict:
    """Get detailed entity information from Wikidata"""
    
    languages = ["zh", "en"] if language == "both" else [language]
    
    url = "https://www.wikidata.org/w/api.php"
    params = {
        "action": "wbgetentities",
        "ids": qid,
        "props": "labels|descriptions|aliases|claims|sitelinks",
        "languages": "|".join(languages),
        "format": "json",
    }
    
    with httpx.Client() as client:
        response = client.get(url, params=params, timeout=30.0)
        response.raise_for_status()
        data = response.json()
        
        entity = data.get("entities", {}).get(qid, {})
        
        result = {"qid": qid}
        
        # Extract labels and descriptions
        for lang in languages:
            labels = entity.get("labels", {}).get(lang, {})
            descriptions = entity.get("descriptions", {}).get(lang, {})
            aliases = entity.get("aliases", {}).get(lang, [])
            
            result[f"label_{lang}"] = labels.get("value", "")
            result[f"description_{lang}"] = descriptions.get("value", "")
            result[f"aliases_{lang}"] = [a.get("value") for a in aliases]
        
        # Extract Wikipedia links
        sitelinks = entity.get("sitelinks", {})
        result["wikipedia_zh"] = sitelinks.get("zhwiki", {}).get("url", "")
        result["wikipedia_en"] = sitelinks.get("enwiki", {}).get("url", "")
        
        # Extract key properties (simplified)
        claims = entity.get("claims", {})
        result["properties_count"] = len(claims)
        
        return result


def _get_wikipedia_definition(term: str, language: str) -> Dict:
    """Get term definition from Wikipedia"""
    
    wiki_lang = "zh" if language == "zh" else "en"
    url = f"https://{wiki_lang}.wikipedia.org/w/api.php"
    
    params = {
        "action": "query",
        "titles": term,
        "prop": "extracts|info",
        "exintro": True,
        "explaintext": True,
        "inprop": "url",
        "format": "json",
    }
    
    with httpx.Client() as client:
        response = client.get(url, params=params, timeout=30.0)
        response.raise_for_status()
        data = response.json()
        
        pages = data.get("query", {}).get("pages", {})
        
        # Get first page
        page = next(iter(pages.values()), {})
        
        if "missing" in page:
            return {"error": f"Term '{term}' not found in Wikipedia"}
        
        return {
            "term": page.get("title", term),
            "summary": page.get("extract", ""),
            "url": page.get("fullurl", ""),
            "page_id": page.get("pageid"),
            "language": wiki_lang,
        }


# ============================================================================
# LangGraph Agent Integration
# ============================================================================

def create_terminology_agent(llm):
    """
    创建集成术语查询工具的 LangGraph Agent
    
    Args:
        llm: LangChain LLM 实例
        
    Returns:
        LangGraph Agent 实例
    """
    from langgraph.prebuilt import create_react_agent
    
    tools = [
        search_terminology,
        get_terminology_details,
        translate_terminology,
        get_terminology_definition,
    ]
    
    agent = create_react_agent(llm, tools=tools)
    
    return agent


if __name__ == "__main__":
    import json
    
    # Test terminology search
    print("Testing search_terminology...")
    results = search_terminology.invoke({
        "query": "人工智能",
        "language": "both",
        "max_results": 3
    })
    print(json.dumps(results, indent=2, ensure_ascii=False))
    
    # Test translation
    print("\nTesting translate_terminology...")
    translation = translate_terminology.invoke({
        "term": "量子计算",
        "source_lang": "zh",
        "target_lang": "en"
    })
    print(json.dumps(translation, indent=2, ensure_ascii=False))
    
    # Test definition
    print("\nTesting get_terminology_definition...")
    definition = get_terminology_definition.invoke({
        "term": "机器学习",
        "language": "zh"
    })
    print(json.dumps(definition, indent=2, ensure_ascii=False))
