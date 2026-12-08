import type { ChapterDocumentDto, ChapterVerse, HighlightDto } from '@pilgrim/types';
import { isHighlightableVerse } from './versification.ts';

export const MAX_HIGHLIGHT_UTF16_LENGTH = 8192;

const GRAPHEME_SEGMENTER = new Intl.Segmenter('ko', { granularity: 'grapheme' });

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

export function isValidUtf16Boundary(text: string, offset: number): boolean {
  if (!Number.isInteger(offset) || offset < 0 || offset > text.length) {
    return false;
  }
  if (offset === 0 || offset === text.length) {
    return true;
  }
  const prev = text.charCodeAt(offset - 1);
  const curr = text.charCodeAt(offset);
  if (isHighSurrogate(prev) && isLowSurrogate(curr)) {
    return false;
  }
  for (const segment of GRAPHEME_SEGMENTER.segment(text)) {
    if (segment.index === offset) {
      return true;
    }
    if (segment.index > offset) {
      return false;
    }
  }
  return false;
}

export function snapOffsetToValidUtf16Boundary(text: string, rawOffset: number): number {
  if (text.length === 0) {
    return 0;
  }
  const clamped = Math.max(0, Math.min(text.length, Math.trunc(rawOffset)));
  if (clamped === 0 || clamped === text.length) {
    return clamped;
  }
  let lastBoundary = 0;
  for (const segment of GRAPHEME_SEGMENTER.segment(text)) {
    if (segment.index === clamped) {
      return clamped;
    }
    if (segment.index > clamped) {
      return lastBoundary;
    }
    lastBoundary = segment.index;
  }
  return lastBoundary;
}

export type ResolvedAnchorStatus =
  | 'EXACT'
  | 'CLAMPED_OFFSET'
  | 'ADJUSTED_FROM_OMISSION'
  | 'CHAPTER_HEAD'
  | 'FALLBACK_CHAPTER_HEAD';

export interface ResolvedReadingAnchor {
  status: ResolvedAnchorStatus;
  verseId: string | null;
  offset: number;
}

export function resolveReadingAnchor(
  verses: readonly ChapterVerse[],
  targetVerseId: string | null,
  targetOffset = 0,
): ResolvedReadingAnchor {
  const firstHighlightable = verses.find((v) => isHighlightableVerse(v));

  if (targetVerseId === null) {
    return {
      status: 'CHAPTER_HEAD',
      verseId: firstHighlightable?.verseId ?? null,
      offset: 0,
    };
  }

  const targetIdx = verses.findIndex((v) => v.verseId === targetVerseId);
  if (targetIdx < 0) {
    return {
      status: 'FALLBACK_CHAPTER_HEAD',
      verseId: firstHighlightable?.verseId ?? null,
      offset: 0,
    };
  }

  const targetVerse = verses[targetIdx];
  if (targetVerse && isHighlightableVerse(targetVerse)) {
    const snapped = snapOffsetToValidUtf16Boundary(targetVerse.text, targetOffset);
    return {
      status: snapped === targetOffset ? 'EXACT' : 'CLAMPED_OFFSET',
      verseId: targetVerse.verseId,
      offset: snapped,
    };
  }

  // "(없음)" 생략 절은 인접 유효 절(뒤쪽 우선, 없으면 앞쪽, 없으면 null)로 안전 해석 (§6.2 / 설계도 #1 §3.1)
  for (let i = targetIdx + 1; i < verses.length; i += 1) {
    const nextVerse = verses[i];
    if (nextVerse && isHighlightableVerse(nextVerse)) {
      return {
        status: 'ADJUSTED_FROM_OMISSION',
        verseId: nextVerse.verseId,
        offset: 0,
      };
    }
  }
  for (let i = targetIdx - 1; i >= 0; i -= 1) {
    const prevVerse = verses[i];
    if (prevVerse && isHighlightableVerse(prevVerse)) {
      return {
        status: 'ADJUSTED_FROM_OMISSION',
        verseId: prevVerse.verseId,
        offset: 0,
      };
    }
  }

  return {
    status: 'ADJUSTED_FROM_OMISSION',
    verseId: null,
    offset: 0,
  };
}

export function extractAnchoredText(
  verses: readonly ChapterVerse[],
  startVerseId: string,
  endVerseId: string,
  startOffset: number,
  endOffset: number,
): string {
  const startIdx = verses.findIndex((v) => v.verseId === startVerseId);
  const endIdx = verses.findIndex((v) => v.verseId === endVerseId);
  if (startIdx < 0 || endIdx < 0 || startIdx > endIdx) {
    throw new Error(`INVALID_VERSE_SPAN: ${startVerseId}..${endVerseId}`);
  }

  const slices: string[] = [];
  for (let i = startIdx; i <= endIdx; i += 1) {
    const verse = verses[i];
    if (!verse) continue;
    if (!isHighlightableVerse(verse)) {
      throw new Error(`OMISSION_VERSE_NOT_HIGHLIGHTABLE: ${verse.verseId}`);
    }
    const segStart = i === startIdx ? startOffset : 0;
    const segEnd = i === endIdx ? endOffset : verse.text.length;
    if (
      !isValidUtf16Boundary(verse.text, segStart) ||
      !isValidUtf16Boundary(verse.text, segEnd) ||
      segStart > segEnd
    ) {
      throw new Error(`INVALID_UTF16_BOUNDARY: ${verse.verseId}[${segStart},${segEnd})`);
    }
    slices.push(verse.text.slice(segStart, segEnd));
  }

  const joined = slices.join('\n');
  if (joined.length === 0) {
    throw new Error('EMPTY_HIGHLIGHT_SELECTION');
  }
  if (joined.length > MAX_HIGHLIGHT_UTF16_LENGTH) {
    throw new Error(`HIGHLIGHT_TOO_LONG: ${joined.length}`);
  }
  return joined;
}

export async function computeSelectedTextHash(selectedText: string): Promise<string> {
  const bytes = new TextEncoder().encode(selectedText);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export type HighlightRenderStatus =
  | 'CURRENT'
  | 'VERSION_CHANGED'
  | 'TEXT_CHANGED'
  | 'SOURCE_UNAVAILABLE'
  | 'DELETED';

export async function evaluateHighlightStatus(
  highlight: Pick<
    HighlightDto,
    | 'translationId'
    | 'contentVersion'
    | 'bookId'
    | 'chapter'
    | 'verseStartId'
    | 'verseEndId'
    | 'startOffset'
    | 'endOffset'
    | 'selectedTextHash'
    | 'deletedAt'
  >,
  chapterDoc: ChapterDocumentDto,
): Promise<HighlightRenderStatus> {
  if (highlight.deletedAt != null) {
    return 'DELETED';
  }
  if (
    highlight.translationId !== chapterDoc.translationId ||
    highlight.bookId !== chapterDoc.bookId ||
    highlight.chapter !== chapterDoc.chapter
  ) {
    return 'SOURCE_UNAVAILABLE';
  }

  try {
    const actualText = extractAnchoredText(
      chapterDoc.verses,
      highlight.verseStartId,
      highlight.verseEndId,
      highlight.startOffset,
      highlight.endOffset,
    );
    const actualHash = await computeSelectedTextHash(actualText);
    if (actualHash === highlight.selectedTextHash) {
      return 'CURRENT';
    }
  } catch {
    // Anchor range no longer matches the current chapter text
  }

  return highlight.contentVersion !== chapterDoc.contentVersion ? 'VERSION_CHANGED' : 'TEXT_CHANGED';
}

export interface VerseHighlightSpan {
  id: string;
  color: HighlightDto['color'];
  start: number;
  end: number;
}

export interface VerseTextSegment {
  start: number;
  end: number;
  text: string;
  highlightId?: string | undefined;
  color?: HighlightDto['color'] | undefined;
}

export function buildVerseHighlightSegments(
  verse: ChapterVerse,
  spans: readonly VerseHighlightSpan[],
): VerseTextSegment[] {
  const text = verse.text;
  if (text.length === 0) {
    return [];
  }
  if (!isHighlightableVerse(verse) || spans.length === 0) {
    return [{ start: 0, end: text.length, text }];
  }

  const normalized = spans
    .map((span) => ({
      id: span.id,
      color: span.color,
      start: snapOffsetToValidUtf16Boundary(text, span.start),
      end: snapOffsetToValidUtf16Boundary(text, span.end),
    }))
    .filter((span) => span.end > span.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (normalized.length === 0) {
    return [{ start: 0, end: text.length, text }];
  }

  const segments: VerseTextSegment[] = [];
  let cursor = 0;

  for (const span of normalized) {
    if (span.end <= cursor) {
      continue;
    }
    const effectiveStart = Math.max(cursor, span.start);
    if (effectiveStart > cursor) {
      segments.push({
        start: cursor,
        end: effectiveStart,
        text: text.slice(cursor, effectiveStart),
      });
    }
    if (span.end > effectiveStart) {
      segments.push({
        start: effectiveStart,
        end: span.end,
        text: text.slice(effectiveStart, span.end),
        highlightId: span.id,
        color: span.color,
      });
      cursor = span.end;
    }
  }

  if (cursor < text.length) {
    segments.push({
      start: cursor,
      end: text.length,
      text: text.slice(cursor),
    });
  }

  return segments;
}
