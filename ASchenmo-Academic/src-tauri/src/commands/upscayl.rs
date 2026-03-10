/// Upscayl image upscaling commands — wraps upscayl-ncnn CLI binary.
use std::path::Path;
use std::process::Command;
use crate::utils::response::BaseResponse;

/// Get the path to the upscayl-bin binary (bundled in resources)
fn get_upscayl_bin() -> Result<String, String> {
    // In production, this is in the app resource directory
    let possible_paths = vec![
        // Development path
        "resources/upscayl/bin/upscayl-bin".to_string(),
        // Tauri bundled resource path
        "../resources/upscayl/bin/upscayl-bin".to_string(),
    ];

    for p in &possible_paths {
        if Path::new(p).exists() {
            return Ok(p.clone());
        }
    }

    // Fallback: check system PATH
    if Command::new("upscayl-bin").arg("--help").output().is_ok() {
        return Ok("upscayl-bin".to_string());
    }

    Err("upscayl-bin not found. Please install upscayl-ncnn or check resources/upscayl/bin/".into())
}

/// Get available upscaling models
#[tauri::command]
pub fn upscayl_list_models() -> BaseResponse<Vec<String>> {
    let models_dir = "resources/upscayl/models";
    let fallback = "../resources/upscayl/models";

    let dir = if Path::new(models_dir).exists() { models_dir }
    else if Path::new(fallback).exists() { fallback }
    else { return BaseResponse::err("Models directory not found"); };

    match std::fs::read_dir(dir) {
        Ok(entries) => {
            let mut models: Vec<String> = entries
                .filter_map(|e| e.ok())
                .map(|e| e.file_name().into_string().unwrap_or_default())
                .filter(|n| n.ends_with(".param"))
                .map(|n| n.replace(".param", ""))
                .collect();
            models.sort();
            models.dedup();
            BaseResponse::ok(models)
        }
        Err(e) => BaseResponse::err(format!("Failed to read models dir: {}", e)),
    }
}

/// Upscale an image using upscayl-ncnn
#[tauri::command]
pub fn upscayl_process(
    input_path: String,
    output_path: String,
    model_name: String,
    scale: Option<u32>,
) -> BaseResponse<String> {
    let bin = match get_upscayl_bin() {
        Ok(b) => b,
        Err(e) => return BaseResponse::err(e),
    };

    let scale_str = scale.unwrap_or(4).to_string();

    // Find models directory
    let models_dir = if Path::new("resources/upscayl/models").exists() {
        "resources/upscayl/models"
    } else if Path::new("../resources/upscayl/models").exists() {
        "../resources/upscayl/models"
    } else {
        return BaseResponse::err("Models directory not found");
    };

    let result = Command::new(&bin)
        .args([
            "-i", &input_path,
            "-o", &output_path,
            "-s", &scale_str,
            "-m", models_dir,
            "-n", &model_name,
        ])
        .output();

    match result {
        Ok(output) => {
            if output.status.success() {
                BaseResponse::ok(output_path)
            } else {
                let stderr = String::from_utf8_lossy(&output.stderr).to_string();
                BaseResponse::err(format!("Upscayl failed: {}", stderr))
            }
        }
        Err(e) => BaseResponse::err(format!("Failed to execute upscayl-bin: {}", e)),
    }
}
