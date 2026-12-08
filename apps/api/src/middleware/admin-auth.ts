import type { MiddlewareHandler } from 'hono';
import { AppHttpError } from '../errors.ts';
import { extractBearerToken } from './auth.ts';
import type { AppVariables } from './request-id.ts';
import type { AuthAdapter } from '../security/auth-adapter.ts';

const ADMIN_REAUTH_WINDOW_SEC = 15 * 60;

export function parseAdminAllowlist(raw = process.env['PILGRIM_ADMIN_ALLOWLIST_UIDS']): Set<string> {
  if (!raw) {
    return new Set<string>();
  }
  const set = new Set<string>();
  for (const item of raw.split(',')) {
    const trimmed = item.trim();
    if (trimmed.length > 0) {
      set.add(trimmed);
    }
  }
  return set;
}

export interface AdminAuthMiddlewareOptions {
  authAdapter: AuthAdapter;
  environment: string;
  adminAllowlistUids?: ReadonlySet<string> | undefined;
  now?: (() => Date) | undefined;
}

/**
 * §24.1 단일 관리자 보안 경계:
 * - 운영 환경에서 App Check debug token 유입 차단
 * - 익명 인증 및 Custom Token 차단
 * - 관리자 allowlist UID 일치 검증 (하드코딩 금지)
 * - Firebase Auth 2단계 MFA 클레임(`sign_in_second_factor`) 필수 검증
 * - 최근 15분 이내 재인증 확인
 */
export function createAdminAuthMiddleware(
  options: AdminAuthMiddlewareOptions,
): MiddlewareHandler<{ Variables: AppVariables }> {
  const allowlist = options.adminAllowlistUids ?? parseAdminAllowlist();
  const now = options.now ?? (() => new Date());

  return async (c, next) => {
    if (options.environment === 'production' && c.req.header('X-Firebase-AppCheck-Debug')) {
      throw new AppHttpError(
        'DEBUG_TOKEN_FORBIDDEN_IN_PROD',
        403,
        '운영 환경에서는 디버그 App Check 토큰을 사용할 수 없습니다.',
      );
    }

    const appCheckToken = c.req.header('X-Firebase-AppCheck');
    await options.authAdapter.verifyAppCheckToken(appCheckToken);

    const idToken = extractBearerToken(c.req.header('Authorization'));
    const verifiedAuth = await options.authAdapter.verifyIdToken(idToken, true);

    if (verifiedAuth.signInProvider === 'anonymous' || verifiedAuth.signInProvider === 'custom') {
      throw new AppHttpError(
        'ADMIN_ANONYMOUS_FORBIDDEN',
        403,
        '관리자 콘솔은 익명 또는 Custom Token 세션을 허용하지 않습니다.',
      );
    }

    if (!allowlist.has(verifiedAuth.uid)) {
      throw new AppHttpError('ADMIN_FORBIDDEN', 403, '관리자 권한이 없는 계정입니다.');
    }

    if (!verifiedAuth.mfaSecondFactor || verifiedAuth.mfaSecondFactor.trim().length === 0) {
      throw new AppHttpError(
        'ADMIN_MFA_REQUIRED',
        403,
        '관리자 작업에는 2단계 인증(MFA)이 완료된 세션이 필요합니다.',
      );
    }

    const nowSec = Math.floor(now().getTime() / 1000);
    if (nowSec - verifiedAuth.authTimeSec > ADMIN_REAUTH_WINDOW_SEC) {
      throw new AppHttpError(
        'ADMIN_REAUTH_REQUIRED',
        401,
        '보안을 위해 최근 15분 이내 재인증이 필요합니다.',
      );
    }

    c.set('verifiedAuth', verifiedAuth);
    await next();
  };
}
