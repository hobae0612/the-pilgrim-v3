import {
  completionRequestSchema,
  createReadingSessionRequestSchema,
  equipInventoryRequestSchema,
  upsertReadingPositionRequestSchema,
} from '@pilgrim/schemas';
import { Hono } from 'hono';
import { z } from 'zod';
import { AppHttpError } from '../errors.ts';
import { createFirebaseAuthMiddleware } from '../middleware/auth.ts';
import type { AppVariables } from '../middleware/request-id.ts';
import type { AuthAdapter } from '../security/auth-adapter.ts';
import type { AccountService } from '../services/account-service.ts';
import type { ReadingService } from '../services/reading-service.ts';

const eventIdParamSchema = z.string().uuid();

async function parseJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppHttpError('INVALID_JSON', 400, '올바른 JSON 요청 본문이 필요합니다.');
  }
}

export function createReadingRoutes(options: {
  authAdapter: AuthAdapter;
  accountService: AccountService;
  readingService: ReadingService;
}) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const authMiddleware = createFirebaseAuthMiddleware(options.authAdapter);

  const requireAuthenticatedUser = async (verifiedAuth: AppVariables['verifiedAuth']) => {
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    const { user } = await options.accountService.resolveAuthenticatedAccount(verifiedAuth);
    return user;
  };

  routes.post('/reading-sessions', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = createReadingSessionRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '올바른 읽기 세션 요청 형식이 아닙니다.');
    }

    const result = await options.readingService.createSession(user.id, parsed.data);
    return c.json(result, 201);
  });

  routes.post('/chapter-completions', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = completionRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '장 완료 요청 계약이 올바르지 않습니다.');
    }

    const { httpStatus, result } = await options.readingService.commitCompletion(
      user.id,
      parsed.data,
    );
    return c.json(result, httpStatus);
  });

  routes.get('/me/chapter-completions/:eventId/receipt', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const eventId = c.req.param('eventId');
    if (!eventIdParamSchema.safeParse(eventId).success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '유효한 eventId 형식이 아닙니다.');
    }

    const receipt = await options.readingService.getCompletionReceipt(user.id, eventId);
    return c.json(receipt);
  });

  routes.get('/me/progress', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const pilgrimageId = c.req.query('pilgrimageId') || user.currentPilgrimageId;
    const progress = await options.readingService.getMyProgress(user.id, pilgrimageId);
    return c.json(progress);
  });

  routes.get('/me/inventory', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const inventory = await options.readingService.getMyInventory(user.id);
    return c.json(inventory);
  });

  routes.get('/me/reading-position', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const position = await options.readingService.getReadingPosition(user.id, 'default');
    return c.json({ position });
  });

  routes.put('/me/reading-position', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = upsertReadingPositionRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '올바른 읽기 위치 요청 형식이 아닙니다.');
    }

    const position = await options.readingService.upsertReadingPosition(
      user.id,
      parsed.data,
      'default',
    );
    return c.json({ position });
  });

  routes.get('/me/pilgrimages', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const list = await options.readingService.listPilgrimages(user.id, user.currentPilgrimageId);
    return c.json(list);
  });

  routes.post('/me/pilgrimages/start-next', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const pilgrimage = await options.readingService.startNextPilgrimage(user.id);
    return c.json({ pilgrimage }, 201);
  });

  routes.patch('/me/inventory/:itemId/equip', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const itemId = c.req.param('itemId');
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = equipInventoryRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '장비 장착 여부(equipped)가 필요합니다.');
    }

    const item = await options.readingService.equipInventoryItem(
      user.id,
      itemId,
      parsed.data.equipped,
    );
    return c.json({ item });
  });

  return routes;
}
