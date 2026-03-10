use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::services::python::PythonService;
use crate::utils::response::BaseResponse;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BioDiagramGenerationResult {
    pub success: bool,
    pub source_doc_id: Option<String>,
    pub source_doc_title: Option<String>,
    pub title: String,
    pub diagram_json: Value,
    pub mxgraph_xml: String,
    pub stats: Value,
}

#[tauri::command]
pub async fn biodiagram_generate_from_doc(
    prompt: String,
    doc_id: Option<String>,
    reference_text: Option<String>,
    python_service: State<'_, PythonService>,
) -> Result<BaseResponse<BioDiagramGenerationResult>, String> {
    let payload = serde_json::json!({
        "prompt": prompt,
        "doc_id": doc_id,
        "reference_text": reference_text,
    });

    let result = python_service
        .call_python_api("POST", "/biodiagram/generate", Some(payload))
        .await
        .map_err(|e| format!("BioDiagram generation failed: {}", e))?;

    let parsed: BioDiagramGenerationResult = serde_json::from_value(result)
        .map_err(|e| format!("Invalid BioDiagram response: {}", e))?;

    Ok(BaseResponse::ok(parsed))
}

