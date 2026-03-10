/// Chat session and message CRUD commands.
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use crate::core::db;
use crate::core::llm_client;
use crate::utils::response::BaseResponse;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ChatSession {
    pub id: String,
    pub title: String,
    pub provider: String,
    pub model: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ChatMessage {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub content: String,
    pub tool_calls: Option<String>,
    pub tool_call_id: Option<String>,
    pub model_used: Option<String>,
    pub tokens_used: Option<i64>,
    pub created_at: String,
}

/// Payload emitted to the frontend on each streaming chunk.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct StreamChunkPayload {
    pub content: String,
    pub done: bool,
}

#[tauri::command]
pub fn chat_create_session(title: String, provider: String, model: String) -> BaseResponse<ChatSession> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let session = ChatSession {
        id: id.clone(), title: title.clone(), provider: provider.clone(),
        model: model.clone(), created_at: now.clone(), updated_at: now.clone(),
    };

    match db::with_db(|conn| {
        conn.execute(
            "INSERT INTO chat_sessions (id, title, provider_id, model_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            rusqlite::params![id, title, provider, model, now, now],
        )?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(session),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn chat_list_sessions() -> BaseResponse<Vec<ChatSession>> {
    match db::with_db(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, title, provider_id, model_id, created_at, updated_at FROM chat_sessions ORDER BY updated_at DESC"
        )?;
        let sessions = stmt.query_map([], |row: &rusqlite::Row| {
            Ok(ChatSession {
                id: row.get(0)?,
                title: row.get(1)?,
                provider: row.get(2)?,
                model: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?.collect::<Result<Vec<_>, _>>()?;
        Ok(sessions)
    }) {
        Ok(data) => BaseResponse::ok(data),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn chat_update_session(
    session_id: String,
    title: Option<String>,
    provider_id: Option<String>,
    model_id: Option<String>,
) -> BaseResponse<ChatSession> {
    match db::with_db(|conn| {
        let current = conn.query_row(
            "SELECT id, title, provider_id, model_id, created_at, updated_at FROM chat_sessions WHERE id = ?1",
            rusqlite::params![session_id],
            |row: &rusqlite::Row| {
                Ok(ChatSession {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    provider: row.get(2)?,
                    model: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                })
            },
        )?;

        let now = chrono::Utc::now().to_rfc3339();
        let next_title = title.unwrap_or_else(|| current.title.clone());
        let next_provider = provider_id.unwrap_or_else(|| current.provider.clone());
        let next_model = model_id.unwrap_or_else(|| current.model.clone());

        conn.execute(
            "UPDATE chat_sessions SET title = ?1, provider_id = ?2, model_id = ?3, updated_at = ?4 WHERE id = ?5",
            rusqlite::params![next_title, next_provider, next_model, now, current.id],
        )?;

        Ok(ChatSession {
            id: current.id,
            title: next_title,
            provider: next_provider,
            model: next_model,
            created_at: current.created_at,
            updated_at: now,
        })
    }) {
        Ok(session) => BaseResponse::ok(session),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn chat_delete_session(session_id: String) -> BaseResponse<()> {
    match db::with_db(|conn| {
        conn.execute("DELETE FROM chat_messages WHERE session_id = ?1", rusqlite::params![session_id])?;
        conn.execute("DELETE FROM chat_sessions WHERE id = ?1", rusqlite::params![session_id])?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(()),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn chat_save_message(
    session_id: String, role: String, content: String,
    tool_calls: Option<String>, tool_call_id: Option<String>,
    model_used: Option<String>, tokens_used: Option<i64>,
) -> BaseResponse<ChatMessage> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let msg = ChatMessage {
        id: id.clone(), session_id: session_id.clone(), role: role.clone(),
        content: content.clone(), tool_calls: tool_calls.clone(),
        tool_call_id: tool_call_id.clone(), model_used: model_used.clone(),
        tokens_used, created_at: now.clone(),
    };

    match db::with_db(|conn| {
        conn.execute(
            "INSERT INTO chat_messages (id, session_id, role, content, tool_calls, tool_call_id, model_used, tokens_used, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            rusqlite::params![id, session_id, role, content, tool_calls, tool_call_id, model_used, tokens_used, now],
        )?;
        conn.execute("UPDATE chat_sessions SET updated_at = ?1 WHERE id = ?2", rusqlite::params![now, session_id])?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(msg),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn chat_get_messages(session_id: String) -> BaseResponse<Vec<ChatMessage>> {
    match db::with_db(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, session_id, role, content, tool_calls, tool_call_id, model_used, tokens_used, created_at FROM chat_messages WHERE session_id = ?1 ORDER BY created_at ASC"
        )?;
        let msgs = stmt.query_map(rusqlite::params![session_id], |row: &rusqlite::Row| {
            Ok(ChatMessage {
                id: row.get(0)?,
                session_id: row.get(1)?,
                role: row.get(2)?,
                content: row.get(3)?,
                tool_calls: row.get(4)?,
                tool_call_id: row.get(5)?,
                model_used: row.get(6)?,
                tokens_used: row.get(7)?,
                created_at: row.get(8)?,
            })
        })?.collect::<Result<Vec<_>, _>>()?;
        Ok(msgs)
    }) {
        Ok(data) => BaseResponse::ok(data),
        Err(e) => BaseResponse::err(e),
    }
}

/// Streaming chat request — the core command that:
/// 1. Loads conversation history from SQLite
/// 2. Calls LiteLLM/OpenAI-compatible endpoint with streaming
/// 3. Emits `chat-stream-chunk` events to the frontend in real-time
/// 4. Saves the complete response to DB when done
///
/// The frontend calls this via `ipcInvoke('chat_stream_request', {...})`.
/// It should also already be listening on `ipcStream('chat-stream-chunk', ...)`.
#[tauri::command]
pub async fn chat_stream_request(
    app: AppHandle,
    session_id: String,
    content: String,
    web_search: Option<bool>,
    deep_thinking: Option<bool>,
) -> BaseResponse<()> {
    use tracing::{error, info, warn};

    info!(
        "chat_stream_request: session={}, content_len={}, web_search={:?}, deep_thinking={:?}",
        session_id, content.len(), web_search, deep_thinking
    );

    // 1. Load existing messages for context
    let history = match db::with_db(|conn| {
        let mut stmt = conn.prepare(
            "SELECT role, content FROM chat_messages WHERE session_id = ?1 ORDER BY created_at ASC LIMIT 50"
        )?;
        let items = stmt.query_map(rusqlite::params![session_id], |row: &rusqlite::Row| {
            Ok(llm_client::ChatHistoryItem {
                role: row.get(0)?,
                content: row.get(1)?,
            })
        })?.collect::<Result<Vec<_>, _>>()?;
        Ok(items)
    }) {
        Ok(items) => items,
        Err(e) => {
            error!("Failed to load chat history: {}", e);
            Vec::new()
        }
    };

    // 2. Build the messages list (system + history + new user message)
    let mut messages = Vec::new();

    // System prompt
    messages.push(llm_client::ChatHistoryItem {
        role: "system".to_string(),
        content: "你是 ASchenmo Academic 的学术研究助手。你擅长帮助用户进行文献综述、数据分析、论文写作和学术问答。请用简洁准确的语言回答，必要时使用 Markdown 格式。".to_string(),
    });

    // Existing conversation history
    messages.extend(history);

    // Current user message
    messages.push(llm_client::ChatHistoryItem {
        role: "user".to_string(),
        content: content.clone(),
    });

    // 3. Get session-bound provider/model to keep request model consistent with the active session
    let (session_provider_id, session_model_id) = match db::with_db(|conn| {
        conn.query_row(
            "SELECT provider_id, model_id FROM chat_sessions WHERE id = ?1",
            rusqlite::params![session_id.clone()],
            |row: &rusqlite::Row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            },
        )
    }) {
        Ok(v) => v,
        Err(e) => {
            warn!("Failed to load session provider/model: {}", e);
            (String::new(), String::new())
        }
    };

    // 4. Get LLM config (from settings DB or env vars), preferring session binding
    let provider_hint = if session_provider_id.is_empty() { None } else { Some(session_provider_id.as_str()) };
    let model_hint = if session_model_id.is_empty() { None } else { Some(session_model_id.as_str()) };
    let (base_url, api_key, model) = get_llm_config_from_settings(provider_hint, model_hint);

    // 5. Spawn async task for streaming (non-blocking)
    let session_id_clone = session_id.clone();
    let app_clone = app.clone();

    tokio::spawn(async move {
        let mut full_response = String::new();
        let app_emit = app_clone.clone();
        let session_for_save = session_id_clone.clone();
        let model_for_save = model.clone();

        let result = llm_client::litellm_stream_chat(
            &base_url,
            &api_key,
            &model,
            messages,
            |chunk_text, is_done| {
                full_response.push_str(&chunk_text);

                let payload = StreamChunkPayload {
                    content: chunk_text,
                    done: is_done,
                };

                if is_done {
                    // Save complete response to DB FIRST
                    let resp_to_save = full_response.clone();
                    let sid = session_for_save.clone();
                    let model_name = model_for_save.clone();
                    let _ = db::with_db(|conn| {
                        let id = uuid::Uuid::new_v4().to_string();
                        let now = chrono::Utc::now().to_rfc3339();
                        conn.execute(
                            "INSERT INTO chat_messages (id, session_id, role, content, model_used, tokens_used, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                            rusqlite::params![id, sid, "assistant", resp_to_save, model_name, Option::<i64>::None, now],
                        )?;
                        conn.execute("UPDATE chat_sessions SET updated_at = ?1 WHERE id = ?2", rusqlite::params![now, sid])?;
                        Ok(())
                    });
                    info!("Saved assistant response ({} chars) to session {}", full_response.len(), sid);
                }

                if let Err(e) = app_emit.emit("chat-stream-chunk", &payload) {
                    error!("Failed to emit chat-stream-chunk: {}", e);
                }

            },
        ).await;

        if let Err(e) = result {
            error!("LLM streaming failed: {}", e);
            let error_msg = format!("\n\n⚠️ LLM 请求失败: {}", e);
            
            // Save error to DB
            let sid = session_for_save.clone();
            let model_name = model_for_save.clone();
            let _ = db::with_db(|conn| {
                let id = uuid::Uuid::new_v4().to_string();
                let now = chrono::Utc::now().to_rfc3339();
                conn.execute(
                    "INSERT INTO chat_messages (id, session_id, role, content, model_used, tokens_used, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    rusqlite::params![id, sid, "assistant", error_msg.clone(), model_name, Option::<i64>::None, now],
                )?;
                conn.execute("UPDATE chat_sessions SET updated_at = ?1 WHERE id = ?2", rusqlite::params![now, sid])?;
                Ok(())
            });

            // Emit error as final chunk
            let _ = app_clone.emit("chat-stream-chunk", &StreamChunkPayload {
                content: error_msg,
                done: true,
            });
        }
    });

    BaseResponse::ok(())
}

/// Read LLM config from settings DB, falling back to env vars.
/// The frontend saves settings as JSON with a `providers` array:
/// ```json
/// { "providers": [{ "enabled": true, "baseUrl": "...", "apiKey": "...", "models": ["..."] }], ... }
/// ```
fn get_llm_config_from_settings(preferred_provider_id: Option<&str>, preferred_model_id_hint: Option<&str>) -> (String, String, String) {
    if let Ok(settings_json) = db::with_db(|conn| {
        let mut stmt = conn.prepare("SELECT value FROM app_settings WHERE key = 'settings'")?;
        let val: String = stmt.query_row([], |row| row.get(0))?;
        Ok(val)
    }) {
        if let Ok(settings) = serde_json::from_str::<serde_json::Value>(&settings_json) {
            let default_model_id = settings["defaultModels"]["chat"].as_str().unwrap_or("");
            let preferred_model_id = preferred_model_id_hint.filter(|m| !m.is_empty()).unwrap_or(default_model_id);
            let preferred_provider_id = preferred_provider_id.unwrap_or("");

            let choose_provider = |p: &serde_json::Value, model_id: &str, allow_fallback_model: bool| -> Option<(String, String, String)> {
                let enabled = p["enabled"].as_bool().unwrap_or(false);
                if !enabled {
                    return None;
                }

                let base_url = p["baseUrl"].as_str().unwrap_or("");
                let api_key_str = p["apiKey"].as_str().unwrap_or("");
                if base_url.is_empty() || api_key_str.is_empty() {
                    return None;
                }

                let models = p["models"].as_array();
                let selected_model = if model_id.is_empty() {
                    models.and_then(|ms| ms.first()).and_then(|m| m["id"].as_str()).unwrap_or("deepseek-chat").to_string()
                } else {
                    let matched = models.and_then(|ms| ms.iter().find(|m| m["id"].as_str() == Some(model_id)))
                        .and_then(|m| m["id"].as_str())
                        .map(|m| m.to_string());
                    if let Some(m) = matched {
                        m
                    } else if allow_fallback_model {
                        models.and_then(|ms| ms.first()).and_then(|m| m["id"].as_str()).unwrap_or("deepseek-chat").to_string()
                    } else {
                        return None;
                    }
                };

                let keys: Vec<&str> = api_key_str.split(',')
                    .map(|k| k.trim())
                    .filter(|k| !k.is_empty())
                    .collect();
                let api_key = if keys.is_empty() {
                    api_key_str.to_string()
                } else {
                    let idx = (chrono::Utc::now().timestamp_subsec_nanos() as usize) % keys.len();
                    keys[idx].to_string()
                };

                Some((base_url.to_string(), api_key, selected_model))
            };
            
            // Try providers array (frontend format)
            if let Some(providers) = settings["providers"].as_array() {
                // 1. Session-bound provider first (if provided), fallback to its first enabled model if needed
                if !preferred_provider_id.is_empty() {
                    if let Some(provider) = providers.iter().find(|p| p["id"].as_str() == Some(preferred_provider_id)) {
                        if let Some(cfg) = choose_provider(provider, preferred_model_id, true) {
                            return cfg;
                        }
                    }
                }

                // 2. Find any provider that contains preferred model exactly
                if !preferred_model_id.is_empty() {
                    for p in providers {
                        if let Some(cfg) = choose_provider(p, preferred_model_id, false) {
                            return cfg;
                        }
                    }
                }

                // 3. Last fallback: first available enabled provider/model
                for p in providers {
                    if let Some(cfg) = choose_provider(p, "", true) {
                        return cfg;
                    }
                }
            }

            // Fallback: flat keys (legacy format)
            let base_url = settings["llm_base_url"].as_str().unwrap_or("");
            let api_key = settings["llm_api_key"].as_str().unwrap_or("");
            let model = settings["default_model"].as_str().unwrap_or("deepseek-chat");
            if !base_url.is_empty() && !api_key.is_empty() {
                return (base_url.to_string(), api_key.to_string(), model.to_string());
            }
        }
    }

    // Fall back to env vars / defaults
    llm_client::get_default_llm_config()
}
