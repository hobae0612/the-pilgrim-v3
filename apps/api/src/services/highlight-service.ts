import {
  MAX_HIGHLIGHT_UTF16_LENGTH,
  getBookOrder,
  parseVerseId,
} from '@pilgrim/bible-core';
import { KRV1961_RIGHTS_MATRIX } from '@pilgrim/config';
import type {
  HighlightDto,
  HighlightFilter,
  HighlightListResponse,
  HighlightPayloadInput,
  HighlightRepository,
} from '@pilgrim/types';
import { AppHttpError } from '../errors.ts';

export interface HighlightServiceOptions {
  highlightRepo: HighlightRepository;
  now?: (() => Date) | undefined;
}

export class HighlightService {
  private readonly highlightRepo: HighlightRepository;
  private readonly now: () => Date;

  constructor(options: HighlightServiceOptions) {
    this.highlightRepo = options.highlightRepo;
    this.now = options.now ?? (() => new Date());
  }

  async listHighlights(input: {
    userId: string;
    sort: 'RECENT' | 'CANONICAL';
    filters: HighlightFilter;
    limit: number;
    cursor?: string | undefined;
  }): Promise<HighlightListResponse> {
    const activeFilterCount = [
      input.filters.bookId,
      input.filters.color,
      input.filters.translationId,
      input.filters.sourcePilgrimageId,
    ].filter(Boolean).length;

    if (activeFilterCount > 1 || (activeFilterCount > 0 && input.sort === 'CANONICAL')) {
      throw new AppHttpError(
        'UNSUPPORTED_FILTER_COMBINATION',
        400,
        '하이라이트 목록은 최신순 단일 필터 또는 전체 성경순만 지원합니다.',
      );
    }

    return this.highlightRepo.list({
      userId: input.userId,
      sort: input.sort,
      filters: input.filters,
      page: {
        limit: input.limit,
        ...(input.cursor ? { cursor: input.cursor } : {}),
      },
    });
  }

  async upsertHighlight(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number | null;
    payload: HighlightPayloadInput;
  }): Promise<HighlightDto> {
    if (!KRV1961_RIGHTS_MATRIX.highlightAllowed) {
      throw new AppHttpError('HIGHLIGHT_DISABLED', 403, '하이라이트 기능이 비활성화되어 있습니다.');
    }

    const startParsed = parseVerseId(input.payload.verseStartId);
    const endParsed = parseVerseId(input.payload.verseEndId);
    if (startParsed.start > endParsed.end) {
      throw new AppHttpError('INVALID_HIGHLIGHT_RANGE', 400, '하이라이트 절 범위가 올바르지 않습니다.');
    }

    if (
      input.payload.verseStartId === input.payload.verseEndId &&
      input.payload.endOffset <= input.payload.startOffset
    ) {
      throw new AppHttpError('INVALID_HIGHLIGHT_OFFSET', 400, '하이라이트 끝 위치는 시작 위치보다 커야 합니다.');
    }

    if (
      input.payload.verseStartId === input.payload.verseEndId &&
      input.payload.endOffset - input.payload.startOffset > MAX_HIGHLIGHT_UTF16_LENGTH
    ) {
      throw new AppHttpError('HIGHLIGHT_TOO_LONG', 400, '하이라이트 최대 허용 길이를 초과했습니다.');
    }

    const result = await this.highlightRepo.upsertWithRevision({
      userId: input.userId,
      highlightId: input.highlightId,
      expectedRevision: input.expectedRevision,
      payload: {
        ...input.payload,
        bookOrder: getBookOrder(input.payload.bookId),
        verseOrder: startParsed.start,
      },
      nowIso: this.now().toISOString(),
    });

    if (result.status === 'CONFLICT') {
      throw new AppHttpError(
        'SYNC_CONFLICT',
        409,
        '다른 기기의 하이라이트 변경을 확인해 주세요.',
      );
    }

    return result.item;
  }

  async softDeleteHighlight(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number;
  }): Promise<{ status: 'DELETED'; revision: number }> {
    const result = await this.highlightRepo.softDelete({
      userId: input.userId,
      highlightId: input.highlightId,
      expectedRevision: input.expectedRevision,
      deletedAt: this.now().toISOString(),
    });

    if (result.status === 'CONFLICT') {
      throw new AppHttpError(
        'SYNC_CONFLICT',
        409,
        '다른 기기의 하이라이트 변경을 확인해 주세요.',
      );
    }

    return result;
  }
}
