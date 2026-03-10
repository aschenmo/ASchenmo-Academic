use crate::core::db;
use crate::utils::response::BaseResponse;
use serde::Serialize;

/// Application configuration returned to the frontend
#[derive(Serialize, Clone, Debug)]
pub struct AppConfig {
    pub version: String,
    pub data_dir: String,
    pub available_providers: Vec<String>,
    pub available_models: std::collections::HashMap<String, Vec<String>>,
    pub institution_supported: Vec<String>,
}

/// Get application configuration
#[tauri::command]
pub fn get_app_config() -> BaseResponse<AppConfig> {
    let data_dir = db::get_data_dir();

    let mut models = std::collections::HashMap::new();
    models.insert(
        "siliconflow".to_string(),
        vec![
            "deepseek-ai/DeepSeek-R1".to_string(),
            "deepseek-ai/DeepSeek-V3".to_string(),
            "Qwen/Qwen2.5-72B-Instruct".to_string(),
        ],
    );
    models.insert(
        "deepseek".to_string(),
        vec![
            "deepseek-chat".to_string(),
            "deepseek-reasoner".to_string(),
        ],
    );

    BaseResponse::ok(AppConfig {
        version: env!("CARGO_PKG_VERSION").to_string(),
        data_dir: data_dir.to_string_lossy().to_string(),
        available_providers: vec![
            "siliconflow".to_string(),
            "deepseek".to_string(),
            "openai".to_string(),
        ],
        available_models: models,
        institution_supported: vec![
            "carsi".to_string(),
            "cstcloud".to_string(),
        ],
    })
}

/// Get database statistics
#[tauri::command]
pub fn get_db_stats() -> BaseResponse<db::DbStats> {
    match db::get_stats() {
        Ok(stats) => BaseResponse::ok(stats),
        Err(e) => BaseResponse::err(e),
    }
}
