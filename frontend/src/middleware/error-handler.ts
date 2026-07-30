import type { ErrorHandler } from 'hono';
import type { Env, AppVariables } from '../env';
import { AppError } from '../lib/errors';

export const errorHandler: ErrorHandler<{
  Bindings: Env;
  Variables: AppVariables;
}> = (err, c) => {
  const requestId = c.get('requestId') ?? c.req.header('X-Request-Id') ?? 'unknown';

  if (err instanceof AppError) {
    if (err.retryAfter != null) {
      c.header('Retry-After', String(err.retryAfter));
    }
    return c.json(err.toJSON(), err.status as 400);
  }

  // Zod / validation style
  if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'ZodError') {
    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: { issues: (err as { issues?: unknown }).issues ?? String(err) },
        },
      },
      422,
    );
  }

  console.error(
    JSON.stringify({
      level: 'error',
      request_id: requestId,
      message: err instanceof Error ? err.message : String(err),
      // never dump secrets; stack only server-side
      stack: err instanceof Error ? err.stack : undefined,
    }),
  );

  const isProd = c.env.ENVIRONMENT === 'production';
  return c.json(
    {
      error: {
        code: 'INTERNAL_ERROR',
        message: isProd ? 'Internal server error' : err instanceof Error ? err.message : 'Unknown error',
        details: { request_id: requestId },
      },
    },
    500,
  );
};
