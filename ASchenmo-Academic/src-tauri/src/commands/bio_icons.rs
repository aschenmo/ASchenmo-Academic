use serde::{Deserialize, Serialize};
use std::path::Path;
use walkdir::WalkDir;
use crate::core::db;
use crate::utils::response::BaseResponse;
use tracing::{info, error};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BioIcon {
    pub uuid: String,
    pub name: String,
    pub category: String,
    pub file_path: String,
    pub tags: String,
}

const BIO_ICONS_ROOT: &str = "/home/chenmo/桌面/ASchenmo Academic/bioicons-main/static/icons";

#[tauri::command]
pub async fn bio_icons_index() -> BaseResponse<usize> {
    let root = Path::new(BIO_ICONS_ROOT);
    if !root.exists() {
        return BaseResponse::err(format!("Bioicons root directory not found: {}", BIO_ICONS_ROOT));
    }

    info!("[BioIcons] Starting indexing from: {:?}", root);

    let mut icons = Vec::new();
    for entry in WalkDir::new(root).into_iter().filter_map(|e| e.ok()) {
        let path = entry.path();
        if path.is_file() && path.extension().and_then(|s| s.to_str()) == Some("svg") {
            // Path: .../icons/<category>/<name>.svg
            let category = path.parent()
                .and_then(|p| p.file_name())
                .and_then(|s| s.to_str())
                .unwrap_or("Uncategorized")
                .to_string();
            
            let name = path.file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("Unknown")
                .to_string();

            icons.push(BioIcon {
                uuid: uuid::Uuid::new_v4().to_string(),
                name,
                category,
                file_path: path.to_string_lossy().to_string(),
                tags: String::new(), // Initial empty tags
            });
        }
    }

    let count = icons.len();
    info!("[BioIcons] Found {} icons. Updating database...", count);

    let result = db::with_db(|conn| {
        // Use a transaction for speed
        let tx = conn.unchecked_transaction()?;
        
        // Clear existing (optional, but good for fresh re-index)
        tx.execute("DELETE FROM bio_icons", [])?;

        let mut stmt = tx.prepare(
            "INSERT INTO bio_icons (uuid, name, category, file_path, tags) VALUES (?1, ?2, ?3, ?4, ?5)"
        )?;

        for icon in icons {
            stmt.execute(rusqlite::params![
                icon.uuid,
                icon.name,
                icon.category,
                icon.file_path,
                icon.tags
            ])?;
        }

        drop(stmt);
        tx.commit()?;
        Ok(count)
    });

    match result {
        Ok(n) => BaseResponse::ok(n),
        Err(e) => {
            error!("[BioIcons] Indexing failed: {}", e);
            BaseResponse::err(e)
        }
    }
}

#[tauri::command]
pub async fn bio_icons_search(query: String, limit: Option<usize>) -> BaseResponse<Vec<BioIcon>> {
    let limit = limit.unwrap_or(50);
    
    let result = db::with_db(|conn| {
        let icons: Vec<BioIcon> = if query.is_empty() {
            let mut stmt = conn.prepare(
                "SELECT uuid, name, category, file_path, tags FROM bio_icons LIMIT ?1",
            )?;
            let rows = stmt.query_map(rusqlite::params![limit], |row| {
                Ok(BioIcon {
                    uuid: row.get(0)?,
                    name: row.get(1)?,
                    category: row.get(2)?,
                    file_path: row.get(3)?,
                    tags: row.get(4)?,
                })
            })?;
            rows.collect::<Result<Vec<_>, _>>()?
        } else {
            // FTS5 Search
            let mut stmt = conn.prepare(
                "SELECT b.uuid, b.name, b.category, b.file_path, b.tags 
                 FROM bio_icons b
                 JOIN bio_icons_fts f ON f.rowid = b.id
                 WHERE bio_icons_fts MATCH ?1
                 ORDER BY rank
                 LIMIT ?2",
            )?;
            // Sanitize query for FTS5 if needed, or just pass it
            let fts_query = format!("{}*", query);
            let rows = stmt.query_map(rusqlite::params![fts_query, limit], |row| {
                Ok(BioIcon {
                    uuid: row.get(0)?,
                    name: row.get(1)?,
                    category: row.get(2)?,
                    file_path: row.get(3)?,
                    tags: row.get(4)?,
                })
            })?;
            rows.collect::<Result<Vec<_>, _>>()?
        };

        Ok(icons)
    });

    match result {
        Ok(icons) => BaseResponse::ok(icons),
        Err(e) => BaseResponse::err(e),
    }
}
