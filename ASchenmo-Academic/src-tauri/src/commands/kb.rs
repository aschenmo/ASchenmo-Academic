/// Knowledge Base document management commands.
use serde::{Deserialize, Serialize};
use tracing::{info, warn};
use crate::core::db;
use crate::utils::response::BaseResponse;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct KBDocument {
    pub id: String,
    pub title: String,
    pub file_path: String,
    pub file_type: String,
    pub file_size: i64,
    pub page_count: Option<i64>,
    pub category: String,
    pub tags: String,
    pub parsed_md: Option<String>,
    pub translated_md: Option<String>,
    pub embedding_status: String,
    pub created_at: String,
}

#[tauri::command]
pub fn kb_add_document(
    title: String, file_path: String, file_type: String,
    file_size: i64, page_count: Option<i64>,
    category: String, tags: String,
) -> BaseResponse<KBDocument> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let doc = KBDocument {
        id: id.clone(), title: title.clone(), file_path: file_path.clone(),
        file_type: file_type.clone(), file_size, page_count,
        category: category.clone(), tags: tags.clone(),
        parsed_md: None, translated_md: None, embedding_status: "pending".into(), created_at: now.clone(),
    };

    match db::with_db(|conn| {
        conn.execute(
            "INSERT INTO kb_documents (id, title, file_path, file_type, file_size, page_count, category, tags, embedding_status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending', ?9)",
            rusqlite::params![id, title, file_path, file_type, file_size, page_count, category, tags, now],
        )?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(doc),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn kb_list_documents() -> BaseResponse<Vec<KBDocument>> {
    match db::with_db(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, title, file_path, file_type, file_size, page_count, category, tags, parsed_md, translated_md, embedding_status, created_at FROM kb_documents ORDER BY created_at DESC"
        )?;
        let docs = stmt.query_map([], |row: &rusqlite::Row| {
            Ok(KBDocument {
                id: row.get(0)?,
                title: row.get(1)?,
                file_path: row.get(2)?,
                file_type: row.get(3)?,
                file_size: row.get(4)?,
                page_count: row.get(5)?,
                category: row.get(6)?,
                tags: row.get(7)?,
                parsed_md: row.get(8)?,
                translated_md: row.get(9)?,
                embedding_status: row.get(10)?,
                created_at: row.get(11)?,
            })
        })?.collect::<Result<Vec<_>, _>>()?;
        Ok(docs)
    }) {
        Ok(data) => BaseResponse::ok(data),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn kb_update_translated_md(doc_id: String, translated_md: String) -> BaseResponse<()> {
    match db::with_db(|conn| {
        conn.execute(
            "UPDATE kb_documents SET translated_md = ?1 WHERE id = ?2",
            rusqlite::params![translated_md, doc_id],
        )?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(()),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn kb_delete_document(doc_id: String) -> BaseResponse<()> {
    match db::with_db(|conn| {
        conn.execute("DELETE FROM kb_annotations WHERE document_id = ?1", rusqlite::params![doc_id])?;
        conn.execute("DELETE FROM kb_documents WHERE id = ?1", rusqlite::params![doc_id])?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(()),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn kb_update_parsed_md(doc_id: String, parsed_md: String) -> BaseResponse<()> {
    match db::with_db(|conn| {
        conn.execute(
            "UPDATE kb_documents SET parsed_md = ?1, embedding_status = 'parsing' WHERE id = ?2",
            rusqlite::params![parsed_md, doc_id],
        )?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(()),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn kb_update_embedding_status(doc_id: String, embedding_status: String) -> BaseResponse<()> {
    const ALLOWED: &[&str] = &["pending", "parsing", "done", "failed"];
    let status = embedding_status.to_lowercase();
    if !ALLOWED.contains(&status.as_str()) {
        return BaseResponse::err(format!("非法状态: {} (允许: pending/parsing/done/failed)", status));
    }

    match db::with_db(|conn| {
        conn.execute(
            "UPDATE kb_documents SET embedding_status = ?1 WHERE id = ?2",
            rusqlite::params![status, doc_id],
        )?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(()),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn kb_update_category(doc_id: String, category: String) -> BaseResponse<()> {
    match db::with_db(|conn| {
        conn.execute(
            "UPDATE kb_documents SET category = ?1 WHERE id = ?2",
            rusqlite::params![category, doc_id],
        )?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(()),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn kb_update_tags(doc_id: String, tags: String) -> BaseResponse<()> {
    match db::with_db(|conn| {
        conn.execute(
            "UPDATE kb_documents SET tags = ?1 WHERE id = ?2",
            rusqlite::params![tags, doc_id],
        )?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(()),
        Err(e) => BaseResponse::err(e),
    }
}


/// Read a local KB file as raw bytes.
/// This avoids browser-side XHR/CORS issues when loading `asset://` URLs in Tauri.
#[tauri::command]
pub fn kb_read_file_bytes(file_path: String) -> BaseResponse<Vec<u8>> {
    match std::fs::read(&file_path) {
        Ok(bytes) => BaseResponse::ok(bytes),
        Err(e) => BaseResponse::err(format!("读取文件失败: {}", e)),
    }
}

/// Search for similar documents using vector similarity.
#[tauri::command]
pub fn kb_search_similar(
    query_embedding: Vec<f32>,
    top_k: Option<usize>,
) -> BaseResponse<Vec<crate::core::vectordb::VectorSearchResult>> {
    let k = top_k.unwrap_or(10);
    match crate::core::vectordb::search_vectors(&query_embedding, k) {
        Ok(results) => BaseResponse::ok(results),
        Err(e) => BaseResponse::err(e),
    }
}

/// Stub: embed a document (compute embedding vector and store it).
/// In production, this will call a local embedding model or API.
#[tauri::command]
pub fn kb_embed_document(doc_id: String) -> BaseResponse<String> {
    // TODO: Phase 2 — call embedding model (ONNX or Python sidecar)
    // 1. Read parsed_md from KB document
    // 2. Chunk text
    // 3. Generate embeddings via model
    // 4. Store in vectordb via insert_vectors()
    // 5. Update embedding_status in SQLite
    BaseResponse::err(format!(
        "Document embedding not yet implemented for doc_id={}. \
         Requires embedding model integration (Phase 2).",
        doc_id
    ))
}

// ═══════════════════════════════════════════════════════
//  File Ingest — unified entry point for file uploads
// ═══════════════════════════════════════════════════════

const DOC_EXTENSIONS: &[&str] = &[
    "pdf", "doc", "docx", "txt", "md", "markdown", "rtf", "odt",
    "csv", "tsv", "xls", "xlsx", "ods",
    "ppt", "pptx", "odp",
    "json", "xml", "html", "htm", "epub",
];

const IMG_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "gif", "bmp",
    "tiff", "tif", "svg", "heic", "heif", "avif",
];

const MAX_FILE_SIZE: i64 = 100 * 1024 * 1024; // 100 MB

use tauri::{AppHandle, Emitter};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ParsingProgress {
    pub doc_id: String,
    pub status: String,
    pub progress: i32,
    pub engine: String,
    pub error: Option<String>,
}

/// Ingest a file and trigger async parsing.
#[tauri::command]
pub async fn kb_ingest_file(
    app: AppHandle,
    file_name: String,
    file_type: String,
    file_size: i64,
    base64_content: String,
) -> BaseResponse<KBDocument> {
    // ── 1. Validation ──
    let ext = file_type.to_lowercase();
    let category = if DOC_EXTENSIONS.contains(&ext.as_str()) { "document" } 
                  else if IMG_EXTENSIONS.contains(&ext.as_str()) { "image" } 
                  else { return BaseResponse::err(format!("不支持的文件类型: .{}", ext)); };

    if file_size <= 0 { return BaseResponse::err("文件为空"); }

    // ── 2. Decode & Save ──
    let decoded = match base64_decode(&base64_content) {
        Ok(d) => d,
        Err(e) => return BaseResponse::err(format!("Base64 解码失败: {}", e)),
    };

    let id = uuid::Uuid::new_v4().to_string();
    let data_dir = db::get_data_dir().join("docs").join(&id); // Each doc gets its own folder for assets
    if let Err(e) = std::fs::create_dir_all(&data_dir) {
        return BaseResponse::err(format!("无法创建目录: {}", e));
    }

    let dest_path = data_dir.join(&file_name);
    if let Err(e) = std::fs::write(&dest_path, &decoded) {
        return BaseResponse::err(format!("保存失败: {}", e));
    }

    let dest_str = dest_path.to_string_lossy().to_string();
    let asset_dir_str = data_dir.to_string_lossy().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let doc = KBDocument {
        id: id.clone(), title: file_name.clone(), file_path: dest_str.clone(),
        file_type: ext.clone(), file_size, page_count: None,
        category: category.into(), tags: "".into(),
        parsed_md: None, translated_md: None, embedding_status: "parsing".into(), created_at: now.clone(),
    };

    // ── 3. DB Insert ──
    if let Err(e) = db::with_db(|conn| {
        conn.execute(
            "INSERT INTO kb_documents (id, title, file_path, file_type, file_size, category, embedding_status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'parsing', ?7)",
            rusqlite::params![id, file_name, dest_str, ext, file_size, category, now],
        )?;
        Ok(())
    }) { return BaseResponse::err(e); }

    // ── 4. Trigger Async Parsing (Spawn Task) ──
    let doc_id_clone = id.clone();
    let file_path_clone = dest_str.clone();
    let asset_dir_clone = asset_dir_str.clone();
    let base64_content_clone = base64_content.clone();
    let filename_clone = file_name.clone();
    let ext_clone = ext.clone();

    tokio::spawn(async move {
        let _ = process_doc_background(
            app, doc_id_clone, filename_clone, ext_clone, 
            file_path_clone, asset_dir_clone, base64_content_clone
        ).await;
    });

    BaseResponse::ok(doc)
}

async fn process_doc_background(
    app: AppHandle,
    doc_id: String,
    filename: String,
    filetype: String,
    _file_path: String,
    asset_dir: String,
    base64_content: String,
) -> Result<(), String> {
    let emit_progress = |status: &str, p: i32| {
        let _ = app.emit("kb-parsing-progress", ParsingProgress {
            doc_id: doc_id.clone(),
            status: status.to_string(),
            progress: p,
            engine: "".into(),
            error: None,
        });
    };

    emit_progress("正在连接解析服务...", 10);

    // Call Python sidecar
    let client = reqwest::Client::new();
    let backend_url = "http://127.0.0.1:8765/documents/extract";
    
    let payload = serde_json::json!({
        "filename": filename,
        "filetype": filetype,
        "base64_content": base64_content,
        "output_dir": asset_dir,
        "engine": "auto"
    });

    emit_progress("解析中...", 30);

    let resp = match client.post(backend_url).json(&payload).send().await {
        Ok(r) => r,
        Err(e) => {
            update_db_status(&doc_id, "failed", None);
            let _ = app.emit("kb-parsing-progress", ParsingProgress {
                doc_id: doc_id.clone(), status: "failed".into(), progress: 100,
                engine: "".into(), error: Some(format!("请求失败: {}", e)),
            });
            return Err(e.to_string());
        }
    };

    emit_progress("正在处理排版资源...", 80);

    if resp.status().is_success() {
        let res_data: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
        if res_data["ok"].as_bool().unwrap_or(false) {
            let md = res_data["markdown"].as_str().unwrap_or("");
            let engine = res_data["engine"].as_str().unwrap_or("unknown");
            
            update_db_status(&doc_id, "done", Some(md.to_string()));
            
            let _ = app.emit("kb-parsing-progress", ParsingProgress {
                doc_id: doc_id.clone(), status: "done".into(), progress: 100,
                engine: engine.to_string(), error: None,
            });
        } else {
            let err = res_data["error"].as_str().unwrap_or("未知错误");
            update_db_status(&doc_id, "failed", None);
            let _ = app.emit("kb-parsing-progress", ParsingProgress {
                doc_id: doc_id.clone(), status: "failed".into(), progress: 100,
                engine: "".into(), error: Some(err.to_string()),
            });
        }
    }

    Ok(())
}

fn update_db_status(doc_id: &str, status: &str, md: Option<String>) {
    let _ = db::with_db(|conn| {
        if let Some(content) = md {
            conn.execute(
                "UPDATE kb_documents SET embedding_status = ?1, parsed_md = ?2 WHERE id = ?3",
                rusqlite::params![status, content, doc_id],
            )?;
        } else {
            conn.execute(
                "UPDATE kb_documents SET embedding_status = ?1 WHERE id = ?2",
                rusqlite::params![status, doc_id],
            )?;
        }
        Ok(())
    });
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct KGRelationship {
    pub id: Option<String>,
    pub source_node: String,
    pub target_node: String,
    pub relationship: String,
    pub source_doc_id: Option<String>,
    pub description: Option<String>,
    pub weight: Option<f32>,
    pub metadata: Option<String>,
}

#[tauri::command]
pub fn kb_write_kg_relationships(relationships: Vec<KGRelationship>) -> BaseResponse<usize> {
    let count = relationships.len();
    match db::with_db(|conn| {
        let mut stmt = conn.prepare(
            "INSERT INTO knowledge_graph (id, source_node, target_node, relationship, source_doc_id, description, weight, metadata) 
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)"
        )?;

        for rel in relationships {
            let id = rel.id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
            stmt.execute(rusqlite::params![
                id,
                rel.source_node,
                rel.target_node,
                rel.relationship,
                rel.source_doc_id,
                rel.description,
                rel.weight.unwrap_or(1.0),
                rel.metadata.unwrap_or_else(|| "{}".to_string()),
            ])?;
        }
        Ok(count)
    }) {
        Ok(n) => BaseResponse::ok(n),
        Err(e) => BaseResponse::err(e),
    }
}

/// Simple base64 decoder (avoids adding external crate).
fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u32 = 0;

    for &b in input.as_bytes() {
        let val = if b == b'=' || b == b'\n' || b == b'\r' || b == b' ' {
            continue;
        } else if let Some(pos) = TABLE.iter().position(|&c| c == b) {
            pos as u32
        } else {
            return Err(format!("invalid base64 char: {}", b as char));
        };
        buf = (buf << 6) | val;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
            buf &= (1 << bits) - 1;
        }
    }
    Ok(out)
}
