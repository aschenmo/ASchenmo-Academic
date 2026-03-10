use reqwest::{Client, Method};
use serde_json::Value;

pub struct PythonService {
    base_url: String,
    client: Client,
}

impl PythonService {
    pub fn new() -> Self {
        let base_url = std::env::var("PYTHON_SERVICE_URL")
            .unwrap_or_else(|_| "http://127.0.0.1:8765".to_string());
        let client = Client::new();
        Self { base_url, client }
    }

    pub async fn call_python_api(
        &self,
        method: &str,
        path: &str,
        payload: Option<Value>,
    ) -> Result<Value, String> {
        let method = Method::from_bytes(method.as_bytes())
            .map_err(|e| format!("Invalid HTTP method '{}': {}", method, e))?;

        let base = self.base_url.trim_end_matches('/');
        let endpoint = format!("{}/{}", base, path.trim_start_matches('/'));

        let mut req = self.client.request(method, endpoint);
        if let Some(body) = payload {
            req = req.json(&body);
        }

        let resp = req.send().await.map_err(|e| e.to_string())?;
        let status = resp.status();

        if !status.is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Python API returned {}: {}", status, body));
        }

        resp.json::<Value>().await.map_err(|e| e.to_string())
    }
}
