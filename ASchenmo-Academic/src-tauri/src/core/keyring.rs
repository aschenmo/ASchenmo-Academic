use std::sync::Mutex;
use std::collections::HashMap;
use crate::utils::response::BaseResponse;

lazy_static::lazy_static! {
    static ref KEY_INDICES: Mutex<HashMap<String, usize>> = Mutex::new(HashMap::new());
}

/// Get API key for a search provider from keyring
pub fn get_api_key(provider: &str) -> Result<String, String> {
    // For now, use environment variables as fallback
    // TODO: Integrate with tauri-plugin-keyring when available
    let env_key = format!("{}_API_KEY", provider.to_uppercase());
    std::env::var(&env_key)
        .map_err(|_| format!("API key not found for provider: {}", provider))
}

/// Get next API key from a pool of keys (for load balancing)
pub fn get_next_api_key(provider: &str, keys: &[String]) -> Result<String, String> {
    if keys.is_empty() {
        return Err(format!("No API keys configured for {}", provider));
    }
    
    let mut indices = KEY_INDICES.lock().unwrap();
    let index = indices.entry(provider.to_string()).or_insert(0);
    
    let key = keys[*index % keys.len()].clone();
    *index += 1;
    
    Ok(key)
}

/// Set API key for a search provider (store in keyring)
#[tauri::command]
pub async fn set_search_api_key(
    provider: String,
    api_key: String,
) -> Result<BaseResponse<()>, String> {
    // TODO: Implement actual keyring storage
    // For now, just validate the input
    if api_key.is_empty() {
        return Err("API key cannot be empty".to_string());
    }
    
    // Log with masking
    let masked = if api_key.len() > 8 {
        format!("{}...{}", &api_key[..4], &api_key[api_key.len()-4..])
    } else {
        "****".to_string()
    };
    println!("Saved API key for {}: {}", provider, masked);
    
    Ok(BaseResponse::ok(()))
}

/// Get API key for a search provider
#[tauri::command]
pub async fn get_search_api_key(provider: String) -> Result<BaseResponse<String>, String> {
    match get_api_key(&provider) {
        Ok(key) => Ok(BaseResponse::ok(key)),
        Err(e) => Ok(BaseResponse::err(&e)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    
    #[test]
    fn test_api_key_rotation() {
        let keys = vec!["key1".to_string(), "key2".to_string(), "key3".to_string()];
        
        let key1 = get_next_api_key("test_provider", &keys).unwrap();
        let key2 = get_next_api_key("test_provider", &keys).unwrap();
        let key3 = get_next_api_key("test_provider", &keys).unwrap();
        let key4 = get_next_api_key("test_provider", &keys).unwrap();
        
        assert_eq!(key1, "key1");
        assert_eq!(key2, "key2");
        assert_eq!(key3, "key3");
        assert_eq!(key4, "key1"); // Should cycle back
    }
    
    #[test]
    fn test_empty_keys() {
        let keys: Vec<String> = vec![];
        let result = get_next_api_key("test", &keys);
        assert!(result.is_err());
    }
}
