use rusqlite::Connection;
use tracing::info;

/// Database schema version — increment when adding new migrations.
const SCHEMA_VERSION: i32 = 6;

/// Run all pending database migrations.
pub fn run_migrations(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS _migrations (
            version INTEGER PRIMARY KEY,
            applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );"
    ).map_err(|e| format!("Failed to create migrations table: {}", e))?;

    let current_version: i32 = conn
        .query_row("SELECT COALESCE(MAX(version), 0) FROM _migrations", [], |row| row.get(0))
        .unwrap_or(0);

    info!("Database schema version: {}, target: {}", current_version, SCHEMA_VERSION);

    if current_version < 1 {
        migration_v1(conn)?;
    }
    if current_version < 2 {
        migration_v2(conn)?;
    }
    if current_version < 3 {
        migration_v3(conn)?;
    }
    if current_version < 4 {
        migration_v4(conn)?;
    }
    if current_version < 5 {
        migration_v5(conn)?;
    }
    if current_version < 6 {
        migration_v6(conn)?;
    }

    Ok(())
}

/// V6: Add translated_md to kb_documents
fn migration_v6(conn: &Connection) -> Result<(), String> {
    info!("Running migration v6: Add translated_md to kb_documents");
    conn.execute_batch(
        "
        ALTER TABLE kb_documents ADD COLUMN translated_md TEXT;
        INSERT INTO _migrations (version) VALUES (6);
        "
    ).map_err(|e| format!("Migration v6 failed: {}", e))?;
    info!("Migration v6 completed");
    Ok(())
}

/// V1: Initial schema — drop-and-recreate for dev (safe since we're pre-release)
fn migration_v1(conn: &Connection) -> Result<(), String> {
    info!("Running migration v1: Core tables");
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS chat_sessions (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            provider_id TEXT NOT NULL DEFAULT '',
            model_id TEXT NOT NULL DEFAULT '',
            device_fingerprint TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS chat_messages (
            id TEXT PRIMARY KEY,
            session_id TEXT REFERENCES chat_sessions(id) ON DELETE CASCADE,
            role TEXT NOT NULL CHECK(role IN ('user','assistant','system')),
            content TEXT NOT NULL,
            citations JSON,
            model_used TEXT,
            tokens_used INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS kb_documents (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT '',
            file_path TEXT NOT NULL DEFAULT '',
            file_type TEXT NOT NULL DEFAULT 'pdf',
            file_size INTEGER DEFAULT 0,
            page_count INTEGER DEFAULT 0,
            category TEXT DEFAULT '',
            tags JSON DEFAULT '[]',
            parsed_md TEXT,
            embedding_status TEXT DEFAULT 'pending',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS kb_annotations (
            id TEXT PRIMARY KEY,
            document_id TEXT REFERENCES kb_documents(id) ON DELETE CASCADE,
            page INTEGER,
            selected_text TEXT,
            note TEXT,
            color TEXT DEFAULT '#ffeb3b',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS sciplot_charts (
            id TEXT PRIMARY KEY,
            title TEXT,
            chart_type TEXT,
            plotly_json TEXT,
            config_json TEXT,
            local_preview_path TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS orchestrator_tasks (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            steps JSON NOT NULL,
            status TEXT DEFAULT 'pending',
            progress REAL DEFAULT 0.0,
            result JSON,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            completed_at DATETIME
        );

        CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id);
        CREATE INDEX IF NOT EXISTS idx_kb_documents_status ON kb_documents(embedding_status);
        CREATE INDEX IF NOT EXISTS idx_orchestrator_status ON orchestrator_tasks(status);

        INSERT INTO _migrations (version) VALUES (1);
        "
    ).map_err(|e| format!("Migration v1 failed: {}", e))?;
    info!("Migration v1 completed");
    Ok(())
}

/// V2: App settings table for JSON key-value storage
fn migration_v2(conn: &Connection) -> Result<(), String> {
    info!("Running migration v2: App settings table");
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO _migrations (version) VALUES (2);
        "
    ).map_err(|e| format!("Migration v2 failed: {}", e))?;
    info!("Migration v2 completed");
    Ok(())
}

/// V3: Tool call persistence for chat messages
fn migration_v3(conn: &Connection) -> Result<(), String> {
    info!("Running migration v3: Tool call columns");
    conn.execute_batch(
        "
        ALTER TABLE chat_messages ADD COLUMN tool_calls TEXT;
        ALTER TABLE chat_messages ADD COLUMN tool_call_id TEXT;
        INSERT INTO _migrations (version) VALUES (3);
        "
    ).map_err(|e| format!("Migration v3 failed: {}", e))?;
    info!("Migration v3 completed");
    Ok(())
}

/// V4: Bio icons table and FTS5 index
fn migration_v4(conn: &Connection) -> Result<(), String> {
    info!("Running migration v4: Bio icons table and FTS5 index");
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS bio_icons (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            uuid TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            file_path TEXT NOT NULL,
            tags TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE VIRTUAL TABLE IF NOT EXISTS bio_icons_fts USING fts5(
            name, 
            category, 
            tags, 
            content='bio_icons', 
            content_rowid='id'
        );

        CREATE TRIGGER IF NOT EXISTS bio_icons_ai AFTER INSERT ON bio_icons BEGIN
          INSERT INTO bio_icons_fts(rowid, name, category, tags) VALUES (new.id, new.name, new.category, new.tags);
        END;
        CREATE TRIGGER IF NOT EXISTS bio_icons_ad AFTER DELETE ON bio_icons BEGIN
          INSERT INTO bio_icons_fts(bio_icons_fts, rowid, name, category, tags) VALUES('delete', old.id, old.name, old.category, old.tags);
        END;
        CREATE TRIGGER IF NOT EXISTS bio_icons_au AFTER UPDATE ON bio_icons BEGIN
          INSERT INTO bio_icons_fts(bio_icons_fts, rowid, name, category, tags) VALUES('delete', old.id, old.name, old.category, old.tags);
          INSERT INTO bio_icons_fts(rowid, name, category, tags) VALUES (new.id, new.name, new.category, new.tags);
        END;

        INSERT INTO _migrations (version) VALUES (4);
        "
    ).map_err(|e| format!("Migration v4 failed: {}", e))?;
    info!("Migration v4 completed");
    Ok(())
}

/// V5: Knowledge Graph table
fn migration_v5(conn: &Connection) -> Result<(), String> {
    info!("Running migration v5: Knowledge Graph table");
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS knowledge_graph (
            id TEXT PRIMARY KEY,
            source_node TEXT NOT NULL,
            target_node TEXT NOT NULL,
            relationship TEXT NOT NULL,
            source_doc_id TEXT REFERENCES kb_documents(id) ON DELETE SET NULL,
            description TEXT,
            weight REAL DEFAULT 1.0,
            metadata JSON,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_kg_source ON knowledge_graph(source_node);
        CREATE INDEX IF NOT EXISTS idx_kg_target ON knowledge_graph(target_node);
        CREATE INDEX IF NOT EXISTS idx_kg_doc ON knowledge_graph(source_doc_id);

        INSERT INTO _migrations (version) VALUES (5);
        "
    ).map_err(|e| format!("Migration v5 failed: {}", e))?;
    info!("Migration v5 completed");
    Ok(())
}
