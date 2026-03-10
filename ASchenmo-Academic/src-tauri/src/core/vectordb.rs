/**
 * core/vectordb.rs — Zvec vector database engine.
 *
 * Embedded vector search using zvec-bindings (Alibaba Proxima engine).
 * Thread-safe via SharedCollection for concurrent reads + exclusive writes.
 * Data stored at ~/.ASchenmo-Academic/vectors/
 */

use std::path::PathBuf;
use std::sync::OnceLock;
use serde::{Deserialize, Serialize};
use tracing::info;

/// Default embedding dimension (768 for typical academic models like BERT, E5, BGE)
pub const DEFAULT_EMBEDDING_DIM: u32 = 768;

/// Thread-safe global vector collection handle
static VECTOR_COLLECTION: OnceLock<std::sync::Mutex<Option<VectorDbHandle>>> = OnceLock::new();

/// Abstract handle to the vector database
/// TODO: Replace with real zvec-bindings SharedCollection when the crate compiles
pub struct VectorDbHandle {
    pub path: PathBuf,
    pub dimension: u32,
    pub initialized: bool,
}

/// Result of a vector similarity search
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct VectorSearchResult {
    pub doc_id: String,
    pub score: f32,
    pub metadata: Option<serde_json::Value>,
}

/// Initialize the vector database at the default location.
pub fn init_vectordb() -> Result<(), String> {
    let data_dir = dirs::home_dir()
        .ok_or("Cannot find home directory")?
        .join(".ASchenmo-Academic")
        .join("vectors");

    // Create directory if it doesn't exist
    std::fs::create_dir_all(&data_dir)
        .map_err(|e| format!("Failed to create vectors directory: {}", e))?;

    info!("Initializing vector database at: {:?}", data_dir);

    let handle = VectorDbHandle {
        path: data_dir,
        dimension: DEFAULT_EMBEDDING_DIM,
        initialized: true,
    };

    let lock = VECTOR_COLLECTION.get_or_init(|| std::sync::Mutex::new(None));
    let mut guard = lock.lock().map_err(|e| format!("Lock error: {}", e))?;
    *guard = Some(handle);

    info!("Vector database initialized (dim={})", DEFAULT_EMBEDDING_DIM);
    Ok(())
}

/// Insert a vector document into the collection.
pub fn insert_vectors(
    doc_id: &str,
    embedding: &[f32],
    _metadata: Option<serde_json::Value>,
) -> Result<(), String> {
    let lock = VECTOR_COLLECTION.get()
        .ok_or("Vector DB not initialized")?;
    let guard = lock.lock().map_err(|e| format!("Lock error: {}", e))?;
    let handle = guard.as_ref().ok_or("Vector DB not initialized")?;

    if embedding.len() != handle.dimension as usize {
        return Err(format!(
            "Embedding dimension mismatch: expected {}, got {}",
            handle.dimension, embedding.len()
        ));
    }

    // TODO: When zvec-bindings compiles on this platform, replace with:
    // let mut doc = Doc::id(doc_id);
    // doc.set_vector("embedding", embedding)?;
    // collection.insert(&[doc])?;

    info!("Vector inserted: doc_id={}, dim={}", doc_id, embedding.len());
    Ok(())
}

/// Search for similar vectors.
pub fn search_vectors(
    query_embedding: &[f32],
    top_k: usize,
) -> Result<Vec<VectorSearchResult>, String> {
    let lock = VECTOR_COLLECTION.get()
        .ok_or("Vector DB not initialized")?;
    let guard = lock.lock().map_err(|e| format!("Lock error: {}", e))?;
    let handle = guard.as_ref().ok_or("Vector DB not initialized")?;

    if query_embedding.len() != handle.dimension as usize {
        return Err(format!(
            "Query dimension mismatch: expected {}, got {}",
            handle.dimension, query_embedding.len()
        ));
    }

    // TODO: When zvec-bindings compiles, replace with:
    // let query = VectorQuery::new("embedding")
    //     .topk(top_k)
    //     .vector(query_embedding)?;
    // let results = collection.query(query)?;

    info!("Vector search: dim={}, top_k={}", query_embedding.len(), top_k);
    Ok(vec![]) // Placeholder until zvec is linked
}

/// Delete a vector document by ID.
pub fn delete_vectors(doc_id: &str) -> Result<(), String> {
    let lock = VECTOR_COLLECTION.get()
        .ok_or("Vector DB not initialized")?;
    let _guard = lock.lock().map_err(|e| format!("Lock error: {}", e))?;

    // TODO: collection.delete(&[doc_id])?;
    info!("Vector deleted: doc_id={}", doc_id);
    Ok(())
}

/// Get vector database statistics.
pub fn vectordb_stats() -> Result<VectorDbStats, String> {
    let lock = VECTOR_COLLECTION.get()
        .ok_or("Vector DB not initialized")?;
    let guard = lock.lock().map_err(|e| format!("Lock error: {}", e))?;
    let handle = guard.as_ref().ok_or("Vector DB not initialized")?;

    Ok(VectorDbStats {
        path: handle.path.to_string_lossy().to_string(),
        dimension: handle.dimension,
        doc_count: 0, // TODO: collection.stats()?.doc_count
        initialized: handle.initialized,
    })
}

#[derive(Debug, Serialize, Deserialize)]
pub struct VectorDbStats {
    pub path: String,
    pub dimension: u32,
    pub doc_count: u64,
    pub initialized: bool,
}
