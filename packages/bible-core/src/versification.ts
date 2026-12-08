import type { BookId, ChapterVerse } from '@pilgrim/types';

export const OMISSION_MARKER = '(없음)';

export const KRV1961_OFFICIAL_MERGED_VERSES = [
  'DEU.6.18-19',
  'DEU.15.4-5',
  'DEU.30.9-10',
  'JOS.2.12-13',
  '1CH.16.12-13',
  'JOB.31.33-34',
  'JOB.35.10-11',
  'PSA.92.1-3',
  'PSA.105.5-6',
  'ISA.7.8-9',
  'ISA.30.1-2',
  'ISA.48.1-2',
  'JER.21.1-2',
  'JER.32.3-5',
  'JER.33.10-11',
  'EZK.24.4-5',
  'EZK.25.2-3',
  'ACT.15.25-26',
  'ROM.9.1-2',
] as const;

export const KRV1961_OFFICIAL_OMISSION_VERSES = [
  'MAT.17.21',
  'MAT.18.11',
  'MAT.23.14',
  'MRK.9.44',
  'MRK.9.46',
  'MRK.11.26',
  'MRK.15.28',
  'LUK.17.36',
  'LUK.23.17',
  'ACT.8.37',
  'ACT.15.34',
  'ACT.28.29',
  'ROM.16.24',
] as const;

const MERGED_VERSE_SET = new Set<string>(KRV1961_OFFICIAL_MERGED_VERSES);
const OMISSION_VERSE_SET = new Set<string>(KRV1961_OFFICIAL_OMISSION_VERSES);

export function isOfficialKrv1961MergedVerse(key: string): boolean {
  return MERGED_VERSE_SET.has(key);
}

export function isOfficialKrv1961OmissionVerse(key: string): boolean {
  return OMISSION_VERSE_SET.has(key);
}

export interface ParsedVerseId {
  raw: string;
  start: number;
  end: number;
  isMerged: boolean;
}

const VERSE_ID_PATTERN = /^([1-9]\d*)(?:-([1-9]\d*))?$/;

export function parseVerseId(verseId: string): ParsedVerseId {
  const match = VERSE_ID_PATTERN.exec(verseId);
  if (!match) {
    throw new Error(`INVALID_VERSE_ID: ${verseId}`);
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : start;
  if (match[2] !== undefined && end <= start) {
    throw new Error(`INVALID_MERGED_VERSE_RANGE: ${verseId}`);
  }
  return {
    raw: verseId,
    start,
    end,
    isMerged: match[2] !== undefined,
  };
}

export function isOmissionVerseText(text: string): boolean {
  return text.trim() === OMISSION_MARKER;
}

export function isHighlightableVerse(verse: Pick<ChapterVerse, 'text'>): boolean {
  const trimmed = verse.text.trim();
  return trimmed.length > 0 && trimmed !== OMISSION_MARKER;
}

export function countCoveredVerseNumbers(verses: readonly Pick<ChapterVerse, 'verseId'>[]): number {
  let total = 0;
  for (const verse of verses) {
    const parsed = parseVerseId(verse.verseId);
    total += parsed.end - parsed.start + 1;
  }
  return total;
}

export type VersificationAuditIssueCode =
  | 'EMPTY_CHAPTER'
  | 'INVALID_VERSE_ID'
  | 'DUPLICATE_VERSE_ID'
  | 'NON_CONTIGUOUS_VERSE_SEQUENCE'
  | 'EMPTY_VERSE_TEXT'
  | 'DISALLOWED_CONTROL_CHAR';

export interface VersificationAuditIssue {
  code: VersificationAuditIssueCode;
  coordinate: string;
  detail: string;
}

export interface ChapterVersificationAudit {
  bookId: BookId;
  chapter: number;
  verseEntries: number;
  coveredVerseNumbers: number;
  mergedVerses: string[];
  omissionVerses: string[];
  issues: VersificationAuditIssue[];
}

function hasDisallowedControlChar(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f ||
      code === 0xfffd
    ) {
      return true;
    }
  }
  return false;
}

export function auditChapterVersification(
  bookId: BookId,
  chapter: number,
  verses: readonly ChapterVerse[],
): ChapterVersificationAudit {
  const issues: VersificationAuditIssue[] = [];
  const mergedVerses: string[] = [];
  const omissionVerses: string[] = [];
  const seenVerseIds = new Set<string>();

  if (verses.length === 0) {
    issues.push({
      code: 'EMPTY_CHAPTER',
      coordinate: `${bookId}.${chapter}`,
      detail: 'Chapter contains zero verses',
    });
    return {
      bookId,
      chapter,
      verseEntries: 0,
      coveredVerseNumbers: 0,
      mergedVerses,
      omissionVerses,
      issues,
    };
  }

  let prevEnd = 0;
  let coveredVerseNumbers = 0;

  for (const verse of verses) {
    const coordinate = `${bookId}.${chapter}.${verse.verseId}`;

    if (seenVerseIds.has(verse.verseId)) {
      issues.push({
        code: 'DUPLICATE_VERSE_ID',
        coordinate,
        detail: `Duplicate verseId ${verse.verseId}`,
      });
    } else {
      seenVerseIds.add(verse.verseId);
    }

    let parsed: ParsedVerseId | null = null;
    try {
      parsed = parseVerseId(verse.verseId);
    } catch (error) {
      issues.push({
        code: 'INVALID_VERSE_ID',
        coordinate,
        detail: error instanceof Error ? error.message : 'Invalid verseId',
      });
    }

    if (parsed) {
      if (parsed.start !== prevEnd + 1) {
        issues.push({
          code: 'NON_CONTIGUOUS_VERSE_SEQUENCE',
          coordinate,
          detail: `Expected verse starting at ${prevEnd + 1}, got ${verse.verseId}`,
        });
      }
      prevEnd = parsed.end;
      coveredVerseNumbers += parsed.end - parsed.start + 1;
      if (parsed.isMerged) {
        mergedVerses.push(coordinate);
      }
    }

    if (verse.text.trim().length === 0) {
      issues.push({
        code: 'EMPTY_VERSE_TEXT',
        coordinate,
        detail: 'Verse text is empty or whitespace-only',
      });
    }

    if (hasDisallowedControlChar(verse.text)) {
      issues.push({
        code: 'DISALLOWED_CONTROL_CHAR',
        coordinate,
        detail: 'Verse text contains disallowed control character or replacement char',
      });
    }

    if (isOmissionVerseText(verse.text)) {
      omissionVerses.push(coordinate);
    }
  }

  return {
    bookId,
    chapter,
    verseEntries: verses.length,
    coveredVerseNumbers,
    mergedVerses,
    omissionVerses,
    issues,
  };
}
