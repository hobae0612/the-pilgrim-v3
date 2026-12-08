import {
  approveIdentityRequestSchema,
  createMeRequestSchema,
} from '@pilgrim/schemas';
import type { HighlightDto, UserExportResponse } from '@pilgrim/types';
import { Hono } from 'hono';
import { AppHttpError } from '../errors.ts';
import { createFirebaseAuthMiddleware } from '../middleware/auth.ts';
import type { AppVariables } from '../middleware/request-id.ts';
import type { AuthAdapter } from '../security/auth-adapter.ts';
import type { AccountService } from '../services/account-service.ts';
import type { HighlightService } from '../services/highlight-service.ts';
import type { ReadingService } from '../services/reading-service.ts';

async function parseJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppHttpError('INVALID_JSON', 400, '올바른 JSON 요청 본문이 필요합니다.');
  }
}

export function createAccountRoutes(options: {
  authAdapter: AuthAdapter;
  accountService: AccountService;
  readingService?: ReadingService | undefined;
  highlightService?: HighlightService | undefined;
}) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const authMiddleware = createFirebaseAuthMiddleware(options.authAdapter);

  routes.use('*', authMiddleware);

  routes.post('/', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }

    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = createMeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError(
        'VALIDATION_ERROR',
        400,
        '만 14세 이상 확인 및 필수 동의 항목을 확인해 주세요.',
      );
    }

    const result = await options.accountService.createOrGetAccount(verifiedAuth, parsed.data);
    return c.json(result.body, result.created ? 201 : 200);
  });

  routes.get('/', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }

    const body = await options.accountService.getMe(verifiedAuth);
    return c.json(body);
  });

  routes.post('/identity/approve', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }

    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = approveIdentityRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, 'Google ID 토큰이 필요합니다.');
    }

    const body = await options.accountService.approveGoogleIdentity(
      verifiedAuth,
      parsed.data.googleIdToken,
    );
    return c.json(body);
  });

  routes.post('/recovery-key/rotate', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }

    const body = await options.accountService.rotateRecoveryKey(verifiedAuth);
    c.header('Cache-Control', 'no-store');
    return c.json(body, 201);
  });

  routes.post('/deletion-requests', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }

    const body = await options.accountService.requestAccountDeletion(verifiedAuth);
    c.header('Cache-Control', 'no-store');
    return c.json(body, 202);
  });

  routes.get('/export', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    if (!options.readingService || !options.highlightService) {
      throw new AppHttpError('EXPORT_UNAVAILABLE', 503, '내보내기 서비스를 초기화할 수 없습니다.');
    }

    options.accountService.assertRecentAuthToken(verifiedAuth);
    const { user } = await options.accountService.resolveAuthenticatedAccount(verifiedAuth, {
      allowInitialIdentityApproval: true,
    });

    const [pilgrimageList, progressRes, inventoryRes] = await Promise.all([
      options.readingService.listPilgrimages(user.id, user.currentPilgrimageId),
      options.readingService.getMyProgress(user.id, user.currentPilgrimageId),
      options.readingService.getMyInventory(user.id),
    ]);

    const highlights: HighlightDto[] = [];
    let cursor: string | undefined;
    for (let pageCount = 0; pageCount < 50; pageCount++) {
      const page = await options.highlightService.listHighlights({
        userId: user.id,
        sort: 'CANONICAL',
        filters: {},
        limit: 100,
        cursor,
      });
      highlights.push(...page.items);
      if (!page.nextCursor) {
        break;
      }
      cursor = page.nextCursor;
    }

    const exported: UserExportResponse = {
      exportedAt: new Date().toISOString(),
      schemaVersion: 1,
      user: {
        id: user.id,
        nickname: user.nickname,
        locale: user.locale,
        timezone: user.timezone,
        status: user.status,
        createdAt: user.createdAt,
      },
      pilgrimages: pilgrimageList.pilgrimages,
      progress: progressRes.progress,
      highlights,
      inventory: inventoryRes.items,
      bookSeals: inventoryRes.seals,
      dailyActivities: progressRes.recentActivities,
    };

    c.header('Cache-Control', 'no-store');
    return c.json(exported);
  });

  return routes;
}
