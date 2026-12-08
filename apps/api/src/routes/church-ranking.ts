import { updateMyChurchRequestSchema } from '@pilgrim/schemas';
import { Hono } from 'hono';
import { AppHttpError } from '../errors.ts';
import { createFirebaseAuthMiddleware } from '../middleware/auth.ts';
import type { AppVariables } from '../middleware/request-id.ts';
import type { AuthAdapter } from '../security/auth-adapter.ts';
import type { AccountService } from '../services/account-service.ts';
import type { ChurchRankingService } from '../services/church-ranking-service.ts';

async function parseJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppHttpError('INVALID_JSON', 400, '올바른 JSON 요청 본문이 필요합니다.');
  }
}

export function createChurchRankingRoutes(options: {
  authAdapter: AuthAdapter;
  accountService: AccountService;
  churchRankingService: ChurchRankingService;
}) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const authMiddleware = createFirebaseAuthMiddleware(options.authAdapter);

  routes.get('/churches', async (c) => {
    const query = c.req.query('q');
    const regionCode = c.req.query('regionCode');
    const rawLimit = Number(c.req.query('limit') ?? '30');
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 30;
    const items = await options.churchRankingService.searchChurches({
      query,
      regionCode,
      limit,
    });
    return c.json({ items });
  });

  routes.get('/rankings/:seasonId', async (c) => {
    const seasonId = c.req.param('seasonId');
    const rawLimit = Number(c.req.query('limit') ?? '20');
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 50 ? rawLimit : 20;
    const cursor = c.req.query('cursor');

    const result = await options.churchRankingService.getPublicRankings({
      seasonId,
      limit,
      cursor,
    });
    return c.json(result);
  });

  routes.get('/me/church', authMiddleware, async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    const { user } = await options.accountService.resolveAuthenticatedAccount(verifiedAuth);
    const result = await options.churchRankingService.getMyChurch(user.id);
    return c.json(result);
  });

  routes.patch('/me/church', authMiddleware, async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    const { user } = await options.accountService.resolveAuthenticatedAccount(verifiedAuth);
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = updateMyChurchRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError(
        'VALIDATION_ERROR',
        400,
        '소속 교회 또는 랭킹 참여 설정 형식이 올바르지 않습니다.',
      );
    }

    const result = await options.churchRankingService.updateMyChurch(user.id, parsed.data);
    return c.json(result);
  });

  return routes;
}
