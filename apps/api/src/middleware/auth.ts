import type { MiddlewareHandler } from 'hono';
import { AppHttpError } from '../errors.ts';
import type { AuthAdapter } from '../security/auth-adapter.ts';
import type { AppVariables } from './request-id.ts';

export function extractBearerToken(authorizationHeader: string | undefined): string {
  if (!authorizationHeader) {
    throw new AppHttpError('AUTH_REQUIRED', 401, '인증 토큰이 필요합니다.');
  }
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  const token = match?.[1]?.trim();
  if (!token) {
    throw new AppHttpError('INVALID_AUTH_HEADER', 401, '올바른 Bearer 인증 헤더가 필요합니다.');
  }
  return token;
}

export function createAppCheckMiddleware(
  authAdapter: AuthAdapter,
): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    const appCheckToken = c.req.header('X-Firebase-AppCheck');
    await authAdapter.verifyAppCheckToken(appCheckToken);
    await next();
  };
}

export function createFirebaseAuthMiddleware(
  authAdapter: AuthAdapter,
): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    const appCheckToken = c.req.header('X-Firebase-AppCheck');
    await authAdapter.verifyAppCheckToken(appCheckToken);
    const idToken = extractBearerToken(c.req.header('Authorization'));
    const verifiedAuth = await authAdapter.verifyIdToken(idToken, true);
    c.set('verifiedAuth', verifiedAuth);
    await next();
  };
}
