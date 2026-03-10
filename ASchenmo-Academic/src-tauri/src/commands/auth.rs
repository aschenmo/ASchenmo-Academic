/**
 * commands/auth.rs — OAuth2/Keyring authentication stub commands.
 *
 * These are placeholder interfaces for Phase 1.6 institution authentication.
 * Currently return "not implemented" errors.
 */

use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct AuthToken {
    pub token: Option<String>,
    pub expires_at: Option<String>,
    pub institution: Option<String>,
    pub authenticated: bool,
}

impl AuthToken {
    fn unauthenticated() -> Self {
        Self {
            token: None,
            expires_at: None,
            institution: None,
            authenticated: false,
        }
    }
}

/// Stub: initiate OAuth2 login flow.
#[tauri::command]
pub fn auth_login(_institution_id: Option<String>) -> Result<AuthToken, String> {
    // TODO Phase 1.6: Implement OAuth2 flow with tauri-plugin-oauth
    // 1. Open browser to institution's auth endpoint
    // 2. Handle redirect callback
    // 3. Store token in system keyring
    Err("Authentication not yet implemented. This feature will be available in a future update.".into())
}

/// Stub: log out and clear stored tokens.
#[tauri::command]
pub fn auth_logout() -> Result<AuthToken, String> {
    // TODO Phase 1.6: Clear token from system keyring
    Ok(AuthToken::unauthenticated())
}

/// Stub: get the current authentication state.
#[tauri::command]
pub fn auth_get_token() -> AuthToken {
    // TODO Phase 1.6: Read token from system keyring, check expiry
    AuthToken::unauthenticated()
}
