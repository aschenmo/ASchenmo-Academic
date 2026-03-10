/**
 * commands/sidecar_cmd.rs — IPC commands for AnythingLLM sidecar management.
 */

use crate::core::sidecar;

/// Start the AnythingLLM sidecar process.
#[tauri::command]
pub fn sidecar_start(app_handle: tauri::AppHandle) -> Result<sidecar::SidecarStatus, String> {
    sidecar::start_sidecar(&app_handle)?;
    Ok(sidecar::get_sidecar_status())
}

/// Stop the AnythingLLM sidecar process.
#[tauri::command]
pub fn sidecar_stop() -> Result<sidecar::SidecarStatus, String> {
    sidecar::stop_sidecar()?;
    Ok(sidecar::get_sidecar_status())
}

/// Get the current sidecar status.
#[tauri::command]
pub fn sidecar_get_status() -> sidecar::SidecarStatus {
    sidecar::get_sidecar_status()
}
