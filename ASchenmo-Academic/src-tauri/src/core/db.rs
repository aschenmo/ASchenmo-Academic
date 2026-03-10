use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;
use tracing::info;

use super::migrations;

/// Global database connection wrapped in a Mutex for thread safety.
/// In a Tauri app, IPC commands run on multiple threads.
static DB: std::sync::OnceLock<Mutex<Connection>> = std::sync::OnceLock::new();

/// Get the data directory path: ~/.ASchenmo-Academic/
pub fn get_data_dir() -> PathBuf {
    let home = dirs::home_dir().expect("Could not find home directory");
    home.join(".ASchenmo-Academic")
}

/// Get the database file path
pub fn get_db_path() -> PathBuf {
    get_data_dir().join("database.sqlite")
}

/// Initialize the database: create data directory, database file, and run migrations.
pub fn init_db() -> Result<(), String> {
    let data_dir = get_data_dir();

    // Ensure data directory exists
    std::fs::create_dir_all(&data_dir)
        .map_err(|e| format!("Failed to create data directory: {}", e))?;

    // Create subdirectories for each module
    for subdir in &["docs", "charts", "lancedb", "biodiagrams", "exports"] {
        let path = data_dir.join(subdir);
        std::fs::create_dir_all(&path)
            .map_err(|e| format!("Failed to create {} directory: {}", subdir, e))?;
    }

    let db_path = get_db_path();
    info!("Initializing database at: {:?}", db_path);

    let conn = Connection::open(&db_path)
        .map_err(|e| format!("Failed to open database: {}", e))?;

    // Enable WAL mode for better concurrent performance
    conn.execute_batch("PRAGMA journal_mode=WAL;")
        .map_err(|e| format!("Failed to set WAL mode: {}", e))?;

    // Run migrations
    migrations::run_migrations(&conn)?;

    // Store connection globally
    DB.set(Mutex::new(conn))
        .map_err(|_| "Database already initialized".to_string())?;

    info!("Database initialized successfully");
    Ok(())
}

/// Get a reference to the global database connection.
pub fn get_db() -> Result<std::sync::MutexGuard<'static, Connection>, String> {
    DB.get()
        .ok_or_else(|| "Database not initialized".to_string())?
        .lock()
        .map_err(|e| format!("Database lock poisoned: {}", e))
}

/// Convenience: run a closure with a reference to the DB connection.
pub fn with_db<F, T>(f: F) -> Result<T, String>
where
    F: FnOnce(&Connection) -> Result<T, rusqlite::Error>,
{
    let conn = get_db()?;
    f(&conn).map_err(|e| format!("Database error: {}", e))
}

/// Get database statistics (table counts)
pub fn get_stats() -> Result<DbStats, String> {
    let conn = get_db()?;

    let chat_sessions: i64 = conn
        .query_row("SELECT COUNT(*) FROM chat_sessions", [], |row| row.get(0))
        .unwrap_or(0);

    let chat_messages: i64 = conn
        .query_row("SELECT COUNT(*) FROM chat_messages", [], |row| row.get(0))
        .unwrap_or(0);

    let kb_documents: i64 = conn
        .query_row("SELECT COUNT(*) FROM kb_documents", [], |row| row.get(0))
        .unwrap_or(0);

    let sciplot_charts: i64 = conn
        .query_row("SELECT COUNT(*) FROM sciplot_charts", [], |row| row.get(0))
        .unwrap_or(0);

    let orchestrator_tasks: i64 = conn
        .query_row("SELECT COUNT(*) FROM orchestrator_tasks", [], |row| row.get(0))
        .unwrap_or(0);

    Ok(DbStats {
        chat_sessions,
        chat_messages,
        kb_documents,
        sciplot_charts,
        orchestrator_tasks,
    })
}

#[derive(serde::Serialize, Clone, Debug)]
pub struct DbStats {
    pub chat_sessions: i64,
    pub chat_messages: i64,
    pub kb_documents: i64,
    pub sciplot_charts: i64,
    pub orchestrator_tasks: i64,
}
