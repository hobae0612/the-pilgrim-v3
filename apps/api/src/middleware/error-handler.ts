import type { ApiErrorResponse } from '@pilgrim/types';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppVariables } from './request-id.ts';

export function jsonError(
  c: Context<{ Variables: AppVariables }>,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  retryable = false,
) {
  const body: ApiErrorResponse = {
    error: {
      code,
      message,
      requestId: c.get('requestId') ?? 'unknown',
      retryable,
    },
  };
  return c.json(body, status);
}
