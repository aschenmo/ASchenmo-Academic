export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'TASK_NO_HEALTHY_PROVIDER'
  | 'UPSTREAM_ERROR'
  | 'APPROVAL_REQUIRED'
  | 'CONFLICT'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: Record<string, unknown>;
  readonly retryAfter?: number;

  constructor(
    code: ErrorCode,
    message: string,
    options?: {
      status?: number;
      details?: Record<string, unknown>;
      retryAfter?: number;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.code = code;
    this.status = options?.status ?? defaultStatus(code);
    this.details = options?.details ?? {};
    this.retryAfter = options?.retryAfter;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details,
      },
    };
  }
}

function defaultStatus(code: ErrorCode): number {
  switch (code) {
    case 'UNAUTHORIZED':
      return 401;
    case 'FORBIDDEN':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'CONFLICT':
    case 'APPROVAL_REQUIRED':
      return 409;
    case 'VALIDATION_ERROR':
      return 422;
    case 'RATE_LIMITED':
      return 429;
    case 'TASK_NO_HEALTHY_PROVIDER':
      return 503;
    case 'UPSTREAM_ERROR':
      return 502;
    default:
      return 500;
  }
}

export class NoHealthyProviderError extends AppError {
  constructor(message = 'No healthy provider available', retryAfter = 60) {
    super('TASK_NO_HEALTHY_PROVIDER', message, {
      status: 503,
      retryAfter,
    });
    this.name = 'NoHealthyProviderError';
  }
}

export class UpstreamError extends AppError {
  constructor(
    message: string,
    options?: { status?: number; details?: Record<string, unknown>; cause?: unknown },
  ) {
    super('UPSTREAM_ERROR', message, {
      status: options?.status ?? 502,
      details: options?.details,
      cause: options?.cause,
    });
    this.name = 'UpstreamError';
  }
}
