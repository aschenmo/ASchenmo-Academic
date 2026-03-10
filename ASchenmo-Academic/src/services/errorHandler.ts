/**
 * errorHandler.ts
 * Centralized error classification, formatting, and reporting utility.
 *
 * Usage:
 *   import { handleError, AppError, ErrorCategory } from '../services/errorHandler';
 *   // In a catch block:
 *   handleError(err, { context: 'ChatView.handleSend', notify: addNotification });
 */

// ─── Error Category ─────────────────────────────────────────
export type ErrorCategory =
    | 'network'       // HTTP / fetch failure, timeout
    | 'auth'          // 401 / 403 / invalid API key
    | 'rate_limit'    // 429
    | 'llm'           // LLM provider error (500, model not found, etc.)
    | 'ipc'           // Tauri invoke / emit failure
    | 'parse'         // JSON parse, SSE parse, schema mismatch
    | 'validation'    // User input validation
    | 'io'            // File read/write, DB
    | 'unknown';      // Fallback

export interface AppError {
    category: ErrorCategory;
    title: string;
    message: string;
    /** Original error object if available */
    raw?: unknown;
    /** Whether the error is recoverable (can retry) */
    recoverable: boolean;
}

// ─── Notification shape (matches useAppStore) ───────────────
interface NotifyFn {
    (opts: { type: 'error' | 'warning' | 'info' | 'success'; title: string; message: string }): void;
}

interface HandleErrorOpts {
    /** Calling context for structured logging */
    context?: string;
    /** Pass addNotification to auto-show toast */
    notify?: NotifyFn;
    /** Override auto-detected title */
    title?: string;
    /** Suppress console.error */
    silent?: boolean;
}

// ─── Classification ─────────────────────────────────────────
function classifyError(err: unknown): AppError {
    // TypeError: Failed to fetch, AbortError, network issues
    if (err instanceof TypeError && /fetch|network|aborted/i.test(err.message)) {
        return {
            category: 'network',
            title: '网络连接失败',
            message: '无法连接到服务器，请检查网络或代理设置。',
            raw: err,
            recoverable: true,
        };
    }

    // DOMException: AbortError (user-initiated cancellation)
    if (err instanceof DOMException && err.name === 'AbortError') {
        return {
            category: 'network',
            title: '请求已取消',
            message: '操作已被用户取消。',
            raw: err,
            recoverable: true,
        };
    }

    // Standard Error with HTTP status info
    if (err instanceof Error) {
        const msg = err.message;

        // Auth errors
        if (/401|403|unauthorized|forbidden|invalid.*key/i.test(msg)) {
            return {
                category: 'auth',
                title: '认证失败',
                message: 'API Key 无效或已过期，请前往设置检查。',
                raw: err,
                recoverable: false,
            };
        }

        // Rate limit
        if (/429|rate.?limit|too many requests|quota/i.test(msg)) {
            return {
                category: 'rate_limit',
                title: '请求限流',
                message: '当前请求过于频繁，请稍后再试或切换模型。',
                raw: err,
                recoverable: true,
            };
        }

        // LLM / model errors
        if (/500|502|503|504|model.*not.*found|context.*length|token/i.test(msg)) {
            return {
                category: 'llm',
                title: 'AI 服务异常',
                message: msg.length > 200 ? msg.slice(0, 200) + '…' : msg,
                raw: err,
                recoverable: true,
            };
        }

        // IPC errors
        if (/invoke|ipc|tauri|command/i.test(msg)) {
            return {
                category: 'ipc',
                title: 'IPC 通信失败',
                message: msg,
                raw: err,
                recoverable: true,
            };
        }

        // Parse errors
        if (/json|parse|syntax|unexpected token/i.test(msg)) {
            return {
                category: 'parse',
                title: '数据解析失败',
                message: msg.length > 200 ? msg.slice(0, 200) + '…' : msg,
                raw: err,
                recoverable: false,
            };
        }

        // General error
        return {
            category: 'unknown',
            title: '操作失败',
            message: msg.length > 300 ? msg.slice(0, 300) + '…' : msg,
            raw: err,
            recoverable: true,
        };
    }

    // Non-Error thrown value
    return {
        category: 'unknown',
        title: '未知错误',
        message: String(err),
        raw: err,
        recoverable: true,
    };
}

// ─── Main handler ───────────────────────────────────────────
export function handleError(err: unknown, opts: HandleErrorOpts = {}): AppError {
    const classified = classifyError(err);

    // Override title if provided
    if (opts.title) classified.title = opts.title;

    // Structured console logging
    if (!opts.silent) {
        const ctx = opts.context ? `[${opts.context}] ` : '';
        console.error(`${ctx}[${classified.category}] ${classified.title}: ${classified.message}`, classified.raw);
    }

    // Auto-show notification
    if (opts.notify) {
        opts.notify({
            type: classified.category === 'rate_limit' ? 'warning' : 'error',
            title: classified.title,
            message: classified.message,
        });
    }

    return classified;
}

// ─── Utility: wrap async function with error handling ───────
export function withErrorHandler<T extends (...args: any[]) => Promise<any>>(
    fn: T,
    opts: HandleErrorOpts,
): (...args: Parameters<T>) => Promise<ReturnType<T> | undefined> {
    return async (...args: Parameters<T>) => {
        try {
            return await fn(...args);
        } catch (err) {
            handleError(err, opts);
            return undefined;
        }
    };
}
