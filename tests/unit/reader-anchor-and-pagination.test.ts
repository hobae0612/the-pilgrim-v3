import {
  buildVerseHighlightSegments,
  computeSelectedTextHash,
  computeSpreadEligible,
  evaluateHighlightStatus,
  findPageIndexForVerse,
  paginateChapterVerses,
  resolveReadingAnchor,
  snapOffsetToValidUtf16Boundary,
} from '@pilgrim/bible-core';
import type { ChapterDocumentDto, ChapterVerse, HighlightDto } from '@pilgrim/types';
import { describe, expect, it } from 'vitest';
import { sortAndFilterHighlights } from '../../apps/web/src/stores/local-highlights.ts';

const SAMPLE_VERSES: readonly ChapterVerse[] = [
  { verseId: '1', text: '첫 번째 테스트 절입니다.' },
  { verseId: '2', text: '(없음)' },
  { verseId: '3-4', text: '세 번째와 네 번째 병합 테스트 절입니다. 긴 문장을 포함합니다.' },
  { verseId: '5', text: '다섯 번째 테스트 절입니다.' },
];

describe('P4 UTF-16 anchor snapping and omission-safe resolution', () => {
  it('snaps offsets inside surrogate pairs cleanly back to valid UTF-16 boundaries', () => {
    const sample = '가😀나';
    // '가' [0,1), '😀' [1,3), '나' [3,4)
    expect(snapOffsetToValidUtf16Boundary(sample, 2)).toBe(1);
    expect(snapOffsetToValidUtf16Boundary(sample, -5)).toBe(0);
    expect(snapOffsetToValidUtf16Boundary(sample, 99)).toBe(4);
    expect(snapOffsetToValidUtf16Boundary(sample, 3)).toBe(3);
  });

  it('resolves EXACT, CLAMPED_OFFSET, ADJUSTED_FROM_OMISSION, CHAPTER_HEAD, and FALLBACK_CHAPTER_HEAD', () => {
    expect(resolveReadingAnchor(SAMPLE_VERSES, null, 0)).toEqual({
      status: 'CHAPTER_HEAD',
      verseId: '1',
      offset: 0,
    });

    expect(resolveReadingAnchor(SAMPLE_VERSES, '3-4', 5)).toEqual({
      status: 'EXACT',
      verseId: '3-4',
      offset: 5,
    });

    expect(resolveReadingAnchor(SAMPLE_VERSES, '1', 999)).toEqual({
      status: 'CLAMPED_OFFSET',
      verseId: '1',
      offset: SAMPLE_VERSES[0]!.text.length,
    });

    // Omission verse 2 resolves safely to adjacent valid verse 3-4
    expect(resolveReadingAnchor(SAMPLE_VERSES, '2', 4)).toEqual({
      status: 'ADJUSTED_FROM_OMISSION',
      verseId: '3-4',
      offset: 0,
    });

    // Trailing omission verse resolves backward to previous valid verse
    const trailingOmission: ChapterVerse[] = [
      { verseId: '1', text: '유효한 절입니다.' },
      { verseId: '2', text: '(없음)' },
    ];
    expect(resolveReadingAnchor(trailingOmission, '2', 0)).toEqual({
      status: 'ADJUSTED_FROM_OMISSION',
      verseId: '1',
      offset: 0,
    });

    expect(resolveReadingAnchor(SAMPLE_VERSES, '99', 0)).toEqual({
      status: 'FALLBACK_CHAPTER_HEAD',
      verseId: '1',
      offset: 0,
    });
  });
});

describe('P4 highlight status machine and UTF-16 segment rendering', () => {
  it('evaluates all 5 HighlightRenderStatus states accurately', async () => {
    const chapterDoc: ChapterDocumentDto = {
      schemaVersion: 1,
      translationId: 'KRV1961',
      contentVersion: 'ver-2',
      versificationId: 'obs-1',
      bookId: 'GEN',
      chapter: 1,
      verses: [...SAMPLE_VERSES],
    };

    const targetSlice = SAMPLE_VERSES[2]!.text.slice(0, 8);
    const validHash = await computeSelectedTextHash(targetSlice);

    const baseHighlight: HighlightDto = {
      id: 'hl-1',
      schemaVersion: 1,
      userId: 'u1',
      translationId: 'KRV1961',
      contentVersion: 'ver-2',
      versificationId: 'obs-1',
      bookId: 'GEN',
      bookOrder: 1,
      chapter: 1,
      verseStartId: '3-4',
      verseEndId: '3-4',
      verseOrder: 3,
      startOffset: 0,
      endOffset: 8,
      offsetUnit: 'UTF16_CODE_UNIT',
      selectedTextHash: validHash,
      color: 'OCHRE',
      createdAt: '2026-12-08T05:00:00.000Z',
      updatedAt: '2026-12-08T05:00:00.000Z',
      revision: 1,
      deletedAt: null,
    };

    expect(await evaluateHighlightStatus(baseHighlight, chapterDoc)).toBe('CURRENT');

    expect(
      await evaluateHighlightStatus(
        { ...baseHighlight, contentVersion: 'ver-1', selectedTextHash: '0'.repeat(64) },
        chapterDoc,
      ),
    ).toBe('VERSION_CHANGED');

    expect(
      await evaluateHighlightStatus(
        { ...baseHighlight, selectedTextHash: '0'.repeat(64) },
        chapterDoc,
      ),
    ).toBe('TEXT_CHANGED');

    expect(
      await evaluateHighlightStatus({ ...baseHighlight, translationId: 'OTHER' }, chapterDoc),
    ).toBe('SOURCE_UNAVAILABLE');

    expect(
      await evaluateHighlightStatus(
        { ...baseHighlight, deletedAt: '2026-12-08T05:10:00.000Z' },
        chapterDoc,
      ),
    ).toBe('DELETED');
  });

  it('splits verse text into non-overlapping UTF-16 highlight segments', () => {
    const verse: ChapterVerse = { verseId: '1', text: '가나다라마바사아자차' };
    const segments = buildVerseHighlightSegments(verse, [
      { id: 'h1', color: 'OCHRE', start: 1, end: 4 },
      { id: 'h2', color: 'LEAF', start: 6, end: 8 },
    ]);

    expect(segments.map((s) => ({ text: s.text, color: s.color }))).toEqual([
      { text: '가', color: undefined },
      { text: '나다라', color: 'OCHRE' },
      { text: '마바', color: undefined },
      { text: '사아', color: 'LEAF' },
      { text: '자차', color: undefined },
    ]);

    expect(buildVerseHighlightSegments({ verseId: '21', text: '(없음)' }, [
      { id: 'h3', color: 'SKY', start: 0, end: 4 },
    ])).toEqual([{ start: 0, end: 4, text: '(없음)' }]);
  });

  it('sorts highlights by RECENT and CANONICAL order while hiding tombstones', () => {
    const items: HighlightDto[] = [
      {
        id: 'b-gen',
        schemaVersion: 1,
        userId: 'u1',
        translationId: 'KRV1961',
        contentVersion: 'v1',
        versificationId: 'obs',
        bookId: 'GEN',
        bookOrder: 1,
        chapter: 2,
        verseStartId: '3',
        verseEndId: '3',
        verseOrder: 3,
        startOffset: 0,
        endOffset: 5,
        offsetUnit: 'UTF16_CODE_UNIT',
        selectedTextHash: 'a'.repeat(64),
        color: 'OCHRE',
        createdAt: '2026-12-08T01:00:00.000Z',
        updatedAt: '2026-12-08T01:00:00.000Z',
        revision: 1,
        deletedAt: null,
      },
      {
        id: 'a-rev',
        schemaVersion: 1,
        userId: 'u1',
        translationId: 'KRV1961',
        contentVersion: 'v1',
        versificationId: 'obs',
        bookId: 'REV',
        bookOrder: 66,
        chapter: 1,
        verseStartId: '1',
        verseEndId: '1',
        verseOrder: 1,
        startOffset: 0,
        endOffset: 5,
        offsetUnit: 'UTF16_CODE_UNIT',
        selectedTextHash: 'b'.repeat(64),
        color: 'LEAF',
        createdAt: '2026-12-08T02:00:00.000Z',
        updatedAt: '2026-12-08T02:00:00.000Z',
        revision: 1,
        deletedAt: null,
      },
      {
        id: 'deleted-exo',
        schemaVersion: 1,
        userId: 'u1',
        translationId: 'KRV1961',
        contentVersion: 'v1',
        versificationId: 'obs',
        bookId: 'EXO',
        bookOrder: 2,
        chapter: 1,
        verseStartId: '1',
        verseEndId: '1',
        verseOrder: 1,
        startOffset: 0,
        endOffset: 5,
        offsetUnit: 'UTF16_CODE_UNIT',
        selectedTextHash: 'c'.repeat(64),
        color: 'SKY',
        createdAt: '2026-12-08T03:00:00.000Z',
        updatedAt: '2026-12-08T03:00:00.000Z',
        revision: 2,
        deletedAt: '2026-12-08T04:00:00.000Z',
      },
    ];

    expect(sortAndFilterHighlights(items, 'RECENT').map((i) => i.id)).toEqual(['a-rev', 'b-gen']);
    expect(sortAndFilterHighlights(items, 'CANONICAL').map((i) => i.id)).toEqual(['b-gen', 'a-rev']);
    expect(sortAndFilterHighlights(items, 'RECENT', { color: 'OCHRE' }).map((i) => i.id)).toEqual([
      'b-gen',
    ]);
  });
});

describe('P4 responsive pagination & anchor preservation across resize/zoom', () => {
  it('enforces two-page spread threshold without shrinking font and preserves active verse anchor on reflow', () => {
    expect(computeSpreadEligible(360, 20)).toBe(false);
    expect(computeSpreadEligible(840, 20)).toBe(true);
    expect(computeSpreadEligible(840, 28)).toBe(false); // 28 * 42 = 1176px needed

    const longChapter: ChapterVerse[] = Array.from({ length: 40 }, (_, i) => ({
      verseId: String(i + 1),
      text: `[테스트 문장 ${i + 1}] 반응형 페이지 분할 및 글자 크기 확대 시 읽기 위치 보존 테스트입니다.`,
    }));

    const desktopPages = paginateChapterVerses(longChapter, {
      columnWidthPx: 640,
      viewportHeightPx: 540,
      fontSizePx: 20,
      lineHeight: 1.95,
    });
    expect(desktopPages.length).toBeGreaterThan(2);

    const anchorVerseId = '25';
    const desktopPageIdx = findPageIndexForVerse(desktopPages, anchorVerseId);
    expect(desktopPages[desktopPageIdx]?.verses.some((v) => v.verseId === anchorVerseId)).toBe(true);

    // Simulate folding into narrow phone viewport + enlarging font to 32px
    const foldedLargePages = paginateChapterVerses(longChapter, {
      columnWidthPx: 320,
      viewportHeightPx: 520,
      fontSizePx: 32,
      lineHeight: 2.1,
    });
    expect(foldedLargePages.length).toBeGreaterThan(desktopPages.length);

    const foldedPageIdx = findPageIndexForVerse(foldedLargePages, anchorVerseId);
    expect(
      foldedLargePages[foldedPageIdx]?.verses.some((v) => v.verseId === anchorVerseId),
    ).toBe(true);
  });
});
