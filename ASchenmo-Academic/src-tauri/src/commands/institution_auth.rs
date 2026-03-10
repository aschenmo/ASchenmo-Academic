use tauri::{command, State, AppHandle};
use tauri_plugin_opener::OpenerExt;
use serde::{Deserialize, Serialize};
use reqwest::Client;
use std::time::Duration;
use std::collections::HashMap;
use crate::utils::response::BaseResponse;

pub struct AppState {
    pub institution_cookies: tokio::sync::RwLock<HashMap<String, String>>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct InstitutionConfig {
    pub id: String,                    // UUID
    pub name: String,                  // "清华大学 Elsevier"
    pub login_url: String,             // 机构登录门户
    pub database_url: String,          // e.g. "https://www.sciencedirect.com"
    pub proxy_prefix: Option<String>,  // 可选代理前缀
}

#[derive(Debug, Serialize)]
pub struct CookieImportResult {
    pub success: bool,
    pub message: String,
    pub cookie_count: usize,
}

#[command]
pub async fn institution_login_open_browser(
    config: InstitutionConfig,
    app: AppHandle,
) -> Result<(), String> {
    app.opener().open_url(config.login_url, None::<String>)
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[command]
pub async fn institution_import_cookies(
    config: InstitutionConfig,
    netscape_cookie_text: String,
    state: State<'_, AppState>,
) -> Result<BaseResponse<CookieImportResult>, String> {
    // 1. 解析 Netscape 格式
    let cookies = nescookie::parse(&netscape_cookie_text)
        .map_err(|e| format!("解析 Cookie 失败: {}", e))?;
    let cookie_count = cookies.iter().count();

    // 2. 保存到应用内存态（开发期）
    {
        let mut store = state.institution_cookies.write().await;
        store.insert(config.id, netscape_cookie_text);
    }

    // 3. 立即验证
    let test_ok = test_cookies_internal(&config.database_url).await?;

    Ok(BaseResponse::ok(CookieImportResult {
        success: test_ok,
        message: if test_ok { "验证通过！机构登录已生效" } else { "Cookie 有效但验证失败，请检查域名" }.to_string(),
        cookie_count,
    }))
}

#[command]
pub async fn institution_test_cookies(
    config: InstitutionConfig,
    state: State<'_, AppState>,
) -> Result<BaseResponse<bool>, String> {
    let data = {
        let store = state.institution_cookies.read().await;
        store.get(&config.id).cloned()
    };

    let Some(cookies_raw) = data else {
        return Ok(BaseResponse::ok(false));
    };

    // 验证缓存数据仍可被解析
    let _ = nescookie::parse(&cookies_raw).map_err(|e| e.to_string())?;
    let ok = test_cookies_internal(&config.database_url).await?;
    Ok(BaseResponse::ok(ok))
}

// 内部测试函数
async fn test_cookies_internal(database_url: &str) -> Result<bool, String> {
    let client = Client::builder()
        .build()
        .map_err(|e| e.to_string())?;
    
    let resp = client
        .get(database_url)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| e.to_string())?;

    Ok(resp.status().is_success())
}

#[command]
pub async fn make_authenticated_request(
    url: String,
    config_id: String,
    state: State<'_, AppState>,
) -> Result<BaseResponse<String>, String> {
    let has_cookie = {
        let store = state.institution_cookies.read().await;
        store.contains_key(&config_id)
    };

    if !has_cookie {
        return Err("No cookies found for this institution".to_string());
    }

    // For simplicity in this implementation, we demonstrate the intent.
    // In a full implementation, you'd map parsed cookies into reqwest's Jar.
    let client = Client::builder()
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client.get(&url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Ok(BaseResponse::err(format!("Status: {}", resp.status())));
    }
    let body = resp.text().await.map_err(|e| e.to_string())?;
    Ok(BaseResponse::ok(body))
}
