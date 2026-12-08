import { bookIdSchema } from '@pilgrim/schemas';
import type { BibleDeliveryService } from '@pilgrim/types';
import { Hono } from 'hono';
import { jsonError } from '../middleware/error-handler.ts';
import type { AppVariables } from '../middleware/request-id.ts';

const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;

function matchesIfNoneMatch(headerValue: string | undefined, currentEtag: string): boolean {
  if (!headerValue) {
    return false;
  }
  const normalizedTarget = currentEtag.replace(/^W\//, '').trim();
  const candidates = headerValue.split(',').map((item) => item.trim());
  for (const candidate of candidates) {
    if (candidate === '*') {
      return true;
    }
    if (candidate.replace(/^W\//, '').trim() === normalizedTarget) {
      return true;
    }
  }
  return false;
}

export function createBibleRoutes(bibleService: BibleDeliveryService) {
  const routes = new Hono<{ Variables: AppVariables }>();

  routes.get('/catalog', async (c) => {
    const translationId = c.req.query('translationId');
    const catalog = await bibleService.getCatalog({ translationId });

    c.header(
      'Cache-Control',
      catalog.deliveryMode === 'PUBLIC' ? 'public, max-age=300' : 'private, no-store',
    );
    c.header('X-Pilgrim-Delivery-Mode', catalog.deliveryMode);
    c.header('X-Pilgrim-Publish-Allowed', String(catalog.translation.publishAllowed));

    return c.json(catalog);
  });

  routes.get('/:translationId/:contentVersion/:bookId/:chapter', async (c) => {
    const translationId = c.req.param('translationId');
    const contentVersion = c.req.param('contentVersion');
    const rawBookId = c.req.param('bookId');
    const rawChapter = c.req.param('chapter');

    const bookParsed = bookIdSchema.safeParse(rawBookId);
    if (!bookParsed.success || !POSITIVE_INT_PATTERN.test(rawChapter)) {
      return jsonError(
        c,
        400,
        'INVALID_BIBLE_PARAMETER',
        '유효한 성경 책 ID 또는 양의 정수 장 번호를 입력해 주세요.',
      );
    }

    const chapter = Number(rawChapter);
    if (!Number.isSafeInteger(chapter) || chapter <= 0) {
      return jsonError(c, 400, 'INVALID_BIBLE_PARAMETER', '유효하지 않은 장 번호입니다.');
    }

    const result = await bibleService.getChapterWithMeta({
      translationId,
      contentVersion,
      bookId: bookParsed.data,
      chapter,
    });

    c.header('ETag', result.etag);
    c.header(
      'Cache-Control',
      result.deliveryMode === 'PUBLIC'
        ? 'public, max-age=31536000, immutable'
        : 'private, no-store',
    );
    c.header('X-Pilgrim-Delivery-Mode', result.deliveryMode);
    c.header('X-Pilgrim-Publish-Allowed', String(result.publishAllowed));

    if (matchesIfNoneMatch(c.req.header('If-None-Match'), result.etag)) {
      return c.body(null, 304);
    }

    return c.json(result.document);
  });

  return routes;
}
