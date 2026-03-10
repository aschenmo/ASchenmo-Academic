import { invoke } from '@tauri-apps/api/core';
import { type InstitutionConfig, type CookieImportResult } from '../types/institution';
import { type BaseResponse } from './tauri-client';

export async function openInstitutionLogin(config: InstitutionConfig) {
    await invoke('institution_login_open_browser', { config });
}

export async function importCookies(config: InstitutionConfig, netscapeText: string) {
    // Rust returns BaseResponse<CookieImportResult>
    const res = await invoke<BaseResponse<CookieImportResult>>('institution_import_cookies', {
        config,
        netscapeCookieText: netscapeText,
    });
    if (!res.success) throw new Error(res.error || '解析 Cookie 失败');
    return res.data!;
}

export async function testCookies(config: InstitutionConfig) {
    const res = await invoke<BaseResponse<boolean>>('institution_test_cookies', { config });
    if (!res.success) throw new Error(res.error || '验证失败');
    return res.data!;
}

export async function authenticatedRequest(url: string, configId: string) {
    const res = await invoke<BaseResponse<string>>('make_authenticated_request', { url, configId });
    if (!res.success) throw new Error(res.error || '请求失败');
    return res.data!;
}
