"""
LangGraph Search Tools - Web and Academic Search
Provides @tool decorated functions for LangGraph agents
"""

import os
import json
import httpx
from typing import List, Dict, Optional, Literal
from langchain_core.tools import tool


# ============================================================================
# Web Search Tools
# ============================================================================

@tool
def web_search(
    query: str,
    provider: Literal["tavily", "brave", "perplexity", "serper"] = "tavily",
    max_results: int = 8
) -> List[Dict]:
    """
    联网实时检索，支持多个搜索引擎。
    
    Args:
        query: 搜索查询关键词
        provider: 搜索引擎提供商 (tavily/brave/perplexity/serper)
        max_results: 最大结果数量
        
    Returns:
        搜索结果列表，每个结果包含 title, url, content, source
    """
    try:
        if provider == "tavily":
            return _search_tavily(query, max_results)
        elif provider == "brave":
            return _search_brave(query, max_results)
        elif provider == "perplexity":
            return _search_perplexity(query, max_results)
        elif provider == "serper":
            return _search_serper(query, max_results)
        else:
            return [{"error": f"Unsupported provider: {provider}"}]
    except Exception as e:
        return [{"error": f"Search failed: {str(e)}"}]


def _search_tavily(query: str, max_results: int) -> List[Dict]:
    """Tavily Search API"""
    api_key = os.getenv("TAVILY_API_KEY")
    if not api_key:
        raise ValueError("TAVILY_API_KEY not set")
    
    url = "https://api.tavily.com/search"
    payload = {
        "query": query,
        "max_results": max_results,
        "search_depth": "basic",
        "include_answer": False,
    }
    
    with httpx.Client() as client:
        response = client.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=30.0,
        )
        response.raise_for_status()
        data = response.json()
        
        return [
            {
                "title": r.get("title", ""),
                "url": r.get("url", ""),
                "content": r.get("content", ""),
                "source": "Tavily",
            }
            for r in data.get("results", [])
        ]


def _search_brave(query: str, max_results: int) -> List[Dict]:
    """Brave Search API"""
    api_key = os.getenv("BRAVE_API_KEY")
    if not api_key:
        raise ValueError("BRAVE_API_KEY not set")
    
    url = "https://api.search.brave.com/res/v1/web/search"
    params = {"q": query, "count": max_results}
    
    with httpx.Client() as client:
        response = client.get(
            url,
            params=params,
            headers={"X-Subscription-Token": api_key},
            timeout=30.0,
        )
        response.raise_for_status()
        data = response.json()
        
        return [
            {
                "title": r.get("title", ""),
                "url": r.get("url", ""),
                "content": r.get("description", ""),
                "source": "Brave",
            }
            for r in data.get("web", {}).get("results", [])[:max_results]
        ]


def _search_perplexity(query: str, max_results: int) -> List[Dict]:
    """Perplexity AI Search"""
    api_key = os.getenv("PERPLEXITY_API_KEY")
    if not api_key:
        raise ValueError("PERPLEXITY_API_KEY not set")
    
    url = "https://api.perplexity.ai/chat/completions"
    payload = {
        "model": "sonar",
        "messages": [
            {"role": "system", "content": "Be precise and concise. Return factual summary with sources."},
            {"role": "user", "content": query},
        ],
    }
    
    with httpx.Client() as client:
        response = client.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=30.0,
        )
        response.raise_for_status()
        data = response.json()
        
        answer = data.get("choices", [{}])[0].get("message", {}).get("content", "")
        citations = data.get("citations", [])
        
        if citations:
            return [
                {
                    "title": f"来源 {i+1}",
                    "url": cit,
                    "content": answer if i == 0 else "",
                    "source": "Perplexity",
                }
                for i, cit in enumerate(citations[:max_results])
            ]
        else:
            return [
                {
                    "title": "Perplexity AI",
                    "url": "https://perplexity.ai",
                    "content": answer,
                    "source": "Perplexity",
                }
            ]


def _search_serper(query: str, max_results: int) -> List[Dict]:
    """Serper.dev Google Search API"""
    api_key = os.getenv("SERPER_API_KEY")
    if not api_key:
        raise ValueError("SERPER_API_KEY not set")
    
    url = "https://google.serper.dev/search"
    payload = {"q": query, "num": max_results}
    
    with httpx.Client() as client:
        response = client.post(
            url,
            json=payload,
            headers={"X-API-KEY": api_key},
            timeout=30.0,
        )
        response.raise_for_status()
        data = response.json()
        
        return [
            {
                "title": r.get("title", ""),
                "url": r.get("link", ""),
                "content": r.get("snippet", ""),
                "source": "Serper",
            }
            for r in data.get("organic", [])[:max_results]
        ]


# ============================================================================
# Academic Search Tools
# ============================================================================

@tool
def academic_search(
    query: str,
    provider: Literal["openalex", "unpaywall", "core", "semantic_scholar", "pubmed"] = "openalex",
    max_results: int = 10,
    oa_only: bool = False,
    use_mesh: bool = False,
    field_filter: Optional[str] = None,
    year_from: Optional[int] = None,
    year_to: Optional[int] = None
) -> List[Dict]:
    """
    学术论文检索，支持多个学术数据库。
    
    Args:
        query: 搜索查询关键词或 DOI
        provider: 学术数据库提供商 (openalex/unpaywall/core/semantic_scholar/pubmed)
        max_results: 最大结果数量
        oa_only: 仅返回开放获取论文
        use_mesh: 使用 MeSH 术语搜索 (仅 PubMed)
        field_filter: 字段过滤 (title/abstract/author/journal, 仅 PubMed)
        year_from: 起始年份
        year_to: 结束年份
        
    Returns:
        论文列表，每个论文包含 title, authors, year, doi, abstract, citation_count, is_oa
    """
    try:
        if provider == "openalex":
            return _search_openalex(query, max_results, oa_only)
        elif provider == "unpaywall":
            return _search_unpaywall(query)
        elif provider == "core":
            return _search_core(query, max_results, oa_only)
        elif provider == "semantic_scholar":
            return _search_semantic_scholar(query, max_results)
        elif provider == "pubmed":
            return _search_pubmed(query, max_results, oa_only, use_mesh, field_filter, year_from, year_to)
        else:
            return [{"error": f"Unsupported provider: {provider}"}]
    except Exception as e:
        return [{"error": f"Academic search failed: {str(e)}"}]


def _search_openalex(query: str, max_results: int, oa_only: bool) -> List[Dict]:
    """OpenAlex API"""
    api_key = os.getenv("OPENALEX_API_KEY")
    email = os.getenv("OPENALEX_EMAIL", "user@example.com")
    
    url = "https://api.openalex.org/works"
    params = {
        "search": query,
        "per_page": max_results,
        "mailto": email,
    }
    
    if oa_only:
        params["filter"] = "is_oa:true"
    
    headers = {}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    
    with httpx.Client() as client:
        response = client.get(url, params=params, headers=headers, timeout=30.0)
        response.raise_for_status()
        data = response.json()
        
        results = []
        for work in data.get("results", []):
            authors = [a.get("author", {}).get("display_name", "") for a in work.get("authorships", [])]
            
            results.append({
                "id": work.get("id", ""),
                "title": work.get("title", ""),
                "authors": authors,
                "year": work.get("publication_year", 0),
                "journal": work.get("primary_location", {}).get("source", {}).get("display_name"),
                "doi": work.get("doi", "").replace("https://doi.org/", "") if work.get("doi") else None,
                "abstract_text": work.get("abstract_inverted_index"),  # Note: inverted index format
                "citation_count": work.get("cited_by_count", 0),
                "is_oa": work.get("open_access", {}).get("is_oa", False),
                "pdf_url": work.get("open_access", {}).get("oa_url"),
                "source": "OpenAlex",
            })
        
        return results


def _search_unpaywall(doi: str) -> List[Dict]:
    """Unpaywall API - DOI lookup only"""
    email = os.getenv("UNPAYWALL_EMAIL", "user@example.com")
    
    # Clean DOI
    doi = doi.replace("https://doi.org/", "").replace("http://doi.org/", "")
    
    url = f"https://api.unpaywall.org/v2/{doi}"
    params = {"email": email}
    
    with httpx.Client() as client:
        response = client.get(url, params=params, timeout=30.0)
        response.raise_for_status()
        data = response.json()
        
        authors = [a.get("family", "") for a in data.get("z_authors", [])]
        
        return [{
            "id": data.get("doi", ""),
            "title": data.get("title", ""),
            "authors": authors,
            "year": int(data.get("year", 0)) if data.get("year") else 0,
            "journal": data.get("journal_name"),
            "doi": data.get("doi"),
            "abstract_text": None,
            "citation_count": None,
            "is_oa": data.get("is_oa", False),
            "pdf_url": data.get("best_oa_location", {}).get("url_for_pdf"),
            "source": "Unpaywall",
        }]


def _search_core(query: str, max_results: int, oa_only: bool) -> List[Dict]:
    """CORE API"""
    api_key = os.getenv("CORE_API_KEY")
    if not api_key:
        raise ValueError("CORE_API_KEY not set")
    
    url = "https://api.core.ac.uk/v3/search/works"
    payload = {
        "q": query,
        "limit": max_results,
    }
    
    with httpx.Client() as client:
        response = client.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=30.0,
        )
        response.raise_for_status()
        data = response.json()
        
        results = []
        for work in data.get("results", []):
            authors = [a.get("name", "") for a in work.get("authors", [])]
            
            is_oa = work.get("downloadUrl") is not None
            if oa_only and not is_oa:
                continue
            
            results.append({
                "id": str(work.get("id", "")),
                "title": work.get("title", ""),
                "authors": authors,
                "year": work.get("yearPublished", 0),
                "journal": work.get("publisher"),
                "doi": work.get("doi"),
                "abstract_text": work.get("abstract"),
                "citation_count": None,
                "is_oa": is_oa,
                "pdf_url": work.get("downloadUrl"),
                "source": "CORE",
            })
        
        return results


def _search_semantic_scholar(query: str, max_results: int) -> List[Dict]:
    """Semantic Scholar API"""
    api_key = os.getenv("SEMANTIC_SCHOLAR_API_KEY")
    
    url = "https://api.semanticscholar.org/graph/v1/paper/search"
    params = {
        "query": query,
        "limit": max_results,
        "fields": "title,authors,year,venue,doi,abstract,citationCount,isOpenAccess,openAccessPdf",
    }
    
    headers = {}
    if api_key:
        headers["x-api-key"] = api_key
    
    with httpx.Client() as client:
        response = client.get(url, params=params, headers=headers, timeout=30.0)
        response.raise_for_status()
        data = response.json()
        
        results = []
        for paper in data.get("data", []):
            authors = [a.get("name", "") for a in paper.get("authors", [])]
            
            results.append({
                "id": paper.get("paperId", ""),
                "title": paper.get("title", ""),
                "authors": authors,
                "year": paper.get("year", 0),
                "journal": paper.get("venue"),
                "doi": paper.get("doi"),
                "abstract_text": paper.get("abstract"),
                "citation_count": paper.get("citationCount", 0),
                "is_oa": paper.get("isOpenAccess", False),
                "pdf_url": paper.get("openAccessPdf", {}).get("url") if paper.get("openAccessPdf") else None,
                "source": "Semantic Scholar",
            })
        
        return results


# Global counter for PubMed API key rotation
_pubmed_key_counter = 0


def _search_pubmed(
    query: str, 
    max_results: int, 
    oa_only: bool,
    use_mesh: bool = False,
    field_filter: Optional[str] = None,
    year_from: Optional[int] = None,
    year_to: Optional[int] = None
) -> List[Dict]:
    """PubMed E-utilities API with multi-account key rotation and advanced search"""
    global _pubmed_key_counter
    
    # Dynamically collect all PUBMED_API_KEY_* environment variables
    api_keys = []
    for i in range(1, 11):  # Support up to 10 accounts
        key = os.getenv(f"PUBMED_API_KEY_{i}")
        if key:
            api_keys.append(key)
    
    # Fallback: try PUBMED_API_KEY without index
    if not api_keys:
        key = os.getenv("PUBMED_API_KEY")
        if key:
            api_keys.append(key)
    
    if not api_keys:
        raise ValueError("No PubMed API keys configured (PUBMED_API_KEY_1, PUBMED_API_KEY_2, etc.)")
    
    # Round-robin key selection
    api_key = api_keys[_pubmed_key_counter % len(api_keys)]
    _pubmed_key_counter += 1
    
    # Build advanced query
    search_query = _build_pubmed_query(query, use_mesh, field_filter, oa_only)
    
    with httpx.Client() as client:
        # Step 1: Search for PMIDs using ESearch
        search_url = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
        search_params = {
            "db": "pubmed",
            "term": search_query,
            "retmax": max_results,
            "retmode": "json",
            "api_key": api_key,
        }
        
        # Add date range filters
        if year_from:
            search_params["mindate"] = str(year_from)
        if year_to:
            search_params["maxdate"] = str(year_to)
        if year_from or year_to:
            search_params["datetype"] = "pdat"  # Publication date
        
        search_response = client.get(search_url, params=search_params, timeout=30.0)
        search_response.raise_for_status()
        search_data = search_response.json()
        
        pmids = search_data.get("esearchresult", {}).get("idlist", [])
        
        if not pmids:
            return []
        
        # Step 2: Fetch article details using ESummary
        summary_url = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"
        summary_params = {
            "db": "pubmed",
            "id": ",".join(pmids),
            "retmode": "json",
            "api_key": api_key,
        }
        
        summary_response = client.get(summary_url, params=summary_params, timeout=30.0)
        summary_response.raise_for_status()
        summary_data = summary_response.json()
        
        result_obj = summary_data.get("result", {})
        
        # Step 3: Fetch abstracts using EFetch (XML format)
        fetch_url = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"
        fetch_params = {
            "db": "pubmed",
            "id": ",".join(pmids),
            "retmode": "xml",
            "api_key": api_key,
        }
        
        fetch_response = client.get(fetch_url, params=fetch_params, timeout=30.0)
        fetch_response.raise_for_status()
        fetch_xml = fetch_response.text
        
        # Parse abstracts from XML
        abstracts = _parse_pubmed_abstracts(fetch_xml)
        
        # Parse results
        results = []
        for pmid in pmids:
            article = result_obj.get(pmid)
            if not article:
                continue
            
            authors = [a.get("name", "") for a in article.get("authors", [])]
            
            # Extract year from pubdate
            pubdate = article.get("pubdate", "")
            year = 0
            if pubdate:
                year_str = pubdate.split()[0] if pubdate else ""
                try:
                    year = int(year_str)
                except ValueError:
                    pass
            
            # Extract DOI
            doi = None
            elocationid = article.get("elocationid", "")
            if elocationid.startswith("doi: "):
                doi = elocationid.replace("doi: ", "")
            elif "/" in elocationid:
                doi = elocationid
            
            # Check if OA via PubMed Central
            article_ids = article.get("articleids", [])
            pmc_id = None
            for aid in article_ids:
                if aid.get("idtype") == "pmc":
                    pmc_id = aid.get("value")
                    break
            
            is_oa = pmc_id is not None
            
            if oa_only and not is_oa:
                continue
            
            pdf_url = f"https://www.ncbi.nlm.nih.gov/pmc/articles/{pmc_id}/pdf/" if pmc_id else None
            
            # Get abstract from EFetch results
            abstract_text = abstracts.get(pmid)
            
            results.append({
                "id": f"PMID:{pmid}",
                "title": article.get("title", ""),
                "authors": authors,
                "year": year,
                "journal": article.get("fulljournalname") or article.get("source"),
                "doi": doi,
                "abstract_text": abstract_text,
                "citation_count": None,
                "is_oa": is_oa,
                "pdf_url": pdf_url,
                "source": "PubMed",
            })
        
        return results


def _parse_pubmed_abstracts(xml: str) -> Dict[str, str]:
    """Parse abstracts from PubMed EFetch XML response"""
    import re
    
    abstracts = {}
    
    # Split by <PubmedArticle> tags
    articles = xml.split("<PubmedArticle>")[1:]  # Skip first empty split
    
    for article_block in articles:
        # Extract PMID using regex
        pmid_match = re.search(r"<PMID[^>]*>(\d+)</PMID>", article_block)
        if not pmid_match:
            continue
        
        pmid = pmid_match.group(1)
        
        # Extract all <AbstractText> tags (may have multiple sections)
        abstract_parts = []
        abstract_matches = re.finditer(r"<AbstractText[^>]*>(.*?)</AbstractText>", article_block, re.DOTALL)
        
        for match in abstract_matches:
            text = match.group(1).strip()
            # Remove XML tags within abstract text
            text = re.sub(r"<[^>]+>", "", text)
            if text:
                abstract_parts.append(text)
        
        if abstract_parts:
            abstracts[pmid] = " ".join(abstract_parts)
    
    return abstracts


def _build_pubmed_query(
    query: str,
    use_mesh: bool = False,
    field_filter: Optional[str] = None,
    oa_only: bool = False
) -> str:
    """Build advanced PubMed query with MeSH terms and field filters"""
    query_parts = []
    
    # Base query with optional MeSH terms or field filter
    if use_mesh:
        query_parts.append(f'"{query}"[MeSH Terms]')
    elif field_filter:
        field_map = {
            "title": "Title",
            "abstract": "Abstract",
            "author": "Author",
            "journal": "Journal",
            "affiliation": "Affiliation",
        }
        field_tag = field_map.get(field_filter.lower(), "All Fields")
        query_parts.append(f'"{query}"[{field_tag}]')
    else:
        query_parts.append(query)
    
    # Add OA filter
    if oa_only:
        query_parts.append("free full text[Filter]")
    
    return " AND ".join(query_parts)


# ============================================================================
# LangGraph Agent Integration Example
# ============================================================================

def create_search_agent(llm):
    """
    创建集成搜索工具的 LangGraph Agent
    
    Args:
        llm: LangChain LLM 实例
        
    Returns:
        LangGraph Agent 实例
    """
    from langgraph.prebuilt import create_react_agent
    
    tools = [web_search, academic_search]
    agent = create_react_agent(llm, tools=tools)
    
    return agent


if __name__ == "__main__":
    # Test web search
    print("Testing web_search...")
    results = web_search.invoke({"query": "AI Agent frameworks 2026", "provider": "tavily", "max_results": 3})
    print(json.dumps(results, indent=2, ensure_ascii=False))
    
    # Test academic search
    print("\nTesting academic_search...")
    results = academic_search.invoke({"query": "Transformer architecture", "provider": "openalex", "max_results": 3})
    print(json.dumps(results, indent=2, ensure_ascii=False))
