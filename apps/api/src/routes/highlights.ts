import {
  bookIdSchema,
  deleteHighlightRequestSchema,
  upsertHighlightRequestSchema,
} from '@pilgrim/schemas';
import type { HighlightDto } from '@pilgrim/types';
import { Hono } from 'hono';
import { z } from 'zod';
import { AppHttpError } from '../errors.ts';
import { createFirebaseAuthMiddleware } from '../middleware/auth.ts';
import type { AppVariables } from '../middleware/request-id.ts';
import type { AuthAdapter } from '../security/auth-adapter.ts';
import type { AccountService } from '../services/account-service.ts';
import type { HighlightService } from '../services/highlight-service.ts';

const colorQuerySchema = z.enum(['OCHRE', 'LEAF', 'SKY', 'STONE']);
const sortQuerySchema = z.enum(['RECENT', 'CANONICAL']);
const idParamSchema = z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);

async function parseJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppHttpError('INVALID_JSON', 400, '올바른 JSON 요청 본문이 필요합니다.');
  }
}

export function createHighlightRoutes(options: {
  authAdapter: AuthAdapter;
  accountService: AccountService;
  highlightService: HighlightService;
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

  routes.get('/me/highlights', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));

    const rawSort = c.req.query('sort') ?? 'RECENT';
    const sortParsed = sortQuerySchema.safeParse(rawSort);
    if (!sortParsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '올바르지 않은 정렬 옵션입니다.');
    }

    const rawLimit = Number(c.req.query('limit') ?? '20');
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 20;

    const rawBookId = c.req.query('bookId');
    let bookId: HighlightDto['bookId'] | undefined;
    if (rawBookId) {
      const parsed = bookIdSchema.safeParse(rawBookId);
      if (!parsed.success) {
        throw new AppHttpError('VALIDATION_ERROR', 400, '올바르지 않은 책 필터입니다.');
      }
      bookId = parsed.data;
    }

    const rawColor = c.req.query('color');
    let color: HighlightDto['color'] | undefined;
    if (rawColor) {
      const parsed = colorQuerySchema.safeParse(rawColor);
      if (!parsed.success) {
        throw new AppHttpError('VALIDATION_ERROR', 400, '올바르지 않은 색상 필터입니다.');
      }
      color = parsed.data;
    }

    const translationId = c.req.query('translationId');
    const sourcePilgrimageId = c.req.query('sourcePilgrimageId');
    const cursor = c.req.query('cursor');

    const list = await options.highlightService.listHighlights({
      userId: user.id,
      sort: sortParsed.data,
      filters: {
        bookId,
        color,
        translationId,
        sourcePilgrimageId,
      },
      limit,
      cursor,
    });

    return c.json(list);
  });

  routes.put('/me/highlights/:id', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const highlightId = c.req.param('id');
    if (!idParamSchema.safeParse(highlightId).success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '올바르지 않은 하이라이트 ID입니다.');
    }

    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = upsertHighlightRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '하이라이트 요청 형식이 올바르지 않습니다.');
    }

    const item = await options.highlightService.upsertHighlight({
      userId: user.id,
      highlightId,
      expectedRevision: parsed.data.expectedRevision,
      payload: parsed.data.payload,
    });

    return c.json({ item });
  });

  routes.delete('/me/highlights/:id', authMiddleware, async (c) => {
    const user = await requireAuthenticatedUser(c.get('verifiedAuth'));
    const highlightId = c.req.param('id');
    if (!idParamSchema.safeParse(highlightId).success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '올바르지 않은 하이라이트 ID입니다.');
    }

    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = deleteHighlightRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '삭제할 하이라이트의 expectedRevision이 필요합니다.');
    }

    const result = await options.highlightService.softDeleteHighlight({
      userId: user.id,
      highlightId,
      expectedRevision: parsed.data.expectedRevision,
    });

    return c.json(result);
  });

  return routes;
}
