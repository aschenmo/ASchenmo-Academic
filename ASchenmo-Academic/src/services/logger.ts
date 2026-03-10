/**
 * logger.ts
 * Structured logger for the ASchenmo Academic frontend.
 *
 * Provides namespaced, level-based logging with structured metadata.
 * In production, suppresses debug/info and formats for persistence.
 * In development, outputs rich, colorized console messages.
 *
 * Usage:
 *   import { createLogger } from '../services/logger';
 *   const log = createLogger('ChatView');
 *   log.info('Message sent', { sessionId, model });
 *   log.error('Send failed', { err: error.message });
 */

// ─── Log levels ─────────────────────────────────────────────
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
};

/** Minimum level to log — defaults to 'debug' in dev, 'warn' in prod */
const MIN_LEVEL: LogLevel = import.meta.env.DEV ? 'debug' : 'warn';

// ─── Structured log entry ───────────────────────────────────
export interface LogEntry {
    ts: string;
    level: LogLevel;
    ns: string;
    msg: string;
    data?: Record<string, unknown>;
}

// ─── In-memory ring buffer for recent logs ──────────────────
const LOG_BUFFER_SIZE = 200;
const logBuffer: LogEntry[] = [];

/** Get recent log entries (most recent first) */
export function getRecentLogs(count = 50): LogEntry[] {
    return logBuffer.slice(-count).reverse();
}

/** Get recent log entries filtered by level */
export function getLogsByLevel(level: LogLevel, count = 50): LogEntry[] {
    return logBuffer
        .filter(e => LEVEL_PRIORITY[e.level] >= LEVEL_PRIORITY[level])
        .slice(-count)
        .reverse();
}

// ─── Console styling ────────────────────────────────────────
const LEVEL_STYLES: Record<LogLevel, string> = {
    debug: 'color:#8b9dc3;font-weight:normal',
    info: 'color:#3b82f6;font-weight:bold',
    warn: 'color:#eab308;font-weight:bold',
    error: 'color:#ef4444;font-weight:bold',
};

const NS_STYLE = 'color:#a78bfa;font-weight:bold';

// ─── Logger class ───────────────────────────────────────────
class Logger {
    constructor(private ns: string) { }

    debug(msg: string, data?: Record<string, unknown>) { this.log('debug', msg, data); }
    info(msg: string, data?: Record<string, unknown>) { this.log('info', msg, data); }
    warn(msg: string, data?: Record<string, unknown>) { this.log('warn', msg, data); }
    error(msg: string, data?: Record<string, unknown>) { this.log('error', msg, data); }

    /** Time an async operation and log its duration */
    async time<T>(label: string, fn: () => Promise<T>): Promise<T> {
        const start = performance.now();
        try {
            const result = await fn();
            const ms = Math.round(performance.now() - start);
            this.info(`${label} completed`, { durationMs: ms });
            return result;
        } catch (err) {
            const ms = Math.round(performance.now() - start);
            this.error(`${label} failed`, { durationMs: ms, error: String(err) });
            throw err;
        }
    }

    private log(level: LogLevel, msg: string, data?: Record<string, unknown>) {
        if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[MIN_LEVEL]) return;

        const entry: LogEntry = {
            ts: new Date().toISOString(),
            level,
            ns: this.ns,
            msg,
            data,
        };

        // Push to ring buffer
        logBuffer.push(entry);
        if (logBuffer.length > LOG_BUFFER_SIZE) {
            logBuffer.shift();
        }

        // Console output
        const consoleFn = level === 'error' ? console.error
            : level === 'warn' ? console.warn
                : level === 'debug' ? console.debug
                    : console.info;

        if (import.meta.env.DEV) {
            // Rich colorized output in development
            const prefix = `%c[${this.ns}]%c [${level.toUpperCase()}]`;
            if (data && Object.keys(data).length > 0) {
                consoleFn(prefix, NS_STYLE, LEVEL_STYLES[level], msg, data);
            } else {
                consoleFn(prefix, NS_STYLE, LEVEL_STYLES[level], msg);
            }
        } else {
            // JSON-structured output in production
            consoleFn(JSON.stringify(entry));
        }
    }
}

// ─── Factory ────────────────────────────────────────────────
const loggerCache = new Map<string, Logger>();

/** Create or retrieve a namespaced logger */
export function createLogger(namespace: string): Logger {
    let logger = loggerCache.get(namespace);
    if (!logger) {
        logger = new Logger(namespace);
        loggerCache.set(namespace, logger);
    }
    return logger;
}
