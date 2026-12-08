import {
  recoveryCompleteRequestSchema,
  recoveryRedeemRequestSchema,
} from '@pilgrim/schemas';
import { Hono } from 'hono';
import { AppHttpError } from '../errors.ts';
import {
  createAppCheckMiddleware,
  createFirebaseAuthMiddleware,
} from '../middleware/auth.ts';
import type { AppVariables } from '../middleware/request-id.ts';
import type { AuthAdapter } from '../security/auth-adapter.ts';
import type { AccountService } from '../services/account-service.ts';

async function parseJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppHttpError('INVALID_JSON', 400, '올바른 JSON 요청 본문이 필요합니다.');
  }
}

export function createRecoveryRoutes(options: {
  authAdapter: AuthAdapter;
  accountService: AccountService;
}) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const appCheckOnly = createAppCheckMiddleware(options.authAdapter);
  const authMiddleware = createFirebaseAuthMiddleware(options.authAdapter);

  routes.post('/redeem', appCheckOnly, async (c) => {
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = recoveryRedeemRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('RECOVERY_FAILED', 400, '복구키를 확인할 수 없습니다.');
    }

    const forwardedFor = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    const rateLimitKey = forwardedFor || c.req.header('user-agent') || 'local-client';

    const body = await options.accountService.redeemRecoveryKey({
      payload: parsed.data,
      rateLimitKey,
    });
    c.header('Cache-Control', 'no-store');
    return c.json(body);
  });

  routes.post('/complete', authMiddleware, async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '새 익명 인증 세션이 필요합니다.');
    }

    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = recoveryCompleteRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '올바른 복구 세션 요청이 아닙니다.');
    }

    const body = await options.accountService.completeRecoveryD3(verifiedAuth, parsed.data);
    c.header('Cache-Control', 'no-store');
    return c.json(body);
  });

  return routes;
}
