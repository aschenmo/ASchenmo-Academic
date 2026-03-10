/**
 * core/sidecar.rs — AnythingLLM sidecar process management.
 */

use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::Manager;
use tracing::info;

static SIDECAR_PROCESS: Mutex<Option<Child>> = Mutex::new(None);

pub const SIDECAR_PORT: u16 = 3001;
pub const SIDECAR_HOST: &str = "127.0.0.1";

/// Start the AnythingLLM server as a child process.
pub fn start_sidecar(app_handle: &tauri::AppHandle) -> Result<(), String> {
    let mut guard = SIDECAR_PROCESS.lock().map_err(|e| format!("Lock error: {}", e))?;

    if let Some(ref mut child) = *guard {
        match child.try_wait() {
            Ok(Some(_)) => { *guard = None; }
            Ok(None) => {
                info!("AnythingLLM sidecar already running");
                return Ok(());
            }
            Err(_) => { *guard = None; }
        }
    }

    // Try multiple paths to find the server directory
    let resource_dir = app_handle.path()
        .resource_dir()
        .unwrap_or_else(|_| PathBuf::from("."));

    let mut candidates: Vec<PathBuf> = Vec::new();

    // 1. Embedded CARGO_MANIFEST_DIR at build time (most reliable for dev)
    let manifest_dir = env!("CARGO_MANIFEST_DIR");
    let project_root = PathBuf::from(manifest_dir)
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from(manifest_dir));
    candidates.push(project_root.join("vendor/anything-llm/server"));

    // 2. Resource dir parents (for dev mode Tauri)
    if let Some(parent) = resource_dir.parent() {
        if let Some(grandparent) = parent.parent() {
            candidates.push(grandparent.join("vendor/anything-llm/server"));
        }
    }

    // 3. Resource dir itself (for bundled mode)
    candidates.push(resource_dir.join("vendor/anything-llm/server"));

    let server_dir = candidates.into_iter()
        .find(|p| p.exists())
        .ok_or("AnythingLLM server not found. Run: git submodule update --init")?;

    info!("Starting AnythingLLM sidecar on {}:{}", SIDECAR_HOST, SIDECAR_PORT);
    info!("Server directory: {}", server_dir.display());

    let child = Command::new("node")
        .arg("index.js")
        .current_dir(&server_dir)
        .env("SERVER_PORT", SIDECAR_PORT.to_string())
        .env("HOST", SIDECAR_HOST)
        .env("NODE_ENV", "production")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to start AnythingLLM: {}. Is Node.js installed?", e))?;

    info!("AnythingLLM sidecar started (PID: {})", child.id());
    *guard = Some(child);
    Ok(())
}

/// Stop the AnythingLLM sidecar process.
pub fn stop_sidecar() -> Result<(), String> {
    let mut guard = SIDECAR_PROCESS.lock().map_err(|e| format!("Lock error: {}", e))?;

    if let Some(ref mut child) = *guard {
        info!("Stopping AnythingLLM sidecar (PID: {})", child.id());
        let _ = child.kill();
        let _ = child.wait();
    }

    *guard = None;
    info!("AnythingLLM sidecar stopped");
    Ok(())
}

/// Check if the AnythingLLM sidecar is running.
pub fn get_sidecar_status() -> SidecarStatus {
    let guard = match SIDECAR_PROCESS.lock() {
        Ok(g) => g,
        Err(_) => return SidecarStatus { state: "error".into(), port: None, message: Some("Lock poisoned".into()) },
    };

    if guard.is_none() {
        return SidecarStatus { state: "stopped".into(), port: None, message: None };
    }

    match TcpStream::connect_timeout(
        &format!("{}:{}", SIDECAR_HOST, SIDECAR_PORT).parse().unwrap(),
        Duration::from_secs(1),
    ) {
        Ok(_) => SidecarStatus {
            state: "running".into(),
            port: Some(SIDECAR_PORT),
            message: None,
        },
        Err(_) => SidecarStatus {
            state: "starting".into(),
            port: Some(SIDECAR_PORT),
            message: Some("Waiting for server...".into()),
        },
    }
}

#[derive(serde::Serialize, Clone)]
pub struct SidecarStatus {
    pub state: String,
    pub port: Option<u16>,
    pub message: Option<String>,
}
