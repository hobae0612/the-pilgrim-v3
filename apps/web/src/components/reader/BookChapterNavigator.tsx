import type { BibleBookCatalogEntry, BookId } from '@pilgrim/types';
import { PilgrimButton } from '@pilgrim/ui';
import { useMemo, useState } from 'react';

interface BookChapterNavigatorProps {
  books: readonly BibleBookCatalogEntry[];
  totalBooks: number;
  totalChapters: number;
  selectedBookId: BookId;
  selectedChapter: number;
  onSelectBook: (bookId: BookId) => void;
  onSelectChapter: (chapter: number) => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  canGoPrev: boolean;
  canGoNext: boolean;
  variant: 'compact' | 'sidebar';
}

export function BookChapterNavigator({
  books,
  totalBooks,
  totalChapters,
  selectedBookId,
  selectedChapter,
  onSelectBook,
  onSelectChapter,
  onPrevChapter,
  onNextChapter,
  canGoPrev,
  canGoNext,
  variant,
}: BookChapterNavigatorProps) {
  const [testamentFilter, setTestamentFilter] = useState<'ALL' | 'OT' | 'NT'>('ALL');
  const selectedBook = books.find((b) => b.bookId === selectedBookId) ?? books[0] ?? null;
  const maxChapters = selectedBook?.chapterCount ?? 1;

  const chapterNumbers = useMemo(
    () => Array.from({ length: maxChapters }, (_, idx) => idx + 1),
    [maxChapters],
  );

  const filteredBooks = useMemo(() => {
    if (testamentFilter === 'ALL') {
      return books;
    }
    return books.filter((b) => b.testament === testamentFilter);
  }, [books, testamentFilter]);

  if (variant === 'compact') {
    return (
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-t pt-3"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="reader-book-select" className="sr-only">
            성경 권 선택
          </label>
          <select
            id="reader-book-select"
            value={selectedBookId}
            onChange={(e) => onSelectBook(e.target.value as BookId)}
            className="pilgrim-focus-ring rounded-lg border px-3 py-1.5 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            {books.map((book) => (
              <option key={book.bookId} value={book.bookId}>
                {book.order}. {book.nameKo} ({book.chapterCount}장)
              </option>
            ))}
          </select>

          <label htmlFor="reader-chapter-select" className="sr-only">
            장 선택
          </label>
          <select
            id="reader-chapter-select"
            value={selectedChapter}
            onChange={(e) => onSelectChapter(Number(e.target.value))}
            className="pilgrim-focus-ring rounded-lg border px-3 py-1.5 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            {chapterNumbers.map((chapterNum) => (
              <option key={chapterNum} value={chapterNum}>
                {chapterNum}장
              </option>
            ))}
          </select>

          <span className="text-xs" style={{ color: 'var(--muted)' }}>
            총 {totalBooks}권 · {totalChapters}장
          </span>
        </div>

        <div className="flex items-center gap-2">
          <PilgrimButton variant="secondary" disabled={!canGoPrev} onClick={onPrevChapter}>
            이전 장
          </PilgrimButton>
          <PilgrimButton variant="secondary" disabled={!canGoNext} onClick={onNextChapter}>
            다음 장
          </PilgrimButton>
        </div>
      </div>
    );
  }

  return (
    <aside
      className="reader-nav-pane rounded-2xl border p-3"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      aria-label="성경 책·장 탐색"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
          성경 탐색 ({totalBooks}권)
        </h2>
      </div>

      <div className="mb-2 flex gap-1">
        {(['ALL', 'OT', 'NT'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setTestamentFilter(tab)}
            className="pilgrim-focus-ring flex-1 rounded-md py-1 text-xs font-medium"
            style={{
              backgroundColor: testamentFilter === tab ? 'var(--soft)' : 'transparent',
              color: testamentFilter === tab ? 'var(--accent)' : 'var(--muted)',
            }}
          >
            {tab === 'ALL' ? '전체' : tab === 'OT' ? '구약' : '신약'}
          </button>
        ))}
      </div>

      <div className="max-h-64 space-y-0.5 overflow-y-auto pr-1">
        {filteredBooks.map((book) => {
          const isSelected = book.bookId === selectedBookId;
          return (
            <button
              key={book.bookId}
              type="button"
              onClick={() => onSelectBook(book.bookId)}
              className="pilgrim-focus-ring flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs"
              style={{
                backgroundColor: isSelected ? 'var(--soft)' : 'transparent',
                color: isSelected ? 'var(--accent)' : 'var(--text)',
                fontWeight: isSelected ? 600 : 400,
              }}
            >
              <span>
                {book.order}. {book.nameKo}
              </span>
              <span style={{ color: 'var(--muted)' }}>{book.chapterCount}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
        <p className="mb-2 text-xs font-medium" style={{ color: 'var(--muted)' }}>
          {selectedBook?.nameKo ?? ''} 장 선택
        </p>
        <div className="grid max-h-40 grid-cols-5 gap-1 overflow-y-auto pr-1">
          {chapterNumbers.map((ch) => {
            const active = ch === selectedChapter;
            return (
              <button
                key={ch}
                type="button"
                onClick={() => onSelectChapter(ch)}
                className="pilgrim-focus-ring rounded border py-1 text-xs"
                style={{
                  borderColor: active ? 'var(--accent)' : 'var(--border)',
                  backgroundColor: active ? 'var(--soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text)',
                  fontWeight: active ? 600 : 400,
                }}
              >
                {ch}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
