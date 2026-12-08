import {
  type VerseHighlightSpan,
  buildVerseHighlightSegments,
  isHighlightableVerse,
  isOmissionVerseText,
  parseVerseId,
} from '@pilgrim/bible-core';
import type { ChapterVerse, HighlightDto } from '@pilgrim/types';

const HIGHLIGHT_COLOR_VAR: Record<HighlightDto['color'], string> = {
  OCHRE: 'var(--hl-ochre)',
  LEAF: 'var(--hl-leaf)',
  SKY: 'var(--hl-sky)',
  STONE: 'var(--hl-stone)',
};

interface VerseParagraphProps {
  verse: ChapterVerse;
  spans: readonly VerseHighlightSpan[];
  isAnchorFocused?: boolean | undefined;
}

export function VerseParagraph({ verse, spans, isAnchorFocused }: VerseParagraphProps) {
  const parsed = parseVerseId(verse.verseId);
  const highlightable = isHighlightableVerse(verse);
  const isOmission = isOmissionVerseText(verse.text);
  const segments = buildVerseHighlightSegments(verse, spans);

  const mergedAriaLabel = parsed.isMerged
    ? `${parsed.start}에서 ${parsed.end}절 병합 절`
    : undefined;

  return (
    <p
      id={`verse-${verse.verseId}`}
      data-verse={verse.verseId}
      data-merged={parsed.isMerged ? 'true' : 'false'}
      data-highlightable={highlightable ? 'true' : 'false'}
      aria-label={mergedAriaLabel}
      className={
        isOmission
          ? 'select-none rounded-lg px-1.5 py-0.5'
          : isAnchorFocused
            ? 'rounded-lg px-1.5 py-0.5 transition-colors'
            : 'px-1.5 py-0.5'
      }
      style={{
        color: highlightable ? 'var(--text)' : 'var(--muted)',
        backgroundColor: isAnchorFocused ? 'var(--soft)' : undefined,
      }}
    >
      <span
        data-verse-label="true"
        className="mr-2 select-none font-sans text-xs font-semibold"
        style={{ color: 'var(--ochre)' }}
      >
        {verse.verseId}
      </span>
      <span data-verse-body="true">
        {segments.map((seg) =>
          seg.color ? (
            <mark
              key={`${seg.start}-${seg.end}-${seg.highlightId ?? ''}`}
              className="reader-mark"
              style={{ backgroundColor: HIGHLIGHT_COLOR_VAR[seg.color] }}
            >
              {seg.text}
            </mark>
          ) : (
            <span key={`${seg.start}-${seg.end}`}>{seg.text}</span>
          ),
        )}
      </span>
      {isOmission ? (
        <span className="ml-2 font-sans text-xs" style={{ color: 'var(--muted)' }}>
          (하이라이트 제외)
        </span>
      ) : null}
    </p>
  );
}
