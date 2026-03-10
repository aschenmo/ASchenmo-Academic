pub mod commands;
pub mod core;
pub mod services;
pub mod utils;

use tauri::Manager;
use tracing::{info, error};
use std::collections::HashMap;
use crate::commands::institution_auth::AppState;

#[cfg(target_os = "linux")]
fn configure_linux_workarounds() {
    // Fix for transparent window on some Linux systems
    std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Initialize logger
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "aschenmo_academic=info".into()),
        )
        .init();

    #[cfg(target_os = "linux")]
    configure_linux_workarounds();

    // Initialize database
    match core::db::init_db() {
        Ok(_) => info!("Database initialized successfully"),
        Err(e) => error!("Failed to initialize database: {}", e),
    }

    // Initialize vector database
    match core::vectordb::init_vectordb() {
        Ok(_) => info!("Vector database initialized successfully"),
        Err(e) => error!("Failed to initialize vector database: {}", e),
    }

    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("drawio", move |_app, request, responder| {
            let path = request.uri().path();
            let path = if path == "/" { "/index.html" } else { path };
            let path = urlencoding::decode(path).unwrap_or(std::borrow::Cow::Borrowed(path));
            let root = "/home/chenmo/桌面/ASchenmo Academic/drawio-dev/src/main/webapp";
            let full_path = std::path::PathBuf::from(root).join(path.trim_start_matches('/'));

            match std::fs::read(&full_path) {
                Ok(content) => {
                    let mime_type = match full_path.extension().and_then(|s| s.to_str()) {
                        Some("html") => "text/html",
                        Some("js") => "application/javascript",
                        Some("css") => "text/css",
                        Some("svg") => "image/svg+xml",
                        Some("png") => "image/png",
                        _ => "application/octet-stream",
                    };
                    let response = tauri::http::Response::builder()
                        .header("Content-Type", mime_type)
                        .body(content)
                        .unwrap();
                    responder.respond(response);
                }
                Err(_) => {
                    responder.respond(tauri::http::Response::builder()
                        .status(404)
                        .body(Vec::new())
                        .unwrap());
                }
            }
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .manage(services::python::PythonService::new())
        .manage(AppState {
            institution_cookies: tokio::sync::RwLock::new(HashMap::new()),
        })
        .setup(|app| {
            info!("ASchenmo Academic starting...");

            // Show window after setup
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }

            // Auto-start Python backend sidecar (non-blocking, warn on failure)
            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                match core::python_backend::start_python_backend(&app_handle) {
                    Ok(_) => info!("Python backend auto-started"),
                    Err(e) => error!("Python backend failed to start: {}", e),
                }
            });

            // Auto-start AnythingLLM sidecar (non-blocking, warn on failure)
            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                match core::sidecar::start_sidecar(&app_handle) {
                    Ok(_) => info!("AnythingLLM sidecar auto-started"),
                    Err(e) => error!("AnythingLLM sidecar failed to start: {}. This is OK for development.", e),
                }
            });

            // Auto-index Bioicons (non-blocking)
            std::thread::spawn(move || {
                info!("[BioIcons] Periodic check/index triggered...");
                let _ = tauri::async_runtime::block_on(async {
                    commands::bio_icons::bio_icons_index().await
                });
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // App commands
            commands::app::get_app_config,
            commands::app::get_db_stats,
            // Settings commands
            commands::settings::save_settings,
            commands::settings::load_settings,
            commands::settings::test_provider_connection,
            commands::settings::fetch_provider_models,
            // Chat commands
            commands::orchestrator::orchestrator_generate_from_nl,
            commands::orchestrator::orchestrator_execute,
            commands::orchestrator::orchestrator_execute_single,
            commands::chat::chat_list_sessions,
            commands::chat::chat_update_session,
            commands::chat::chat_delete_session,
            commands::chat::chat_save_message,
            commands::chat::chat_get_messages,
            commands::chat::chat_stream_request,
            // KB commands
            commands::kb::kb_add_document,
            commands::kb::kb_list_documents,
            commands::kb::kb_delete_document,
            commands::kb::kb_update_parsed_md,
            commands::kb::kb_update_embedding_status,
            commands::kb::kb_read_file_bytes,
            commands::kb::kb_search_similar,
            commands::kb::kb_embed_document,
            commands::kb::kb_ingest_file,
            commands::kb::kb_write_kg_relationships,
            commands::kb::kb_update_category,
            commands::kb::kb_update_tags,
            // SciPlot commands
            commands::sciplot::sciplot_execute,
            commands::sciplot::sciplot_save_chart,
            commands::sciplot::sciplot_list_charts,
            commands::sciplot::sciplot_delete_chart,
            // Upscayl commands
            commands::upscayl::upscayl_list_models,
            commands::upscayl::upscayl_process,
            // Sidecar commands (AnythingLLM)
            commands::sidecar_cmd::sidecar_start,
            commands::sidecar_cmd::sidecar_stop,
            commands::sidecar_cmd::sidecar_get_status,
            // Auth commands (stubs)
            commands::auth::auth_login,
            commands::auth::auth_logout,
            commands::auth::auth_get_token,
            // Institutional Auth (new hybrid flow)
            commands::institution_auth::institution_login_open_browser,
            commands::institution_auth::institution_import_cookies,
            commands::institution_auth::institution_test_cookies,
            commands::institution_auth::make_authenticated_request,
            // Search commands (new)
            commands::search::search_web,
            commands::search::search_academic,
            commands::search::test_search_connection,
            // Terminology commands (new)
            commands::terminology::search_terminology,
            commands::terminology::translate_terminology,
            commands::terminology::get_terminology_definition,
            commands::terminology::get_terminology_details,
            // Keyring commands (new)
            core::keyring::set_search_api_key,
            core::keyring::get_search_api_key,
            // BioIcons commands (Module E)
            commands::bio_icons::bio_icons_index,
            commands::bio_icons::bio_icons_search,
            // BioDiagram commands (AI generation)
            commands::biodiagram::biodiagram_generate_from_doc,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ASchenmo Academic");
}
