// Desktop shell IPC: only local OS helpers. Never hold Gemini/R2 long-lived keys.

#[tauri::command]
fn app_info() -> serde_json::Value {
    serde_json::json!({
        "name": "antigravity-gateway-desktop",
        "version": env!("CARGO_PKG_VERSION"),
        "note": "Gateway token is stored in webview localStorage for MVP debug. Prefer OS keychain in production hardening."
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![app_info])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
