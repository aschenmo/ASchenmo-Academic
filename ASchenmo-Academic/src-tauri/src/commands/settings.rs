/// Settings commands — save/load settings via Rust/SQLite,
/// plus provider connectivity testing and model fetching.
use serde::{Deserialize, Serialize};
use crate::core::db;
use crate::utils::response::BaseResponse;
use tracing::info;

// ═══════════════════════════════════════════════════════
// Save / Load (existing)
// ═══════════════════════════════════════════════════════

#[tauri::command]
pub fn save_settings(settings_json: String) -> BaseResponse<()> {
    match db::with_db(|conn| {
        conn.execute(
            "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('settings', ?1)",
            rusqlite::params![settings_json],
        )?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(()),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn load_settings() -> BaseResponse<Option<String>> {
    match db::with_db(|conn| {
        let result: Result<String, rusqlite::Error> = conn.query_row(
            "SELECT value FROM app_settings WHERE key = 'settings'",
            [],
            |row| row.get(0),
        );
        match result {
            Ok(val) => Ok(Some(val)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e),
        }
    }) {
        Ok(data) => BaseResponse::ok(data),
        Err(e) => BaseResponse::err(e),
    }
}

// ═══════════════════════════════════════════════════════
// Connection Test
// ═══════════════════════════════════════════════════════

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub model_count: usize,
    pub latency_ms: u64,
    pub error: Option<String>,
    /// Per-key results when testing multiple comma-separated keys
    pub key_results: Option<Vec<KeyTestResult>>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct KeyTestResult {
    pub key_prefix: String, // first 8 chars + "..."
    pub ok: bool,
    pub error: Option<String>,
}

/// Test connectivity to a provider's API endpoint.
/// Sends GET {base_url}/models with the provided API key.
/// Supports comma-separated keys — tests each one and returns per-key results.
#[tauri::command]
pub async fn test_provider_connection(
    base_url: String,
    api_key: String,
) -> BaseResponse<ConnectionTestResult> {
    let keys: Vec<&str> = api_key.split(',')
        .map(|k| k.trim())
        .filter(|k| !k.is_empty())
        .collect();

    if keys.is_empty() {
        return BaseResponse::ok(ConnectionTestResult {
            ok: false, model_count: 0, latency_ms: 0,
            error: Some("请输入 API 密钥".into()),
            key_results: None,
        });
    }

    let url = format!("{}/models", base_url.trim_end_matches('/'));
    let client = crate::core::llm_client::create_client()
        .map(|c| c)
        .unwrap_or_else(|_| reqwest::Client::new());

    // Test each key
    let mut key_results = Vec::new();
    let mut any_ok = false;
    let mut last_model_count = 0;
    let mut total_latency = 0u64;

    for key in &keys {
        let key_prefix = if key.len() > 8 {
            format!("{}...", &key[..8])
        } else {
            key.to_string()
        };

        let start = std::time::Instant::now();
        match client.get(&url)
            .header("Authorization", format!("Bearer {}", key))
            .send()
            .await
        {
            Ok(resp) => {
                let latency = start.elapsed().as_millis() as u64;
                total_latency = latency;
                
                let mut is_success = resp.status().is_success();
                let mut status = resp.status().as_u16();
                let mut body = resp.text().await.unwrap_or_default();
                
                // Fallback for providers that don't support /models (like LongCat)
                if status == 404 {
                    let fallback_url = format!("{}/chat/completions", base_url.trim_end_matches('/'));
                    if let Ok(fallback_resp) = client.post(&fallback_url)
                        .header("Authorization", format!("Bearer {}", key))
                        .header("Content-Type", "application/json")
                        .body("{}")
                        .send()
                        .await 
                    {
                        let fb_status = fallback_resp.status().as_u16();
                        // 400 Bad Request indicates the key was accepted but body was invalid. 
                        // 401/403 means bad key.
                        if fb_status == 400 || fb_status == 200 {
                            is_success = true;
                        } else {
                            status = fb_status;
                            body = fallback_resp.text().await.unwrap_or_default();
                        }
                    }
                }

                if is_success {
                    // Try to parse model count from the original /models response if we can
                    if let Ok(json_body) = serde_json::from_str::<serde_json::Value>(&body) {
                        last_model_count = json_body["data"].as_array()
                            .map(|a| a.len())
                            .unwrap_or(0);
                    }
                    any_ok = true;
                    key_results.push(KeyTestResult { key_prefix, ok: true, error: None });
                } else {
                    let err_msg = format!("HTTP {}: {}", status, body.chars().take(80).collect::<String>());
                    key_results.push(KeyTestResult { key_prefix, ok: false, error: Some(err_msg) });
                }
            }
            Err(e) => {
                key_results.push(KeyTestResult {
                    key_prefix, ok: false,
                    error: Some(format!("连接失败: {}", e)),
                });
            }
        }
    }

    let ok_count = key_results.iter().filter(|r| r.ok).count();
    info!("test_provider_connection: {}/{} keys OK, {} models", ok_count, keys.len(), last_model_count);

    BaseResponse::ok(ConnectionTestResult {
        ok: any_ok,
        model_count: last_model_count,
        latency_ms: total_latency,
        error: if any_ok { None } else { Some("所有密钥均连接失败".into()) },
        key_results: if keys.len() > 1 { Some(key_results) } else {
            // For single key, still include result
            Some(key_results)
        },
    })
}

// ═══════════════════════════════════════════════════════
// Fetch Provider Models
// ═══════════════════════════════════════════════════════

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RemoteModelInfo {
    pub id: String,
    pub owned_by: Option<String>,
    pub created: Option<i64>,
}

/// Fetch the list of available models from a provider's OpenAI-compatible API.
/// GET {base_url}/models → parse `data` array.
#[tauri::command]
pub async fn fetch_provider_models(
    base_url: String,
    api_key: String,
) -> BaseResponse<Vec<RemoteModelInfo>> {
    let first_key = api_key.split(',')
        .map(|k| k.trim())
        .find(|k| !k.is_empty())
        .unwrap_or("");

    if first_key.is_empty() {
        return BaseResponse::err("请先输入 API 密钥");
    }

    let url = format!("{}/models", base_url.trim_end_matches('/'));
    let client = crate::core::llm_client::create_client()
        .map(|c| c)
        .unwrap_or_else(|_| reqwest::Client::new());

    match client.get(&url)
        .header("Authorization", format!("Bearer {}", first_key))
        .send()
        .await
    {
        Ok(resp) => {
            if !resp.status().is_success() {
                let status = resp.status().as_u16();
                return BaseResponse::err(format!("HTTP {}", status));
            }

            match resp.json::<serde_json::Value>().await {
                Ok(body) => {
                    let models: Vec<RemoteModelInfo> = body["data"]
                        .as_array()
                        .map(|arr| {
                            arr.iter().map(|m| RemoteModelInfo {
                                id: m["id"].as_str().unwrap_or("").to_string(),
                                owned_by: m["owned_by"].as_str().map(|s| s.to_string()),
                                created: m["created"].as_i64(),
                            }).filter(|m| !m.id.is_empty())
                            .collect()
                        })
                        .unwrap_or_default();

                    info!("fetch_provider_models: found {} models", models.len());
                    BaseResponse::ok(models)
                }
                Err(e) => BaseResponse::err(format!("JSON 解析失败: {}", e)),
            }
        }
        Err(e) => BaseResponse::err(format!("连接失败: {}", e)),
    }
}
