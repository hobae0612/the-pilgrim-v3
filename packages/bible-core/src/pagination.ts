import type { ChapterVerse } from '@pilgrim/types';

export interface ReaderPage {
  pageNumber: number;
  verses: ChapterVerse[];
}

export interface PaginateChapterOptions {
  columnWidthPx: number;
  viewportHeightPx: number;
  fontSizePx: number;
  lineHeight: number;
}

export function computeSpreadEligible(containerWidthPx: number, fontSizePx: number): boolean {
  const minSpreadWidth = Math.max(840, Math.round(fontSizePx * 42));
  return containerWidthPx >= minSpreadWidth;
}

export function paginateChapterVerses(
  verses: readonly ChapterVerse[],
  options: PaginateChapterOptions,
): ReaderPage[] {
  if (verses.length === 0) {
    return [];
  }

  const maxProseWidthPx = options.fontSizePx * 34;
  const effectiveColumnWidthPx = Math.max(240, Math.min(options.columnWidthPx, maxProseWidthPx));
  const charsPerLine = Math.max(
    14,
    Math.floor((effectiveColumnWidthPx - 24) / (options.fontSizePx * 0.92)),
  );

  const lineHeightPx = Math.max(20, options.fontSizePx * options.lineHeight);
  const usableHeightPx = Math.max(lineHeightPx * 6, options.viewportHeightPx - 48);
  const linesPerPage = Math.max(6, Math.floor(usableHeightPx / lineHeightPx));

  const pages: ReaderPage[] = [];
  let currentVerses: ChapterVerse[] = [];
  let usedLines = 0;

  for (const verse of verses) {
    const versePrefixChars = verse.verseId.length + 2;
    const textLines = Math.max(1, Math.ceil((verse.text.length + versePrefixChars) / charsPerLine));
    const verseBlockLines = textLines + 0.6; // paragraph spacing

    if (currentVerses.length > 0 && usedLines + verseBlockLines > linesPerPage) {
      pages.push({
        pageNumber: pages.length + 1,
        verses: currentVerses,
      });
      currentVerses = [verse];
      usedLines = verseBlockLines;
    } else {
      currentVerses.push(verse);
      usedLines += verseBlockLines;
    }
  }

  if (currentVerses.length > 0) {
    pages.push({
      pageNumber: pages.length + 1,
      verses: currentVerses,
    });
  }

  return pages;
}

export function findPageIndexForVerse(
  pages: readonly ReaderPage[],
  verseId: string | null,
): number {
  if (pages.length === 0 || verseId === null) {
    return 0;
  }
  const index = pages.findIndex((page) => page.verses.some((verse) => verse.verseId === verseId));
  return index >= 0 ? index : 0;
}
