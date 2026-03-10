/// SciPlot chart management commands.
use serde::{Deserialize, Serialize};
use crate::core::db;
use crate::utils::response::BaseResponse;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ChartRecord {
    pub id: String,
    pub title: String,
    pub chart_type: String,
    pub plotly_json: String,
    pub config_json: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PlotExecutionRequest {
    pub code: String,
    pub prompt: Option<String>,
}

#[tauri::command]
pub fn sciplot_save_chart(
    title: String, chart_type: String, plotly_json: String, config_json: String,
) -> BaseResponse<ChartRecord> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let chart = ChartRecord {
        id: id.clone(), title: title.clone(), chart_type: chart_type.clone(),
        plotly_json: plotly_json.clone(), config_json: config_json.clone(),
        created_at: now.clone(),
    };

    match db::with_db(|conn| {
        conn.execute(
            "INSERT INTO sciplot_charts (id, title, chart_type, plotly_json, config_json, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            rusqlite::params![id, title, chart_type, plotly_json, config_json, now],
        )?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(chart),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn sciplot_list_charts() -> BaseResponse<Vec<ChartRecord>> {
    match db::with_db(|conn| {
        let mut stmt = conn.prepare(
            "SELECT id, title, chart_type, plotly_json, config_json, created_at FROM sciplot_charts ORDER BY created_at DESC"
        )?;
        let charts = stmt.query_map([], |row: &rusqlite::Row| {
            Ok(ChartRecord {
                id: row.get(0)?,
                title: row.get(1)?,
                chart_type: row.get(2)?,
                plotly_json: row.get(3)?,
                config_json: row.get(4)?,
                created_at: row.get(5)?,
            })
        })?.collect::<Result<Vec<_>, _>>()?;
        Ok(charts)
    }) {
        Ok(data) => BaseResponse::ok(data),
        Err(e) => BaseResponse::err(e),
    }
}

#[tauri::command]
pub fn sciplot_delete_chart(chart_id: String) -> BaseResponse<()> {
    match db::with_db(|conn| {
        conn.execute("DELETE FROM sciplot_charts WHERE id = ?1", rusqlite::params![chart_id])?;
        Ok(())
    }) {
        Ok(_) => BaseResponse::ok(()),
        Err(e) => BaseResponse::err(e),
    }
}
#[tauri::command]
pub async fn sciplot_execute(
    code: String,
    prompt: Option<String>,
    python_service: tauri::State<'_, crate::services::python::PythonService>,
) -> Result<BaseResponse<serde_json::Value>, String> {
    let payload = serde_json::json!({
        "code": code,
        "prompt": prompt
    });

    match python_service
        .call_python_api("POST", "/sciplot/execute", Some(payload))
        .await {
            Ok(val) => Ok(BaseResponse::ok(val)),
            Err(e) => Ok(BaseResponse::err(e.to_string())),
        }
}
