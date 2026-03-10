/**
 * core/python_backend.rs — Python backend process management.
 *
 * Auto-starts backend-python/main.py on app startup if 127.0.0.1:8765
 * is not already listening.
 */

use std::fs::OpenOptions;
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::Manager;
use tracing::{info, warn};

static PYTHON_BACKEND_PROCESS: Mutex<Option<Child>> = Mutex::new(None);

pub const PYTHON_BACKEND_HOST: &str = "127.0.0.1";
pub const PYTHON_BACKEND_PORT: u16 = 8765;

fn backend_addr() -> Option<SocketAddr> {
    format!("{}:{}", PYTHON_BACKEND_HOST, PYTHON_BACKEND_PORT)
        .parse::<SocketAddr>()
        .ok()
}

fn is_backend_listening() -> bool {
    let Some(addr) = backend_addr() else {
        return false;
    };
    TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_ok()
}

fn resolve_backend_dir(app_handle: &tauri::AppHandle) -> Option<PathBuf> {
    let resource_dir = app_handle
        .path()
        .resource_dir()
        .unwrap_or_else(|_| PathBuf::from("."));

    let manifest_dir = env!("CARGO_MANIFEST_DIR");
    let project_root = PathBuf::from(manifest_dir)
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from(manifest_dir));

    let mut candidates = vec![
        project_root.join("backend-python"),
        resource_dir.join("backend-python"),
    ];

    if let Some(parent) = resource_dir.parent() {
        if let Some(grandparent) = parent.parent() {
            candidates.push(grandparent.join("backend-python"));
        }
    }

    candidates
        .into_iter()
        .find(|dir| dir.exists() && dir.join("main.py").exists())
}

fn resolve_python_candidates(backend_dir: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();

    if let Ok(custom) = std::env::var("ASCHENMO_BACKEND_PYTHON") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            out.push(PathBuf::from(trimmed));
        }
    }

    out.push(backend_dir.join(".venv").join("bin").join("python"));

    if let Some(project_root) = backend_dir.parent() {
        out.push(project_root.join(".venv").join("bin").join("python"));
        if let Some(workspace_root) = project_root.parent() {
            out.push(workspace_root.join(".venv").join("bin").join("python"));
        }
    }

    out.push(PathBuf::from("python3"));
    out.push(PathBuf::from("python"));
    out
}

fn try_spawn_backend(
    python_exe: &Path,
    backend_dir: &Path,
    log_path: &Path,
) -> Result<Child, String> {
    let stdout_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|e| format!("Failed to open backend log stdout: {}", e))?;
    let stderr_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|e| format!("Failed to open backend log stderr: {}", e))?;

    Command::new(python_exe)
        .arg("main.py")
        .current_dir(backend_dir)
        .env("ASCHENMO_BACKEND_HOST", PYTHON_BACKEND_HOST)
        .env("ASCHENMO_BACKEND_PORT", PYTHON_BACKEND_PORT.to_string())
        .env("PYTHONUNBUFFERED", "1")
        .stdout(Stdio::from(stdout_file))
        .stderr(Stdio::from(stderr_file))
        .spawn()
        .map_err(|e| {
            format!(
                "Failed to spawn backend with '{}': {}",
                python_exe.display(),
                e
            )
        })
}

/// Start backend-python/main.py if not already running.
pub fn start_python_backend(app_handle: &tauri::AppHandle) -> Result<(), String> {
    if is_backend_listening() {
        info!(
            "Python backend already reachable on {}:{}",
            PYTHON_BACKEND_HOST, PYTHON_BACKEND_PORT
        );
        return Ok(());
    }

    let mut guard = PYTHON_BACKEND_PROCESS
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;

    if let Some(ref mut child) = *guard {
        match child.try_wait() {
            Ok(Some(_)) => {
                *guard = None;
            }
            Ok(None) => {
                info!("Python backend process already running, waiting for readiness...");
            }
            Err(_) => {
                *guard = None;
            }
        }
    }

    if guard.is_none() {
        let backend_dir = resolve_backend_dir(app_handle)
            .ok_or("backend-python directory not found (missing main.py)")?;

        let logs_dir = dirs::home_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join(".ASchenmo-Academic")
            .join("logs");
        std::fs::create_dir_all(&logs_dir)
            .map_err(|e| format!("Failed to create logs directory '{}': {}", logs_dir.display(), e))?;
        let log_path = logs_dir.join("backend-python.log");

        info!(
            "Starting Python backend from '{}' (target {}:{})",
            backend_dir.display(),
            PYTHON_BACKEND_HOST,
            PYTHON_BACKEND_PORT
        );
        info!("Backend logs: {}", log_path.display());

        let mut last_err = String::new();
        let mut spawned: Option<Child> = None;
        for candidate in resolve_python_candidates(&backend_dir) {
            match try_spawn_backend(&candidate, &backend_dir, &log_path) {
                Ok(child) => {
                    info!("Spawned Python backend with '{}'", candidate.display());
                    spawned = Some(child);
                    break;
                }
                Err(e) => {
                    last_err = e;
                }
            }
        }

        let child = spawned.ok_or_else(|| {
            format!(
                "Unable to launch backend-python/main.py. Last error: {}",
                last_err
            )
        })?;
        *guard = Some(child);
    }

    // Wait up to 20s for backend readiness (fastembed model loading can be slow).
    for _ in 0..100 {
        if is_backend_listening() {
            info!("Python backend is ready on {}:{}", PYTHON_BACKEND_HOST, PYTHON_BACKEND_PORT);
            return Ok(());
        }

        if let Some(ref mut child) = *guard {
            match child.try_wait() {
                Ok(Some(status)) => {
                    *guard = None;
                    return Err(format!("Python backend exited early: {}", status));
                }
                Ok(None) => {}
                Err(e) => {
                    warn!("Failed to inspect Python backend child status: {}", e);
                }
            }
        }
        thread::sleep(Duration::from_millis(200));
    }

    Err(format!(
        "Python backend did not become ready on {}:{} within timeout",
        PYTHON_BACKEND_HOST, PYTHON_BACKEND_PORT
    ))
}
