import type {
  HighlightDto,
  HighlightFilter,
  HighlightMutationInput,
  HighlightRepository,
  PageRequest,
  PageResult,
} from '@pilgrim/types';
import { AppHttpError } from '../errors.ts';

function matchesFilters(item: HighlightDto, filters: HighlightFilter): boolean {
  if (item.deletedAt != null) {
    return false;
  }
  if (filters.bookId && item.bookId !== filters.bookId) {
    return false;
  }
  if (filters.color && item.color !== filters.color) {
    return false;
  }
  if (filters.translationId && item.translationId !== filters.translationId) {
    return false;
  }
  if (filters.sourcePilgrimageId && item.sourcePilgrimageId !== filters.sourcePilgrimageId) {
    return false;
  }
  return true;
}

export class InMemoryHighlightRepository implements HighlightRepository {
  private readonly store = new Map<string, Map<string, HighlightDto>>();

  private getUserMap(userId: string): Map<string, HighlightDto> {
    let map = this.store.get(userId);
    if (!map) {
      map = new Map<string, HighlightDto>();
      this.store.set(userId, map);
    }
    return map;
  }

  async list(input: {
    userId: string;
    sort: 'RECENT' | 'CANONICAL';
    filters: HighlightFilter;
    page: PageRequest;
  }): Promise<PageResult<HighlightDto>> {
    const filtered = Array.from(this.getUserMap(input.userId).values()).filter((item) =>
      matchesFilters(item, input.filters),
    );

    if (input.sort === 'CANONICAL') {
      filtered.sort(
        (a, b) =>
          a.bookOrder - b.bookOrder ||
          a.chapter - b.chapter ||
          a.verseOrder - b.verseOrder ||
          a.startOffset - b.startOffset ||
          a.id.localeCompare(b.id),
      );
    } else {
      filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    }

    let startIdx = 0;
    if (input.page.cursor) {
      const idx = filtered.findIndex((item) => item.id === input.page.cursor);
      if (idx >= 0) {
        startIdx = idx + 1;
      }
    }

    const slice = filtered.slice(startIdx, startIdx + input.page.limit);
    const hasMore = startIdx + input.page.limit < filtered.length;
    const lastItem = slice[slice.length - 1];

    return {
      items: slice,
      nextCursor: hasMore && lastItem ? lastItem.id : null,
    };
  }

  async upsertWithRevision(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number | null;
    payload: HighlightMutationInput;
    nowIso: string;
  }): Promise<{ status: 'OK'; item: HighlightDto } | { status: 'CONFLICT'; current: HighlightDto }> {
    const userMap = this.getUserMap(input.userId);
    const current = userMap.get(input.highlightId);

    if (input.expectedRevision === null) {
      if (current) {
        return { status: 'CONFLICT', current };
      }
      const created: HighlightDto = {
        id: input.highlightId,
        schemaVersion: 1,
        userId: input.userId,
        ...input.payload,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
        revision: 1,
        deletedAt: null,
      };
      userMap.set(input.highlightId, created);
      return { status: 'OK', item: created };
    }

    if (!current) {
      throw new AppHttpError('HIGHLIGHT_NOT_FOUND', 404, '수정할 하이라이트를 찾을 수 없습니다.');
    }
    if (current.deletedAt != null || current.revision !== input.expectedRevision) {
      return { status: 'CONFLICT', current };
    }

    const updated: HighlightDto = {
      ...current,
      ...input.payload,
      updatedAt: input.nowIso,
      revision: current.revision + 1,
      deletedAt: null,
    };
    userMap.set(input.highlightId, updated);
    return { status: 'OK', item: updated };
  }

  async softDelete(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number;
    deletedAt: string;
  }): Promise<{ status: 'DELETED'; revision: number } | { status: 'CONFLICT'; current: HighlightDto }> {
    const userMap = this.getUserMap(input.userId);
    const current = userMap.get(input.highlightId);

    if (!current) {
      throw new AppHttpError('HIGHLIGHT_NOT_FOUND', 404, '삭제할 하이라이트를 찾을 수 없습니다.');
    }
    if (current.deletedAt != null || current.revision !== input.expectedRevision) {
      return { status: 'CONFLICT', current };
    }

    const nextRevision = current.revision + 1;
    userMap.set(input.highlightId, {
      ...current,
      deletedAt: input.deletedAt,
      updatedAt: input.deletedAt,
      revision: nextRevision,
    });

    return { status: 'DELETED', revision: nextRevision };
  }

  purgeUserData(userId: string): number {
    const map = this.store.get(userId);
    if (!map) {
      return 0;
    }
    const count = map.size;
    this.store.delete(userId);
    return count;
  }

  countUserData(userId: string): number {
    return this.store.get(userId)?.size ?? 0;
  }
}
