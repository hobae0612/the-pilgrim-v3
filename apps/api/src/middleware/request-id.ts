import { randomUUID } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import type { VerifiedAuthToken } from '../security/auth-adapter.ts';

export interface AppVariables {
  requestId: string;
  verifiedAuth?: VerifiedAuthToken;
}

export const requestIdMiddleware: MiddlewareHandler<{ Variables: AppVariables }> = async (
  c,
  next,
) => {
  const incoming = c.req.header('x-request-id');
  const requestId =
    incoming && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  c.set('requestId', requestId);
  c.header('X-Request-Id', requestId);
  await next();
};
