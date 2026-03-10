use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerminologyResult {
    pub qid: String,
    pub label_zh: Option<String>,
    pub label_en: Option<String>,
    pub description_zh: Option<String>,
    pub description_en: Option<String>,
    pub aliases: Vec<String>,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranslationResult {
    pub source: String,
    pub target: String,
    pub qid: String,
    pub description: Option<String>,
    pub confidence: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DefinitionResult {
    pub term: String,
    pub summary: String,
    pub url: String,
    pub page_id: Option<u64>,
    pub language: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerminologyDetails {
    pub qid: String,
    pub label_zh: Option<String>,
    pub label_en: Option<String>,
    pub description_zh: Option<String>,
    pub description_en: Option<String>,
    pub aliases_zh: Vec<String>,
    pub aliases_en: Vec<String>,
    pub wikipedia_zh: Option<String>,
    pub wikipedia_en: Option<String>,
    pub properties_count: usize,
}

/// Search terminology using Wikidata API
#[tauri::command]
pub async fn search_terminology(
    query: String,
    language: String,
    max_results: usize,
) -> Result<Vec<TerminologyResult>, String> {
    let search_lang = if language == "both" || language == "zh" { "zh" } else { "en" };
    
    let client = reqwest::Client::new();
    let url = "https://www.wikidata.org/w/api.php";
    
    let response = client
        .get(url)
        .query(&[
            ("action", "wbsearchentities"),
            ("search", &query),
            ("language", search_lang),
            ("limit", &max_results.to_string()),
            ("format", "json"),
            ("uselang", search_lang),
        ])
        .send()
        .await
        .map_err(|e| format!("Wikidata request failed: {}", e))?;
    
    if !response.status().is_success() {
        return Err(format!("Wikidata API error: {}", response.status()));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse Wikidata response: {}", e))?;
    
    let search_results = data["search"].as_array()
        .ok_or("Invalid Wikidata response format")?;
    
    let mut results = Vec::new();
    
    for item in search_results {
        let qid = item["id"].as_str().unwrap_or("").to_string();
        let label = item["label"].as_str().map(|s| s.to_string());
        let description = item["description"].as_str().map(|s| s.to_string());
        let aliases: Vec<String> = item["aliases"].as_array()
            .map(|arr| arr.iter().filter_map(|a| a.as_str()).map(|s| s.to_string()).collect())
            .unwrap_or_default();
        let url = item["concepturi"].as_str().unwrap_or("").to_string();
        
        // Get other language if "both" is requested
        let (label_zh, label_en, description_zh, description_en) = if language == "both" {
            let other_lang = if search_lang == "zh" { "en" } else { "zh" };
            let other_labels = get_entity_labels(&qid, other_lang).await.ok();
            
            if search_lang == "zh" {
                (
                    label.clone(),
                    other_labels.as_ref().and_then(|l| l.get("label").cloned()),
                    description.clone(),
                    other_labels.as_ref().and_then(|l| l.get("description").cloned()),
                )
            } else {
                (
                    other_labels.as_ref().and_then(|l| l.get("label").cloned()),
                    label.clone(),
                    other_labels.as_ref().and_then(|l| l.get("description").cloned()),
                    description.clone(),
                )
            }
        } else if search_lang == "zh" {
            (label, None, description, None)
        } else {
            (None, label, None, description)
        };
        
        results.push(TerminologyResult {
            qid,
            label_zh,
            label_en,
            description_zh,
            description_en,
            aliases,
            url,
        });
    }
    
    Ok(results)
}

/// Translate terminology between Chinese and English
#[tauri::command]
pub async fn translate_terminology(
    term: String,
    source_lang: String,
    target_lang: String,
) -> Result<TranslationResult, String> {
    // Step 1: Search in source language
    let search_results = search_terminology(term.clone(), source_lang.clone(), 5).await?;
    
    if search_results.is_empty() {
        return Err("Term not found in Wikidata".to_string());
    }
    
    let best_match = &search_results[0];
    let qid = best_match.qid.clone();
    
    // Step 2: Get target language label
    let target_labels = get_entity_labels(&qid, &target_lang).await?;
    
    let source_label = if source_lang == "zh" {
        best_match.label_zh.clone().unwrap_or(term.clone())
    } else {
        best_match.label_en.clone().unwrap_or(term.clone())
    };
    
    let target_label = target_labels.get("label").cloned().unwrap_or_default();
    let description = target_labels.get("description").cloned();
    
    let confidence = if !target_label.is_empty() { "high" } else { "low" };
    
    Ok(TranslationResult {
        source: source_label,
        target: target_label,
        qid,
        description,
        confidence: confidence.to_string(),
    })
}

/// Get terminology definition from Wikipedia
#[tauri::command]
pub async fn get_terminology_definition(
    term: String,
    language: String,
) -> Result<DefinitionResult, String> {
    let wiki_lang = if language == "zh" { "zh" } else { "en" };
    let url = format!("https://{}.wikipedia.org/w/api.php", wiki_lang);
    
    let client = reqwest::Client::new();
    let response = client
        .get(&url)
        .query(&[
            ("action", "query"),
            ("titles", &term),
            ("prop", "extracts|info"),
            ("exintro", "true"),
            ("explaintext", "true"),
            ("inprop", "url"),
            ("format", "json"),
        ])
        .send()
        .await
        .map_err(|e| format!("Wikipedia request failed: {}", e))?;
    
    if !response.status().is_success() {
        return Err(format!("Wikipedia API error: {}", response.status()));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse Wikipedia response: {}", e))?;
    
    let pages = data["query"]["pages"].as_object()
        .ok_or("Invalid Wikipedia response format")?;
    
    let page = pages.values().next()
        .ok_or("No page found")?;
    
    if page.get("missing").is_some() {
        return Err(format!("Term '{}' not found in Wikipedia", term));
    }
    
    let title = page["title"].as_str().unwrap_or(&term).to_string();
    let summary = page["extract"].as_str().unwrap_or("").to_string();
    let url = page["fullurl"].as_str().unwrap_or("").to_string();
    let page_id = page["pageid"].as_u64();
    
    Ok(DefinitionResult {
        term: title,
        summary,
        url,
        page_id,
        language: wiki_lang.to_string(),
    })
}

/// Get detailed terminology information by QID
#[tauri::command]
pub async fn get_terminology_details(
    qid: String,
    language: String,
) -> Result<TerminologyDetails, String> {
    let languages = if language == "both" {
        vec!["zh", "en"]
    } else {
        vec![language.as_str()]
    };
    
    let client = reqwest::Client::new();
    let url = "https://www.wikidata.org/w/api.php";
    
    let response = client
        .get(url)
        .query(&[
            ("action", "wbgetentities"),
            ("ids", &qid),
            ("props", "labels|descriptions|aliases|sitelinks"),
            ("languages", &languages.join("|")),
            ("format", "json"),
        ])
        .send()
        .await
        .map_err(|e| format!("Wikidata request failed: {}", e))?;
    
    if !response.status().is_success() {
        return Err(format!("Wikidata API error: {}", response.status()));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse Wikidata response: {}", e))?;
    
    let entity = data["entities"][&qid].as_object()
        .ok_or("Entity not found")?;
    
    let mut label_zh = None;
    let mut label_en = None;
    let mut description_zh = None;
    let mut description_en = None;
    let mut aliases_zh = Vec::new();
    let mut aliases_en = Vec::new();
    
    for lang in &languages {
        if let Some(labels) = entity.get("labels").and_then(|l| l.get(*lang)) {
            let label = labels["value"].as_str().map(|s| s.to_string());
            if *lang == "zh" {
                label_zh = label;
            } else {
                label_en = label;
            }
        }
        
        if let Some(descriptions) = entity.get("descriptions").and_then(|d| d.get(*lang)) {
            let desc = descriptions["value"].as_str().map(|s| s.to_string());
            if *lang == "zh" {
                description_zh = desc;
            } else {
                description_en = desc;
            }
        }
        
        if let Some(aliases) = entity.get("aliases").and_then(|a| a.get(*lang)).and_then(|a| a.as_array()) {
            let alias_list: Vec<String> = aliases.iter()
                .filter_map(|a| a["value"].as_str())
                .map(|s| s.to_string())
                .collect();
            
            if *lang == "zh" {
                aliases_zh = alias_list;
            } else {
                aliases_en = alias_list;
            }
        }
    }
    
    let sitelinks = entity.get("sitelinks").and_then(|s| s.as_object());
    let wikipedia_zh = sitelinks
        .and_then(|s| s.get("zhwiki"))
        .and_then(|w| w["url"].as_str())
        .map(|s| s.to_string());
    let wikipedia_en = sitelinks
        .and_then(|s| s.get("enwiki"))
        .and_then(|w| w["url"].as_str())
        .map(|s| s.to_string());
    
    let properties_count = entity.get("claims")
        .and_then(|c| c.as_object())
        .map(|c| c.len())
        .unwrap_or(0);
    
    Ok(TerminologyDetails {
        qid,
        label_zh,
        label_en,
        description_zh,
        description_en,
        aliases_zh,
        aliases_en,
        wikipedia_zh,
        wikipedia_en,
        properties_count,
    })
}

// Helper function to get entity labels in a specific language
async fn get_entity_labels(qid: &str, language: &str) -> Result<HashMap<String, String>, String> {
    let client = reqwest::Client::new();
    let url = "https://www.wikidata.org/w/api.php";
    
    let response = client
        .get(url)
        .query(&[
            ("action", "wbgetentities"),
            ("ids", qid),
            ("props", "labels|descriptions"),
            ("languages", language),
            ("format", "json"),
        ])
        .send()
        .await
        .map_err(|e| format!("Wikidata request failed: {}", e))?;
    
    if !response.status().is_success() {
        return Err(format!("Wikidata API error: {}", response.status()));
    }
    
    let data: serde_json::Value = response.json().await
        .map_err(|e| format!("Failed to parse Wikidata response: {}", e))?;
    
    let entity = data["entities"][qid].as_object()
        .ok_or("Entity not found")?;
    
    let mut result = HashMap::new();
    
    if let Some(labels) = entity.get("labels").and_then(|l| l.get(language)) {
        if let Some(label) = labels["value"].as_str() {
            result.insert("label".to_string(), label.to_string());
        }
    }
    
    if let Some(descriptions) = entity.get("descriptions").and_then(|d| d.get(language)) {
        if let Some(desc) = descriptions["value"].as_str() {
            result.insert("description".to_string(), desc.to_string());
        }
    }
    
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    
    #[tokio::test]
    async fn test_search_terminology() {
        let results = search_terminology(
            "artificial intelligence".to_string(),
            "en".to_string(),
            5
        ).await;
        
        assert!(results.is_ok());
        let results = results.unwrap();
        assert!(!results.is_empty());
        assert!(results[0].qid.starts_with("Q"));
    }
    
    #[tokio::test]
    async fn test_get_entity_labels() {
        let labels = get_entity_labels("Q11660", "zh").await;
        assert!(labels.is_ok());
        let labels = labels.unwrap();
        assert!(labels.contains_key("label"));
    }
}
