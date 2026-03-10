use crate::services::python::PythonService;
use crate::utils::response::BaseResponse;
use tauri::State;
use serde_json::Value;

/// Generate a workflow from a natural language prompt.
/// Accepts explicit API credentials from the frontend (selected by user in model picker).
#[tauri::command]
pub async fn orchestrator_generate_from_nl(
    prompt: String,
    api_key: Option<String>,
    base_url: Option<String>,
    model: Option<String>,
    python_service: State<'_, PythonService>,
) -> Result<BaseResponse<Value>, String> {
    let payload = serde_json::json!({
        "prompt": prompt,
        "api_key": api_key.unwrap_or_default(),
        "base_url": base_url.unwrap_or_default(),
        "model": model.unwrap_or_else(|| "deepseek-chat".to_string())
    });

    match python_service
        .call_python_api("POST", "/orchestrator/generate", Some(payload))
        .await
    {
        Ok(result) => {
            // Check if Python returned an error field
            if let Some(err_msg) = result.get("error").and_then(|e| e.as_str()) {
                Ok(BaseResponse::err(err_msg))
            } else {
                Ok(BaseResponse::ok(result))
            }
        }
        Err(e) => Ok(BaseResponse::err(e)),
    }
}

#[tauri::command]
pub async fn orchestrator_execute(
    workflow_json: String,
    python_service: State<'_, PythonService>,
) -> Result<BaseResponse<Value>, String> {
    let workflow: Value = match serde_json::from_str(&workflow_json) {
        Ok(v) => v,
        Err(e) => return Ok(BaseResponse::err(format!("Invalid workflow JSON: {}", e))),
    };

    let payload = serde_json::json!({
        "workflow": workflow
    });

    match python_service
        .call_python_api("POST", "/orchestrator/execute/stream", Some(payload))
        .await
    {
        Ok(result) => Ok(BaseResponse::ok(result)),
        Err(e) => Ok(BaseResponse::err(e)),
    }
}

#[tauri::command]
pub async fn orchestrator_execute_single(
    workflow_json: String,
    node_id: String,
    python_service: State<'_, PythonService>,
) -> Result<BaseResponse<Value>, String> {
    let workflow: Value = match serde_json::from_str(&workflow_json) {
        Ok(v) => v,
        Err(e) => return Ok(BaseResponse::err(format!("Invalid workflow JSON: {}", e))),
    };

    let payload = serde_json::json!({
        "workflow": workflow,
        "nodeId": node_id
    });

    match python_service
        .call_python_api("POST", "/orchestrator/execute-single/stream", Some(payload))
        .await
    {
        Ok(result) => Ok(BaseResponse::ok(result)),
        Err(e) => Ok(BaseResponse::err(e)),
    }
}
