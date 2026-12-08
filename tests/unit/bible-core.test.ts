import {
  KRV1961_OFFICIAL_MERGED_VERSES,
  KRV1961_OFFICIAL_OMISSION_VERSES,
  MAX_HIGHLIGHT_UTF16_LENGTH,
  PROTESTANT_66_BOOKS,
  auditChapterVersification,
  buildContentKey,
  computeSelectedTextHash,
  countCoveredVerseNumbers,
  extractAnchoredText,
  getBookOrder,
  isHighlightableVerse,
  isOfficialKrv1961MergedVerse,
  isOfficialKrv1961OmissionVerse,
  isOmissionVerseText,
  isValidBookId,
  isValidUtf16Boundary,
  parseVerseId,
} from '@pilgrim/bible-core';
import { describe, expect, it } from 'vitest';

describe('bible-core canon & versification', () => {
  it('contains 66 canonical books with stable orders', () => {
    expect(PROTESTANT_66_BOOKS).toHaveLength(66);
    expect(getBookOrder('GEN')).toBe(1);
    expect(getBookOrder('DEU')).toBe(5);
    expect(getBookOrder('REV')).toBe(66);
    expect(isValidBookId('GEN')).toBe(true);
    expect(isValidBookId('INVALID')).toBe(false);
    expect(
      buildContentKey({
        translationId: 'KRV1961',
        contentVersion: 'v1',
        versificationId: 'obs1',
        bookId: 'DEU',
        chapter: 6,
        verseId: '18-19',
      }),
    ).toBe('KRV1961:v1:obs1:DEU.6.18-19');
  });

  it('preserves single and merged verse IDs and rejects reversed ranges', () => {
    expect(parseVerseId('17')).toEqual({ raw: '17', start: 17, end: 17, isMerged: false });
    expect(parseVerseId('18-19')).toEqual({ raw: '18-19', start: 18, end: 19, isMerged: true });
    expect(() => parseVerseId('19-18')).toThrow(/INVALID_MERGED_VERSE_RANGE/);
    expect(() => parseVerseId('0')).toThrow(/INVALID_VERSE_ID/);

    expect(
      countCoveredVerseNumbers([{ verseId: '17' }, { verseId: '18-19' }, { verseId: '20' }]),
    ).toBe(4);
  });

  it('detects (없음) omission verses and excludes them from highlighting', () => {
    expect(isOmissionVerseText('(없음)')).toBe(true);
    expect(isHighlightableVerse({ text: '(없음)' })).toBe(false);
    expect(isHighlightableVerse({ text: '   ' })).toBe(false);
    expect(isHighlightableVerse({ text: '테스트 문장' })).toBe(true);
  });
});

describe('bible-core UTF-16 anchor & hash', () => {
  it('rejects surrogate pair middle splits and out-of-range offsets', () => {
    const sample = '가😀나';
    // '가' -> [0,1), '😀' -> [1,3), '나' -> [3,4)
    expect(isValidUtf16Boundary(sample, 0)).toBe(true);
    expect(isValidUtf16Boundary(sample, 1)).toBe(true);
    expect(isValidUtf16Boundary(sample, 2)).toBe(false);
    expect(isValidUtf16Boundary(sample, 3)).toBe(true);
    expect(isValidUtf16Boundary(sample, 4)).toBe(true);
    expect(isValidUtf16Boundary(sample, -1)).toBe(false);
    expect(isValidUtf16Boundary(sample, 5)).toBe(false);
  });

  it('extracts multi-verse slices joined with LF and computes SHA-256 hex', async () => {
    const verses = [
      { verseId: '1', text: '첫째 테스트 문장입니다.' },
      { verseId: '2', text: '둘째 테스트 문장입니다.' },
      { verseId: '3', text: '(없음)' },
    ];
    const extracted = extractAnchoredText(verses, '1', '2', 3, 2);
    expect(extracted).toBe('테스트 문장입니다.\n둘째');

    const hash = await computeSelectedTextHash(extracted);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await computeSelectedTextHash(extracted)).toBe(hash);

    expect(() => extractAnchoredText(verses, '3', '3', 0, 4)).toThrow(
      /OMISSION_VERSE_NOT_HIGHLIGHTABLE/,
    );
  });

  it('enforces MAX_HIGHLIGHT_UTF16_LENGTH (8192)', () => {
    const longText = '가'.repeat(MAX_HIGHLIGHT_UTF16_LENGTH + 1);
    expect(() =>
      extractAnchoredText([{ verseId: '1', text: longText }], '1', '1', 0, longText.length),
    ).toThrow(/HIGHLIGHT_TOO_LONG/);
  });
});

describe('bible-core KRV1961 exception registries and chapter auditor', () => {
  it('registers exact 19 merged verses and 13 omission verses', () => {
    expect(KRV1961_OFFICIAL_MERGED_VERSES).toHaveLength(19);
    expect(KRV1961_OFFICIAL_OMISSION_VERSES).toHaveLength(13);
    expect(isOfficialKrv1961MergedVerse('DEU.6.18-19')).toBe(true);
    expect(isOfficialKrv1961MergedVerse('GEN.1.1')).toBe(false);
    expect(isOfficialKrv1961OmissionVerse('MAT.17.21')).toBe(true);
    expect(isOfficialKrv1961OmissionVerse('GEN.1.1')).toBe(false);
  });

  it('audits clean chapter with merged and omission verses without issues', () => {
    const audit = auditChapterVersification('DEU', 6, [
      { verseId: '1', text: '[테스트 문장 1]' },
      { verseId: '2-3', text: '[테스트 병합 문장 2-3]' },
      { verseId: '4', text: '(없음)' },
    ]);
    expect(audit.issues).toEqual([]);
    expect(audit.verseEntries).toBe(3);
    expect(audit.coveredVerseNumbers).toBe(4);
    expect(audit.mergedVerses).toEqual(['DEU.6.2-3']);
    expect(audit.omissionVerses).toEqual(['DEU.6.4']);
  });

  it('detects duplicate IDs, gaps, empty text, and disallowed control characters', () => {
    const badAudit = auditChapterVersification('GEN', 1, [
      { verseId: '1', text: '[테스트 1]' },
      { verseId: '1', text: '   ' },
      { verseId: '4', text: '제어문자\u0007포함' },
      { verseId: '5', text: '대체문자\uFFFD포함' },
    ]);
    const codes = badAudit.issues.map((issue) => issue.code);
    expect(codes).toContain('DUPLICATE_VERSE_ID');
    expect(codes).toContain('EMPTY_VERSE_TEXT');
    expect(codes).toContain('NON_CONTIGUOUS_VERSE_SEQUENCE');
    expect(codes).toContain('DISALLOWED_CONTROL_CHAR');
  });
});
