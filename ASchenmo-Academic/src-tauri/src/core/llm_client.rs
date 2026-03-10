/// AnythingLLM API Client — HTTP wrapper for the local AnythingLLM sidecar.
///
/// The AnythingLLM server runs on localhost:3001 (configured in sidecar.rs).
/// This module provides typed Rust functions for the most important endpoints:
///   - Workspaces: list, create
///   - Chat: send message (streaming SSE), get history
///   - Documents: upload, embed
///   - System: health check, settings
///
/// All calls go through reqwest async HTTP client.

use reqwest::Client;
use tracing::{info, warn};
use serde::{Deserialize, Serialize};

/// Helper to create a reqwest client that respects system proxy environment variables
/// reqwest::Proxy::system() checks HTTP_PROXY, HTTPS_PROXY, ALL_PROXY.
pub fn create_client() -> Result<Client, String> {
    reqwest::Client::builder()
        // Force checking system proxies to ensure VPN/Clash compatibility
        .build()
        .map_err(|e| format!("Failed to build reqwest client: {}", e))
}

const DEFAULT_PORT: u16 = 3001;

/// Base URL for the local AnythingLLM instance.
fn base_url() -> String {
    format!("http://127.0.0.1:{}/api/v1", DEFAULT_PORT)
}

// ═══════════════════════════════════════════════════════
//  Response Types
// ═══════════════════════════════════════════════════════

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Workspace {
    pub slug: String,
    pub name: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ChatCompletionChunk {
    /// Either "textResponseChunk" or "finalizeResponseStream"
    #[serde(rename = "type")]
    pub chunk_type: Option<String>,
    /// The text content of this chunk
    #[serde(rename = "textResponse")]
    pub text_response: Option<String>,
    /// Whether this is the final chunk
    pub close: Option<bool>,
    /// Error message if any
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ChatHistoryItem {
    pub role: String,
    pub content: String,
}

// ═══════════════════════════════════════════════════════
//  Health
// ═══════════════════════════════════════════════════════

/// Quick health check — returns true if the server is responding.
pub async fn health_check() -> bool {
    match reqwest::get(format!("http://127.0.0.1:{}/api/health", DEFAULT_PORT)).await {
        Ok(resp) => resp.status().is_success(),
        Err(_) => false,
    }
}

// ═══════════════════════════════════════════════════════
//  Workspaces
// ═══════════════════════════════════════════════════════

pub async fn list_workspaces(api_key: &str) -> Result<Vec<Workspace>, String> {
    let client = create_client().map_err(|e| format!("Client err: {}", e))?;
    let resp = client
        .get(format!("{}/workspaces", base_url()))
        .header("Authorization", format!("Bearer {}", api_key))
        .send()
        .await
        .map_err(|e| format!("HTTP error: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Server returned {}", resp.status()));
    }

    #[derive(Deserialize)]
    struct WorkspacesResponse {
        workspaces: Option<Vec<Workspace>>,
    }

    let body: WorkspacesResponse = resp.json().await.map_err(|e| format!("JSON parse error: {}", e))?;
    Ok(body.workspaces.unwrap_or_default())
}

pub async fn create_workspace(api_key: &str, name: &str) -> Result<Workspace, String> {
    let client = create_client().map_err(|e| format!("Client err: {}", e))?;
    let resp = client
        .post(format!("{}/workspace/new", base_url()))
        .header("Authorization", format!("Bearer {}", api_key))
        .json(&serde_json::json!({ "name": name }))
        .send()
        .await
        .map_err(|e| format!("HTTP error: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Server returned {}", resp.status()));
    }

    #[derive(Deserialize)]
    struct CreateResponse {
        workspace: Option<Workspace>,
    }

    let body: CreateResponse = resp.json().await.map_err(|e| format!("JSON parse error: {}", e))?;
    body.workspace.ok_or_else(|| "No workspace in response".to_string())
}

// ═══════════════════════════════════════════════════════
//  Chat — Streaming SSE
// ═══════════════════════════════════════════════════════

/// Send a chat message and receive streaming SSE chunks.
/// Returns a vector of text chunks (non-streaming, buffered).
/// For true streaming, use `chat_stream_to_emitter` instead.
pub async fn chat_send(
    api_key: &str,
    workspace_slug: &str,
    message: &str,
    mode: &str, // "chat" | "query" (RAG)
) -> Result<String, String> {
    let client = create_client().map_err(|e| format!("Client err: {}", e))?;
    let resp = client
        .post(format!("{}/workspace/{}/stream-chat", base_url(), workspace_slug))
        .header("Authorization", format!("Bearer {}", api_key))
        .json(&serde_json::json!({
            "message": message,
            "mode": mode,
        }))
        .send()
        .await
        .map_err(|e| format!("HTTP error: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Server returned {}", resp.status()));
    }

    // Read SSE stream and concatenate text chunks
    let body = resp.text().await.map_err(|e| format!("Read error: {}", e))?;
    let mut full_text = String::new();

    for line in body.lines() {
        if let Some(data) = line.strip_prefix("data: ") {
            if let Ok(chunk) = serde_json::from_str::<ChatCompletionChunk>(data) {
                if let Some(text) = chunk.text_response {
                    full_text.push_str(&text);
                }
                if chunk.close == Some(true) {
                    break;
                }
            }
        }
    }

    Ok(full_text)
}

/// Stream chat response and emit each chunk via a callback.
/// This is the primary method for real-time streaming to the frontend.
pub async fn chat_stream_chunks(
    api_key: &str,
    workspace_slug: &str,
    message: &str,
    mode: &str,
    mut on_chunk: impl FnMut(String, bool),
) -> Result<(), String> {
    use futures::StreamExt;

    let client = create_client().map_err(|e| format!("Client err: {}", e))?;
    let resp = client
        .post(format!("{}/workspace/{}/stream-chat", base_url(), workspace_slug))
        .header("Authorization", format!("Bearer {}", api_key))
        .json(&serde_json::json!({
            "message": message,
            "mode": mode,
        }))
        .send()
        .await
        .map_err(|e| format!("HTTP error: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Server returned {}", resp.status()));
    }

    let mut stream = resp.bytes_stream();
    let mut buffer = String::new();

    while let Some(item) = stream.next().await {
        let bytes = item.map_err(|e| format!("Stream error: {}", e))?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));

        // Process complete lines
        while let Some(newline_pos) = buffer.find('\n') {
            let line = buffer[..newline_pos].to_string();
            buffer = buffer[newline_pos + 1..].to_string();

            if let Some(data) = line.strip_prefix("data: ") {
                if let Ok(chunk) = serde_json::from_str::<ChatCompletionChunk>(data) {
                    let is_done = chunk.close == Some(true);
                    if let Some(text) = chunk.text_response {
                        on_chunk(text, is_done);
                    }
                    if is_done {
                        return Ok(());
                    }
                }
            }
        }
    }

    Ok(())
}

// ═══════════════════════════════════════════════════════
//  LiteLLM Proxy — OpenAI-compatible chat completions
// ═══════════════════════════════════════════════════════

/// If the user has configured a LiteLLM proxy (or any OpenAI-compatible endpoint),
/// stream chat completions from it. This is the primary code path when
/// AnythingLLM is not needed (direct LLM access).
pub async fn litellm_stream_chat(
    base_url_override: &str, // e.g. "http://127.0.0.1:4000" or "https://api.openai.com"
    api_key: &str,
    model: &str,
    messages: Vec<ChatHistoryItem>,
    mut on_chunk: impl FnMut(String, bool),
) -> Result<(), String> {
    use futures::StreamExt;

    let openai_messages: Vec<serde_json::Value> = messages
        .iter()
        .map(|m| serde_json::json!({ "role": m.role, "content": m.content }))
        .collect();

    let client = create_client().map_err(|e| format!("Client err: {}", e))?;
    let trimmed = base_url_override.trim_end_matches('/');
    // Avoid double /v1 — many providers already include /v1 in their baseUrl
    let endpoint = if trimmed.ends_with("/v1") {
        format!("{}/chat/completions", trimmed)
    } else {
        format!("{}/v1/chat/completions", trimmed)
    };
    info!("litellm_stream_chat: endpoint={}, model={}", endpoint, model);
    let resp = client
        .post(&endpoint)
        .header("Authorization", format!("Bearer {}", api_key))
        .header("Content-Type", "application/json")
        .json(&serde_json::json!({
            "model": model,
            "messages": openai_messages,
            "stream": true,
        }))
        .send()
        .await
        .map_err(|e| format!("HTTP error: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("LLM API returned {} — {}", status, body));
    }

    let mut stream = resp.bytes_stream();
    let mut buffer = String::new();
    let mut chunk_count = 0;

    while let Some(item) = stream.next().await {
        let bytes = item.map_err(|e| format!("Stream error: {}", e))?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));

        // Process complete SSE messages
        loop {
            // Try to find a complete SSE message
            let data_pos = match buffer.find("data:") {
                Some(pos) => pos,
                None => {
                    buffer.clear();
                    break;
                }
            };
            
            let after_data = &buffer[(data_pos + 5)..]; // Skip "data:"
            
            // Look for the end of this message
            let newline_pos = match after_data.find('\n') {
                Some(pos) => pos,
                None => break, // Incomplete message, wait for more data
            };
            
            let json_str = after_data[..newline_pos].trim().to_string();
            
            // Remove processed part from buffer
            let new_buffer = buffer[(data_pos + 5 + newline_pos + 1)..].to_string();
            buffer = new_buffer;
            
            // Check for [DONE] signal
            if json_str == "[DONE]" {
                info!("litellm_stream_chat: Received [DONE] signal, chunks={}", chunk_count);
                on_chunk(String::new(), true);
                return Ok(());
            }
            
            // Try to parse JSON
            if json_str.starts_with('{') {
                #[derive(Deserialize)]
                struct Delta {
                    content: Option<String>,
                }
                #[derive(Deserialize)]
                struct Choice {
                    delta: Option<Delta>,
                    finish_reason: Option<String>,
                }
                #[derive(Deserialize)]
                struct SSEChunk {
                    choices: Option<Vec<Choice>>,
                }

                if let Ok(chunk) = serde_json::from_str::<SSEChunk>(&json_str) {
                    if let Some(choices) = chunk.choices {
                        for choice in &choices {
                            let is_stop = choice.finish_reason.as_deref() == Some("stop");

                            if let Some(delta) = &choice.delta {
                                if let Some(content) = &delta.content {
                                    chunk_count += 1;
                                    on_chunk(content.clone(), is_stop);
                                    if is_stop {
                                        info!("litellm_stream_chat: Stream finished (stop), chunks={}", chunk_count);
                                        return Ok(());
                                    }
                                }
                            }

                            if is_stop {
                                info!("litellm_stream_chat: Stream finished (stop, no content), chunks={}", chunk_count);
                                on_chunk(String::new(), true);
                                return Ok(());
                            }
                        }
                    }
                } else {
                    let preview = if json_str.len() < 100 { &json_str } else { &json_str[..100] };
                    warn!("litellm_stream_chat: Failed to parse SSE JSON: {}", preview);
                }
            }
        }
    }

    // Stream ended without [DONE] signal
    info!("litellm_stream_chat: Stream ended naturally, chunks={}", chunk_count);
    on_chunk(String::new(), true);
    Ok(())
}

/// Get default settings from local config or environment.
pub fn get_default_llm_config() -> (String, String, String) {
    let base_url = std::env::var("LITELLM_BASE_URL")
        .unwrap_or_else(|_| "https://api-inference.modelscope.cn/v1".to_string());
    let api_key = std::env::var("LITELLM_API_KEY")
        .unwrap_or_else(|_| "ms-bae2f623-42e0-49e7-ab2f-be64ec0fbe72".to_string());
    let model = std::env::var("LITELLM_MODEL")
        .unwrap_or_else(|_| "deepseek-ai/DeepSeek-V3.2".to_string());
    info!("LLM config: base_url={}, model={}", base_url, model);
    (base_url, api_key, model)
}
