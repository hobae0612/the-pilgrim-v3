import { getBookMeta } from '@pilgrim/bible-core';
import type { BookId, HighlightDto } from '@pilgrim/types';
import { PilgrimButton, StatusBadge } from '@pilgrim/ui';
import { ArrowUpRight, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  type HighlightSortMode,
  sortAndFilterHighlights,
} from '../../stores/local-highlights.ts';

const COLOR_LABELS: Record<HighlightDto['color'], string> = {
  OCHRE: '황토',
  LEAF: '숲잎',
  SKY: '하늘',
  STONE: '돌빛',
};

interface MyWordsPanelProps {
  items: readonly HighlightDto[];
  currentContentVersion: string;
  onNavigateToHighlight: (bookId: BookId, chapter: number, verseStartId: string, startOffset: number) => void;
  onDeleteHighlight: (id: string) => void;
}

export function MyWordsPanel({
  items,
  currentContentVersion,
  onNavigateToHighlight,
  onDeleteHighlight,
}: MyWordsPanelProps) {
  const [sortMode, setSortMode] = useState<HighlightSortMode>('RECENT');
  const [colorFilter, setColorFilter] = useState<HighlightDto['color'] | 'ALL'>('ALL');

  const visibleItems = useMemo(
    () =>
      sortAndFilterHighlights(items, sortMode, {
        color: colorFilter === 'ALL' ? undefined : colorFilter,
      }),
    [items, sortMode, colorFilter],
  );

  return (
    <section
      className="rounded-2xl border p-4"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      aria-label="나의 말씀 하이라이트 목록"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">나의 말씀 ({visibleItems.length})</h2>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setSortMode('RECENT')}
            className="pilgrim-focus-ring rounded px-2 py-1 text-xs font-medium"
            style={{
              backgroundColor: sortMode === 'RECENT' ? 'var(--soft)' : 'transparent',
              color: sortMode === 'RECENT' ? 'var(--accent)' : 'var(--muted)',
            }}
          >
            최신순
          </button>
          <button
            type="button"
            onClick={() => setSortMode('CANONICAL')}
            className="pilgrim-focus-ring rounded px-2 py-1 text-xs font-medium"
            style={{
              backgroundColor: sortMode === 'CANONICAL' ? 'var(--soft)' : 'transparent',
              color: sortMode === 'CANONICAL' ? 'var(--accent)' : 'var(--muted)',
            }}
          >
            성경순
          </button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {(['ALL', 'OCHRE', 'LEAF', 'SKY', 'STONE'] as const).map((color) => (
          <button
            key={color}
            type="button"
            onClick={() => setColorFilter(color)}
            className="pilgrim-focus-ring rounded-full border px-2.5 py-0.5 text-xs"
            style={{
              borderColor: colorFilter === color ? 'var(--accent)' : 'var(--border)',
              backgroundColor: colorFilter === color ? 'var(--soft)' : 'transparent',
              color: colorFilter === color ? 'var(--accent)' : 'var(--muted)',
            }}
          >
            {color === 'ALL' ? '전체' : COLOR_LABELS[color]}
          </button>
        ))}
      </div>

      {visibleItems.length === 0 ? (
        <p className="mt-4 text-xs" style={{ color: 'var(--muted)' }}>
          본문에서 말씀을 드래그해 선택하면 황토·숲잎·하늘·돌빛 색상으로 저장할 수 있습니다.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {visibleItems.map((item) => {
            const book = getBookMeta(item.bookId);
            const verseRef =
              item.verseStartId === item.verseEndId
                ? `${book.shortKo} ${item.chapter}:${item.verseStartId}`
                : `${book.shortKo} ${item.chapter}:${item.verseStartId}~${item.verseEndId}`;
            const versionDiffers = item.contentVersion !== currentContentVersion;

            return (
              <li
                key={item.id}
                className="rounded-xl border p-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{verseRef}</span>
                  <StatusBadge label={COLOR_LABELS[item.color]} tone="neutral" />
                </div>

                {versionDiffers ? (
                  <p className="mt-1 text-xs" style={{ color: 'var(--ochre)' }}>
                    본문 변경으로 위치 확인 필요
                  </p>
                ) : null}

                <div className="mt-2 flex items-center justify-between gap-2">
                  <span style={{ color: 'var(--muted)' }}>
                    offset {item.startOffset}..{item.endOffset}
                  </span>
                  <div className="flex items-center gap-1">
                    <PilgrimButton
                      variant="secondary"
                      onClick={() =>
                        onNavigateToHighlight(
                          item.bookId,
                          item.chapter,
                          item.verseStartId,
                          item.startOffset,
                        )
                      }
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      이동
                    </PilgrimButton>
                    <button
                      type="button"
                      onClick={() => onDeleteHighlight(item.id)}
                      className="pilgrim-focus-ring rounded-lg p-1.5"
                      style={{ color: 'var(--danger)' }}
                      aria-label={`${verseRef} 하이라이트 삭제`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
