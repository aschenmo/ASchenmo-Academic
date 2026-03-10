use serde::Serialize;
use uuid::Uuid;

/// Unified response structure for all IPC commands.
/// Mirrors the frontend `BaseResponse<T>` TypeScript interface.
#[derive(Serialize, Clone, Debug)]
pub struct BaseResponse<T: Serialize> {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub timestamp: String,
    pub request_id: String,
}

impl<T: Serialize> BaseResponse<T> {
    pub fn ok(data: T) -> Self {
        Self {
            success: true,
            data: Some(data),
            error: None,
            timestamp: chrono::Utc::now().to_rfc3339(),
            request_id: Uuid::new_v4().to_string(),
        }
    }

    pub fn err(message: impl Into<String>) -> Self {
        Self {
            success: false,
            data: None,
            error: Some(message.into()),
            timestamp: chrono::Utc::now().to_rfc3339(),
            request_id: Uuid::new_v4().to_string(),
        }
    }
}

/// Paginated response extending BaseResponse
#[derive(Serialize, Clone, Debug)]
pub struct PaginatedResponse<T: Serialize> {
    #[serde(flatten)]
    pub base: BaseResponse<T>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

impl<T: Serialize> PaginatedResponse<T> {
    pub fn ok(data: T, total: i64, page: i64, page_size: i64) -> Self {
        Self {
            base: BaseResponse::ok(data),
            total,
            page,
            page_size,
        }
    }
}
