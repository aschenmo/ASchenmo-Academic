use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use crate::utils::response::BaseResponse;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchOptions {
    #[serde(default = "default_max_results")]
    pub max_results: usize,
    #[serde(default)]
    pub search_depth: String,
    #[serde(default)]
    pub include_answer: bool,
}

fn default_max_results() -> usize {
    8
}

impl Default for SearchOptions {
    fn default() -> Self {
        Self {
            max_results: 8,
            search_depth: "basic".to_string(),
            include_answer: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub title: String,
    pub url: String,
    pub content: String,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub published_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcademicSearchOptions {
    #[serde(default = "default_academic_max_results")]
    pub max_results: usize,
    #[serde(default)]
    pub oa_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year_from: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year_to: Option<u32>,
    #[serde(default)]
    pub use_mesh: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field_filter: Option<String>, // e.g., "Title", "Abstract", "Author"
}

fn default_academic_max_results() -> usize {
    10
}

impl Default for AcademicSearchOptions {
    fn default() -> Self {
        Self {
            max_results: 10,
            oa_only: false,
            year_from: None,
            year_to: None,
            use_mesh: false,
            field_filter: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcademicPaper {
    pub id: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub journal: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub doi: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub abstract_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub citation_count: Option<u32>,
    pub is_oa: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pdf_url: Option<String>,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionTestResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latency_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_count: Option<usize>,
}

/// Search web using various providers
#[tauri::command]
pub async fn search_web(
    query: String,
    provider: String,
    options: Option<SearchOptions>,
) -> Result<BaseResponse<Vec<SearchResult>>, String> {
    let opts = options.unwrap_or_default();
    
    let result = match provider.as_str() {
        "tavily" => search_tavily(query, opts).await,
        "brave" => search_brave(query, opts).await,
        "perplexity" => search_perplexity(query, opts).await,
        "serper" => search_serper(query, opts).await,
        _ => Err(format!("Unsupported provider: {}", provider)),
    };
    
    match result {
        Ok(data) => Ok(BaseResponse::ok(data)),
        Err(err) => Ok(BaseResponse::err(&err)),
    }
}

/// Search academic papers using various providers
#[tauri::command]
pub async fn search_academic(
    query: String,
    provider: String,
    options: Option<AcademicSearchOptions>,
) -> Result<BaseResponse<Vec<AcademicPaper>>, String> {
    let opts = options.unwrap_or_default();
    
    let result = match provider.as_str() {
        "openalex" => search_openalex(query, opts).await,
        "unpaywall" => search_unpaywall(query, opts).await,
        "core" => search_core(query, opts).await,
        "semantic_scholar" => search_semantic_scholar(query, opts).await,
        "pubmed" => search_pubmed(query, opts).await,
        _ => Err(format!("Unsupported provider: {}", provider)),
    };
    
    match result {
        Ok(data) => Ok(BaseResponse::ok(data)),
        Err(err) => Ok(BaseResponse::err(&err)),
    }
}

// ============ PubMed Implementation with Multi-Account Rotation ============

use std::sync::atomic::{AtomicUsize, Ordering};

// Global counter for round-robin key rotation
static PUBMED_KEY_INDEX: AtomicUsize = AtomicUsize::new(0);

async fn search_pubmed(query: String, options: AcademicSearchOptions) -> Result<Vec<AcademicPaper>, String> {
    // Dynamically collect all pubmed_* keys from keyring
    let mut api_keys: Vec<String> = Vec::new();
    
    // Try to get keys with indices 1-10 (support up to 10 accounts)
    for i in 1..=10 {
        let key_name = format!("pubmed_{}", i);
        if let Ok(key) = crate::core::keyring::get_api_key(&key_name) {
            if !key.is_empty() {
                api_keys.push(key);
            }
        }
    }
    
    // Fallback: try "pubmed" without index
    if api_keys.is_empty() {
        if let Ok(key) = crate::core::keyring::get_api_key("pubmed") {
            if !key.is_empty() {
                api_keys.push(key);
            }
        }
    }
    
    if api_keys.is_empty() {
        return Err("No PubMed API keys configured. Please add keys as pubmed_1, pubmed_2, etc.".to_string());
    }
    
    // Round-robin key selection
    let key_index = PUBMED_KEY_INDEX.fetch_add(1, Ordering::Relaxed) % api_keys.len();
    let api_key = &api_keys[key_index];
    
    let client = reqwest::Client::new();
    
    // Build advanced query with MeSH terms and field filters
    let search_query = build_pubmed_query(&query, &options);
    
    // Step 1: Search for PMIDs using ESearch
    let mut search_url = format!(
        "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term={}&retmax={}&retmode=json&api_key={}",
        urlencoding::encode(&search_query),
        options.max_results,
        api_key
    );
    
    // Add date range filter if specified
    if let Some(year_from) = options.year_from {
        search_url.push_str(&format!("&mindate={}", year_from));
    }
    if let Some(year_to) = options.year_to {
        search_url.push_str(&format!("&maxdate={}", year_to));
    }
    if options.year_from.is_some() || options.year_to.is_some() {
        search_url.push_str("&datetype=pdat"); // Publication date
    }
    
    let search_response = client
        .get(&search_url)
        .send()
        .await
        .map_err(|e| format!("PubMed ESearch request failed: {}", e))?;
    
    if !search_response.status().is_success() {
        let status = search_response.status();
        let error_body = search_response.text().await.unwrap_or_default();
        return Err(format!("PubMed ESearch API error {}: {}", status, error_body));
    }
    
    let search_data: serde_json::Value = search_response.json().await
        .map_err(|e| format!("Failed to parse PubMed ESearch response: {}", e))?;
    
    let pmids = search_data["esearchresult"]["idlist"].as_array()
        .ok_or("Invalid PubMed ESearch response format")?;
    
    if pmids.is_empty() {
        return Ok(Vec::new());
    }
    
    // Step 2: Fetch article details using ESummary
    let pmid_list: Vec<String> = pmids.iter()
        .filter_map(|id| id.as_str().map(|s| s.to_string()))
        .collect();
    
    let summary_url = format!(
        "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id={}&retmode=json&api_key={}",
        pmid_list.join(","),
        api_key
    );
    
    let summary_response = client
        .get(&summary_url)
        .send()
        .await
        .map_err(|e| format!("PubMed ESummary request failed: {}", e))?;
    
    if !summary_response.status().is_success() {
        let status = summary_response.status();
        let error_body = summary_response.text().await.unwrap_or_default();
        return Err(format!("PubMed ESummary API error {}: {}", status, error_body));
    }
    
    let summary_data: serde_json::Value = summary_response.json().await
        .map_err(|e| format!("Failed to parse PubMed ESummary response: {}", e))?;
    
    let result_obj = summary_data["result"].as_object()
        .ok_or("Invalid PubMed ESummary response format")?;
    
    // Step 3: Fetch abstracts using EFetch (XML format)
    let fetch_url = format!(
        "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id={}&retmode=xml&api_key={}",
        pmid_list.join(","),
        api_key
    );
    
    let fetch_response = client
        .get(&fetch_url)
        .send()
        .await
        .map_err(|e| format!("PubMed EFetch request failed: {}", e))?;
    
    if !fetch_response.status().is_success() {
        let status = fetch_response.status();
        let error_body = fetch_response.text().await.unwrap_or_default();
        return Err(format!("PubMed EFetch API error {}: {}", status, error_body));
    }
    
    let fetch_xml = fetch_response.text().await
        .map_err(|e| format!("Failed to read PubMed EFetch response: {}", e))?;
    
    // Parse XML to extract abstracts (simple text extraction)
    let abstracts = parse_pubmed_abstracts(&fetch_xml);
    
    // Parse results
    let mut papers = Vec::new();
    
    for pmid in pmid_list {
        if let Some(article) = result_obj.get(&pmid) {
            let authors: Vec<String> = article["authors"].as_array()
                .map(|arr| {
                    arr.iter()
                        .filter_map(|a| a["name"].as_str())
                        .map(|s| s.to_string())
                        .collect()
                })
                .unwrap_or_default();
            
            let year = article["pubdate"].as_str()
                .and_then(|s| s.split_whitespace().next())
                .and_then(|y| y.parse::<u32>().ok())
                .unwrap_or(0);
            
            let doi = article["elocationid"].as_str()
                .and_then(|s| {
                    if s.starts_with("doi: ") {
                        Some(s.trim_start_matches("doi: ").to_string())
                    } else if s.contains('/') {
                        Some(s.to_string())
                    } else {
                        None
                    }
                });
            
            // Check if OA via PubMed Central
            let is_oa = article["articleids"].as_array()
                .map(|ids| ids.iter().any(|id| id["idtype"].as_str() == Some("pmc")))
                .unwrap_or(false);
            
            let pmc_id = article["articleids"].as_array()
                .and_then(|ids| {
                    ids.iter()
                        .find(|id| id["idtype"].as_str() == Some("pmc"))
                        .and_then(|id| id["value"].as_str())
                        .map(|s| s.to_string())
                });
            
            let pdf_url = pmc_id.as_ref().map(|pmc| {
                format!("https://www.ncbi.nlm.nih.gov/pmc/articles/{}/pdf/", pmc)
            });
            
            // Get abstract from EFetch results
            let abstract_text = abstracts.get(&pmid).cloned();
            
            papers.push(AcademicPaper {
                id: format!("PMID:{}", pmid),
                title: article["title"].as_str().unwrap_or("").to_string(),
                authors,
                year,
                journal: article["fulljournalname"].as_str()
                    .or(article["source"].as_str())
                    .map(|s| s.to_string()),
                doi,
                abstract_text,
                citation_count: None,
                is_oa,
                pdf_url,
                source: "pubmed".to_string(),
            });
        }
    }
    
    Ok(papers)
}

/// Parse abstracts from PubMed EFetch XML response
fn parse_pubmed_abstracts(xml: &str) -> std::collections::HashMap<String, String> {
    use std::collections::HashMap;
    
    let mut abstracts = HashMap::new();
    
    // Simple XML parsing using string operations
    // Format: <PubmedArticle>...<PMID>12345</PMID>...<AbstractText>text</AbstractText>...</PubmedArticle>
    
    for article_block in xml.split("<PubmedArticle>").skip(1) {
        // Extract PMID
        if let Some(pmid_start) = article_block.find("<PMID") {
            if let Some(pmid_content_start) = article_block[pmid_start..].find('>') {
                let pmid_start_pos = pmid_start + pmid_content_start + 1;
                if let Some(pmid_end) = article_block[pmid_start_pos..].find("</PMID>") {
                    let pmid = article_block[pmid_start_pos..pmid_start_pos + pmid_end].trim().to_string();
                    
                    // Extract AbstractText (may have multiple <AbstractText> tags)
                    let mut abstract_parts = Vec::new();
                    let mut search_pos = 0;
                    
                    while let Some(abs_start) = article_block[search_pos..].find("<AbstractText") {
                        let abs_start_pos = search_pos + abs_start;
                        if let Some(abs_content_start) = article_block[abs_start_pos..].find('>') {
                            let abs_content_start_pos = abs_start_pos + abs_content_start + 1;
                            if let Some(abs_end) = article_block[abs_content_start_pos..].find("</AbstractText>") {
                                let abstract_text = article_block[abs_content_start_pos..abs_content_start_pos + abs_end]
                                    .trim()
                                    .to_string();
                                
                                if !abstract_text.is_empty() {
                                    abstract_parts.push(abstract_text);
                                }
                                
                                search_pos = abs_content_start_pos + abs_end + 15; // Move past </AbstractText>
                            } else {
                                break;
                            }
                        } else {
                            break;
                        }
                    }
                    
                    if !abstract_parts.is_empty() {
                        abstracts.insert(pmid, abstract_parts.join(" "));
                    }
                }
            }
        }
    }
    
    abstracts
}

async fn test_pubmed_connection(api_key: &str, _base_url: &str) -> Result<Option<usize>, String> {
    let client = reqwest::Client::new();
    let mut url = format!("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=test&retmax=1&retmode=json");
    if !api_key.is_empty() {
        url.push_str(&format!("&api_key={}", api_key));
    }
    
    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Connection test failed: {}", e))?;
    
    if response.status().is_success() {
        Ok(None)
    } else {
        Err(format!("HTTP {}", response.status()))
    }
}

/// Test search engine connection
#[tauri::command]
pub async fn test_search_connection(
    provider: String,
    api_key: String,
    base_url: String,
) -> Result<BaseResponse<ConnectionTestResult>, String> {
    let start = std::time::Instant::now();
    
    let result = match provider.as_str() {
        "tavily" => test_tavily_connection(&api_key, &base_url).await,
        "brave" => test_brave_connection(&api_key, &base_url).await,
        "openalex" => test_openalex_connection(&api_key, &base_url).await,
        "pubmed" => test_pubmed_connection(&api_key, &base_url).await,
        "unpaywall" => test_unpaywall_connection(&api_key, &base_url).await,
        "core" => test_core_connection(&api_key, &base_url).await,
        "semantic_scholar" => test_semantic_scholar_connection(&api_key, &base_url).await,
        _ => Err(format!("Unsupported provider: {}", provider)),
    };
    
    let latency_ms = start.elapsed().as_millis() as u64;
    
    let test_res = match result {
        Ok(model_count) => ConnectionTestResult {
            ok: true,
            error: None,
            latency_ms: Some(latency_ms),
            model_count,
        },
        Err(e) => ConnectionTestResult {
            ok: false,
            error: Some(e),
            latency_ms: Some(latency_ms),
            model_count: None,
        },
    };
    
    Ok(BaseResponse::ok(test_res))
}

// ============ Tavily Implementation ============

async fn search_tavily(query: String, options: SearchOptions) -> Result<Vec<SearchResult>, String> {
    let api_key = crate::core::keyring::get_api_key("tavily")
        .map_err(|e| format!("Failed to get Tavily API key: {}", e))?;
    
    let client = reqwest::Client::new();
    let url = "https://api.tavily.com/search";
    
    let mut body = HashMap::new();
    body.insert("query", query.clone());
    body.insert("max_results", options.max_results.to_string());
    body.insert("search_depth", options.search_depth.clone());
    body.insert("include_answer", options.include_answer.to_string());
    
    let response = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {}", api_key))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Tavily request failed: {}", e))?;
    
    if !response.status().is_success() {
        let status = response.status();
        let error_body = response.text().await.unwrap_or_default();
        return Err(format!("Tavily API error {}: {}", status, error_body));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse Tavily response: {}", e))?;
    
    let results = data["results"].as_array()
        .ok_or("Invalid Tavily response format")?;
    
    Ok(results.iter().filter_map(|r| {
        Some(SearchResult {
            title: r["title"].as_str()?.to_string(),
            url: r["url"].as_str()?.to_string(),
            content: r["content"].as_str().unwrap_or("").to_string(),
            source: "tavily".to_string(),
            score: r["score"].as_f64().map(|s| s as f32),
            published_date: r["published_date"].as_str().map(|s| s.to_string()),
        })
    }).collect())
}

async fn test_tavily_connection(api_key: &str, _base_url: &str) -> Result<Option<usize>, String> {
    let client = reqwest::Client::new();
    let url = "https://api.tavily.com/search";
    
    let mut body = HashMap::new();
    body.insert("query", "test");
    body.insert("max_results", "1");
    
    let response = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {}", api_key))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Connection test failed: {}", e))?;
    
    if response.status().is_success() {
        Ok(None)
    } else {
        Err(format!("HTTP {}", response.status()))
    }
}

// ============ Brave Search Implementation ============


async fn search_brave(query: String, options: SearchOptions) -> Result<Vec<SearchResult>, String> {
    let api_key = crate::core::keyring::get_api_key("brave")
        .map_err(|e| format!("Failed to get Brave API key: {}", e))?;
    
    let client = reqwest::Client::new();
    let url = format!(
        "https://api.search.brave.com/res/v1/web/search?q={}&count={}",
        urlencoding::encode(&query),
        options.max_results
    );
    
    let response = client
        .get(&url)
        .header("X-Subscription-Token", api_key)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Brave request failed: {}", e))?;
    
    if !response.status().is_success() {
        let status = response.status();
        let error_body = response.text().await.unwrap_or_default();
        return Err(format!("Brave API error {}: {}", status, error_body));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse Brave response: {}", e))?;
    
    let results = data["web"]["results"].as_array()
        .ok_or("Invalid Brave response format")?;
    
    Ok(results.iter().filter_map(|r| {
        Some(SearchResult {
            title: r["title"].as_str()?.to_string(),
            url: r["url"].as_str()?.to_string(),
            content: r["description"].as_str().unwrap_or("").to_string(),
            source: "brave".to_string(),
            score: Some(0.85),
            published_date: None,
        })
    }).collect())
}

async fn test_brave_connection(api_key: &str, _base_url: &str) -> Result<Option<usize>, String> {
    let client = reqwest::Client::new();
    let url = "https://api.search.brave.com/res/v1/web/search?q=test&count=1";
    
    let response = client
        .get(url)
        .header("X-Subscription-Token", api_key)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Connection test failed: {}", e))?;
    
    if response.status().is_success() {
        Ok(None)
    } else {
        Err(format!("HTTP {}", response.status()))
    }
}

// ============ Perplexity Implementation ============

async fn search_perplexity(query: String, _options: SearchOptions) -> Result<Vec<SearchResult>, String> {
    let api_key = crate::core::keyring::get_api_key("perplexity")
        .map_err(|e| format!("Failed to get Perplexity API key: {}", e))?;
    
    let client = reqwest::Client::new();
    let url = "https://api.perplexity.ai/chat/completions";
    
    let body = serde_json::json!({
        "model": "sonar",
        "messages": [
            {
                "role": "system",
                "content": "Be precise and concise. Return a factual summary with sources."
            },
            {
                "role": "user",
                "content": query
            }
        ]
    });
    
    let response = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {}", api_key))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Perplexity request failed: {}", e))?;
    
    if !response.status().is_success() {
        let status = response.status();
        let error_body = response.text().await.unwrap_or_default();
        return Err(format!("Perplexity API error {}: {}", status, error_body));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse Perplexity response: {}", e))?;
    
    let answer = data["choices"][0]["message"]["content"].as_str().unwrap_or("");
    let citations = data["citations"].as_array();
    
    let mut results = Vec::new();
    
    if let Some(cits) = citations {
        for (i, cit_url) in cits.iter().enumerate() {
            if let Some(url) = cit_url.as_str() {
                results.push(SearchResult {
                    title: format!("来源 {}", i + 1),
                    url: url.to_string(),
                    content: if i == 0 { answer.to_string() } else { String::new() },
                    source: "perplexity".to_string(),
                    score: Some(0.9),
                    published_date: None,
                });
            }
        }
    } else {
        // No citations, return answer as single result
        results.push(SearchResult {
            title: "Perplexity AI".to_string(),
            url: "https://perplexity.ai".to_string(),
            content: answer.to_string(),
            source: "perplexity".to_string(),
            score: Some(0.9),
            published_date: None,
        });
    }
    
    Ok(results)
}

// ============ Serper Implementation ============

async fn search_serper(query: String, options: SearchOptions) -> Result<Vec<SearchResult>, String> {
    let api_key = crate::core::keyring::get_api_key("serper")
        .map_err(|e| format!("Failed to get Serper API key: {}", e))?;
    
    let client = reqwest::Client::new();
    let url = "https://google.serper.dev/search";
    
    let body = serde_json::json!({
        "q": query,
        "num": options.max_results
    });
    
    let response = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("X-API-KEY", api_key)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Serper request failed: {}", e))?;
    
    if !response.status().is_success() {
        let status = response.status();
        let error_body = response.text().await.unwrap_or_default();
        return Err(format!("Serper API error {}: {}", status, error_body));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse Serper response: {}", e))?;
    
    let results = data["organic"].as_array()
        .ok_or("Invalid Serper response format")?;
    
    Ok(results.iter().filter_map(|r| {
        Some(SearchResult {
            title: r["title"].as_str()?.to_string(),
            url: r["link"].as_str()?.to_string(),
            content: r["snippet"].as_str().unwrap_or("").to_string(),
            source: "serper".to_string(),
            score: Some(0.8),
            published_date: r["date"].as_str().map(|s| s.to_string()),
        })
    }).collect())
}

// ============ OpenAlex Implementation ============

async fn search_openalex(query: String, options: AcademicSearchOptions) -> Result<Vec<AcademicPaper>, String> {
    let api_key = crate::core::keyring::get_api_key("openalex")
        .map_err(|e| format!("Failed to get OpenAlex API key: {}", e))?;
    
    let client = reqwest::Client::new();
    let mut url = format!(
        "https://api.openalex.org/works?search={}&per_page={}&api_key={}",
        urlencoding::encode(&query),
        options.max_results,
        api_key
    );
    
    if options.oa_only {
        url.push_str("&filter=is_oa:true");
    }
    
    if let Some(year_from) = options.year_from {
        url.push_str(&format!(",publication_year:>{}", year_from - 1));
    }
    
    if let Some(year_to) = options.year_to {
        url.push_str(&format!(",publication_year:<{}", year_to + 1));
    }
    
    let response = client
        .get(&url)
        .header("User-Agent", "ASchenmo-Academic/0.1.0 (mailto:dev@aschenmo.com)")
        .send()
        .await
        .map_err(|e| format!("OpenAlex request failed: {}", e))?;
    
    if !response.status().is_success() {
        let status = response.status();
        let error_body = response.text().await.unwrap_or_default();
        return Err(format!("OpenAlex API error {}: {}", status, error_body));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse OpenAlex response: {}", e))?;
    
    let results = data["results"].as_array()
        .ok_or("Invalid OpenAlex response format")?;
    
    Ok(results.iter().filter_map(|r| {
        let authors: Vec<String> = r["authorships"].as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a["author"]["display_name"].as_str())
                    .map(|s| s.to_string())
                    .collect()
            })
            .unwrap_or_default();
        
        Some(AcademicPaper {
            id: r["id"].as_str()?.to_string(),
            title: r["title"].as_str()?.to_string(),
            authors,
            year: r["publication_year"].as_u64()? as u32,
            journal: r["primary_location"]["source"]["display_name"].as_str().map(|s| s.to_string()),
            doi: r["doi"].as_str().map(|s| s.replace("https://doi.org/", "")),
            abstract_text: r["abstract_inverted_index"].as_object().map(|_| "[Abstract available]".to_string()),
            citation_count: r["cited_by_count"].as_u64().map(|c| c as u32),
            is_oa: r["open_access"]["is_oa"].as_bool().unwrap_or(false),
            pdf_url: r["open_access"]["oa_url"].as_str().map(|s| s.to_string()),
            source: "openalex".to_string(),
        })
    }).collect())
}

async fn test_openalex_connection(api_key: &str, _base_url: &str) -> Result<Option<usize>, String> {
    let client = reqwest::Client::new();
    let url = format!("https://api.openalex.org/works?search=test&per_page=1&api_key={}", api_key);
    
    let response = client
        .get(&url)
        .header("User-Agent", "ASchenmo-Academic/0.1.0")
        .send()
        .await
        .map_err(|e| format!("Connection test failed: {}", e))?;
    
    if response.status().is_success() {
        Ok(None)
    } else {
        Err(format!("HTTP {}", response.status()))
    }
}

// ============ Unpaywall Implementation ============

async fn search_unpaywall(_query: String, _options: AcademicSearchOptions) -> Result<Vec<AcademicPaper>, String> {
    // Unpaywall is DOI-based, so we need to extract DOI from query or search via other means
    // For now, return error suggesting to use OpenAlex for general search
    Err("Unpaywall requires a DOI. Please use OpenAlex for general paper search.".to_string())
}

async fn test_unpaywall_connection(email: &str, _base_url: &str) -> Result<Option<usize>, String> {
    let client = reqwest::Client::new();
    let url = format!("https://api.unpaywall.org/v2/10.1038/nature12373?email={}", email);
    
    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Connection test failed: {}", e))?;
    
    if response.status().is_success() {
        Ok(None)
    } else {
        Err(format!("HTTP {}", response.status()))
    }
}

// ============ CORE Implementation ============

async fn search_core(query: String, options: AcademicSearchOptions) -> Result<Vec<AcademicPaper>, String> {
    let api_key = crate::core::keyring::get_api_key("core")
        .map_err(|e| format!("Failed to get CORE API key: {}", e))?;
    
    let client = reqwest::Client::new();
    let url = "https://api.core.ac.uk/v3/search/works";
    
    let body = serde_json::json!({
        "q": query,
        "limit": options.max_results
    });
    
    let response = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {}", api_key))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("CORE request failed: {}", e))?;
    
    if !response.status().is_success() {
        let status = response.status();
        let error_body = response.text().await.unwrap_or_default();
        return Err(format!("CORE API error {}: {}", status, error_body));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse CORE response: {}", e))?;
    
    let results = data["results"].as_array()
        .ok_or("Invalid CORE response format")?;
    
    Ok(results.iter().filter_map(|r| {
        let authors: Vec<String> = r["authors"].as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a["name"].as_str())
                    .map(|s| s.to_string())
                    .collect()
            })
            .unwrap_or_default();
        
        Some(AcademicPaper {
            id: r["id"].as_str()?.to_string(),
            title: r["title"].as_str()?.to_string(),
            authors,
            year: r["yearPublished"].as_u64().unwrap_or(0) as u32,
            journal: r["publisher"].as_str().map(|s| s.to_string()),
            doi: r["doi"].as_str().map(|s| s.to_string()),
            abstract_text: r["abstract"].as_str().map(|s| s.to_string()),
            citation_count: None,
            is_oa: r["downloadUrl"].is_string(),
            pdf_url: r["downloadUrl"].as_str().map(|s| s.to_string()),
            source: "core".to_string(),
        })
    }).collect())
}

async fn test_core_connection(api_key: &str, _base_url: &str) -> Result<Option<usize>, String> {
    let client = reqwest::Client::new();
    let url = "https://api.core.ac.uk/v3/search/works";
    
    let body = serde_json::json!({
        "q": "test",
        "limit": 1
    });
    
    let response = client
        .post(url)
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {}", api_key))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Connection test failed: {}", e))?;
    
    if response.status().is_success() {
        Ok(None)
    } else {
        Err(format!("HTTP {}", response.status()))
    }
}

// ============ Semantic Scholar Implementation ============

async fn search_semantic_scholar(query: String, options: AcademicSearchOptions) -> Result<Vec<AcademicPaper>, String> {
    let api_key = crate::core::keyring::get_api_key("semantic_scholar").ok();
    
    let client = reqwest::Client::new();
    let url = format!(
        "https://api.semanticscholar.org/graph/v1/paper/search?query={}&limit={}",
        urlencoding::encode(&query),
        options.max_results
    );
    
    let mut request = client
        .get(&url)
        .header("User-Agent", "ASchenmo-Academic/0.1.0");
    
    if let Some(key) = api_key {
        request = request.header("x-api-key", key);
    }
    
    let response = request
        .send()
        .await
        .map_err(|e| format!("Semantic Scholar request failed: {}", e))?;
    
    if !response.status().is_success() {
        let status = response.status();
        let error_body = response.text().await.unwrap_or_default();
        return Err(format!("Semantic Scholar API error {}: {}", status, error_body));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse Semantic Scholar response: {}", e))?;
    
    let results = data["data"].as_array()
        .ok_or("Invalid Semantic Scholar response format")?;
    
    Ok(results.iter().filter_map(|r| {
        let authors: Vec<String> = r["authors"].as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a["name"].as_str())
                    .map(|s| s.to_string())
                    .collect()
            })
            .unwrap_or_default();
        
        Some(AcademicPaper {
            id: r["paperId"].as_str()?.to_string(),
            title: r["title"].as_str()?.to_string(),
            authors,
            year: r["year"].as_u64().unwrap_or(0) as u32,
            journal: r["venue"].as_str().map(|s| s.to_string()),
            doi: None,
            abstract_text: r["abstract"].as_str().map(|s| s.to_string()),
            citation_count: r["citationCount"].as_u64().map(|c| c as u32),
            is_oa: r["isOpenAccess"].as_bool().unwrap_or(false),
            pdf_url: r["openAccessPdf"].as_object()
                .and_then(|obj| obj["url"].as_str())
                .map(|s| s.to_string()),
            source: "semantic_scholar".to_string(),
        })
    }).collect())
}

async fn test_semantic_scholar_connection(api_key: &str, _base_url: &str) -> Result<Option<usize>, String> {
    let client = reqwest::Client::new();
    let url = "https://api.semanticscholar.org/graph/v1/paper/search?query=test&limit=1";
    
    let mut request = client
        .get(url)
        .header("User-Agent", "ASchenmo-Academic/0.1.0");
    
    if !api_key.is_empty() {
        request = request.header("x-api-key", api_key);
    }
    
    let response = request
        .send()
        .await
        .map_err(|e| format!("Connection test failed: {}", e))?;
    
    if response.status().is_success() {
        Ok(None)
    } else {
        Err(format!("HTTP {}", response.status()))
    }
}

/// Build advanced PubMed query with MeSH terms and field filters
fn build_pubmed_query(query: &str, options: &AcademicSearchOptions) -> String {
    let mut query_parts = Vec::new();
    
    // Base query with optional MeSH terms
    if options.use_mesh {
        // Add MeSH Terms tag
        query_parts.push(format!("\"{}\"[MeSH Terms]", query));
    } else if let Some(ref field) = options.field_filter {
        // Add field filter (Title, Abstract, Author, etc.)
        match field.to_lowercase().as_str() {
            "title" => query_parts.push(format!("\"{}\"[Title]", query)),
            "abstract" => query_parts.push(format!("\"{}\"[Abstract]", query)),
            "author" => query_parts.push(format!("\"{}\"[Author]", query)),
            "journal" => query_parts.push(format!("\"{}\"[Journal]", query)),
            "affiliation" => query_parts.push(format!("\"{}\"[Affiliation]", query)),
            _ => query_parts.push(query.to_string()),
        }
    } else {
        // Default: search all fields
        query_parts.push(query.to_string());
    }
    
    // Add OA filter if specified
    if options.oa_only {
        query_parts.push("free full text[Filter]".to_string());
    }
    
    // Join with AND
    query_parts.join(" AND ")
}

#[cfg(test)]
mod tests {
    use super::*;
    
    #[test]
    fn test_search_options_default() {
        let opts = SearchOptions::default();
        assert_eq!(opts.max_results, 8);
        assert_eq!(opts.search_depth, "basic");
        assert_eq!(opts.include_answer, false);
    }
    
    #[test]
    fn test_academic_search_options_default() {
        let opts = AcademicSearchOptions::default();
        assert_eq!(opts.max_results, 10);
        assert_eq!(opts.oa_only, false);
        assert!(opts.year_from.is_none());
        assert!(opts.year_to.is_none());
        assert_eq!(opts.use_mesh, false);
    }
    
    #[test]
    fn test_build_pubmed_query_basic() {
        let opts = AcademicSearchOptions::default();
        let query = build_pubmed_query("COVID-19", &opts);
        assert_eq!(query, "COVID-19");
    }
    
    #[test]
    fn test_build_pubmed_query_mesh() {
        let mut opts = AcademicSearchOptions::default();
        opts.use_mesh = true;
        let query = build_pubmed_query("COVID-19", &opts);
        assert_eq!(query, "\"COVID-19\"[MeSH Terms]");
    }
    
    #[test]
    fn test_build_pubmed_query_title_filter() {
        let mut opts = AcademicSearchOptions::default();
        opts.field_filter = Some("title".to_string());
        let query = build_pubmed_query("machine learning", &opts);
        assert_eq!(query, "\"machine learning\"[Title]");
    }
    
    #[test]
    fn test_build_pubmed_query_oa_only() {
        let mut opts = AcademicSearchOptions::default();
        opts.oa_only = true;
        let query = build_pubmed_query("AI", &opts);
        assert_eq!(query, "AI AND free full text[Filter]");
    }
}
