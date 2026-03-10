/**
 * BaseResponse / PaginatedResponse — Shared TypeScript types
 * mirroring the Rust response structures.
 */

export interface BaseResponse<T> {
    success: boolean;
    data?: T;
    error?: string;
    timestamp: string;
    request_id: string;
    timeoutMs?: number;
}

export interface PaginatedResponse<T> extends BaseResponse<T> {
    total: number;
    page: number;
    page_size: number;
}

/** Application configuration from Rust backend */
export interface AppConfig {
    version: string;
    data_dir: string;
    available_providers: string[];
    available_models: Record<string, string[]>;
    institution_supported: string[];
}

/** Auth session (keyring-backed) */
export interface AuthSession {
    institution_token: string;
    device_fingerprint: string;
    expires_at: string;
    provider: string;
}
