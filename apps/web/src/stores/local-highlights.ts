import { getBookOrder, parseVerseId } from '@pilgrim/bible-core';
import type { BookId, HighlightDto } from '@pilgrim/types';
import { create } from 'zustand';

const HIGHLIGHTS_STORAGE_KEY = 'pilgrim.local-highlights.v1';

export type HighlightSortMode = 'RECENT' | 'CANONICAL';

export interface HighlightFilters {
  bookId?: BookId | undefined;
  color?: HighlightDto['color'] | undefined;
}

export function sortAndFilterHighlights(
  items: readonly HighlightDto[],
  sort: HighlightSortMode,
  filters: HighlightFilters = {},
): HighlightDto[] {
  const active = items.filter((item) => {
    if (item.deletedAt != null) {
      return false;
    }
    if (filters.bookId && item.bookId !== filters.bookId) {
      return false;
    }
    if (filters.color && item.color !== filters.color) {
      return false;
    }
    return true;
  });

  if (sort === 'CANONICAL') {
    return active.sort(
      (a, b) =>
        a.bookOrder - b.bookOrder ||
        a.chapter - b.chapter ||
        a.verseOrder - b.verseOrder ||
        a.startOffset - b.startOffset ||
        a.id.localeCompare(b.id),
    );
  }

  return active.sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  );
}

function loadStoredHighlights(): HighlightDto[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(HIGHLIGHTS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as HighlightDto[]) : [];
  } catch {
    return [];
  }
}

function persistHighlights(items: readonly HighlightDto[]): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(HIGHLIGHTS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export interface AddHighlightInput {
  translationId: string;
  contentVersion: string;
  versificationId: string;
  bookId: BookId;
  chapter: number;
  verseStartId: string;
  verseEndId: string;
  startOffset: number;
  endOffset: number;
  selectedTextHash: string;
  color: HighlightDto['color'];
}

interface LocalHighlightsState {
  items: HighlightDto[];
  addHighlight: (input: AddHighlightInput) => HighlightDto;
  softDeleteHighlight: (id: string) => void;
}

export const useLocalHighlightsStore = create<LocalHighlightsState>((set) => ({
  items: loadStoredHighlights(),
  addHighlight: (input) => {
    const nowIso = new Date().toISOString();
    const id =
      typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `hl-${Date.now()}`;
    const parsedStart = parseVerseId(input.verseStartId);

    const record: HighlightDto = {
      id,
      schemaVersion: 1,
      userId: 'local-preview',
      translationId: input.translationId,
      contentVersion: input.contentVersion,
      versificationId: input.versificationId,
      bookId: input.bookId,
      bookOrder: getBookOrder(input.bookId),
      chapter: input.chapter,
      verseStartId: input.verseStartId,
      verseEndId: input.verseEndId,
      verseOrder: parsedStart.start,
      startOffset: input.startOffset,
      endOffset: input.endOffset,
      offsetUnit: 'UTF16_CODE_UNIT',
      selectedTextHash: input.selectedTextHash,
      color: input.color,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    };

    set((state) => {
      const next = [record, ...state.items];
      persistHighlights(next);
      return { items: next };
    });

    return record;
  },
  softDeleteHighlight: (id) => {
    const nowIso = new Date().toISOString();
    set((state) => {
      const next = state.items.map((item) =>
        item.id === id
          ? {
              ...item,
              deletedAt: nowIso,
              updatedAt: nowIso,
              revision: item.revision + 1,
            }
          : item,
      );
      persistHighlights(next);
      return { items: next };
    });
  },
}));
