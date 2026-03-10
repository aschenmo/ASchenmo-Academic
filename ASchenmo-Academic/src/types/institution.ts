export interface InstitutionConfig {
    id: string;
    name: string;
    login_url: string;
    database_url: string;
    proxy_prefix?: string;
}

export interface CookieImportResult {
    success: boolean;
    message: string;
    cookie_count: number;
}
