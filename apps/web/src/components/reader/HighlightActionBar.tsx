import type { HighlightDto } from '@pilgrim/types';
import { PilgrimButton } from '@pilgrim/ui';
import { Highlighter, X } from 'lucide-react';

const COLOR_CHOICES: ReadonlyArray<{
  color: HighlightDto['color'];
  label: string;
  cssVar: string;
}> = [
  { color: 'OCHRE', label: '황토', cssVar: 'var(--hl-ochre)' },
  { color: 'LEAF', label: '숲잎', cssVar: 'var(--hl-leaf)' },
  { color: 'SKY', label: '하늘', cssVar: 'var(--hl-sky)' },
  { color: 'STONE', label: '돌빛', cssVar: 'var(--hl-stone)' },
];

interface HighlightActionBarProps {
  selectedVerseRangeLabel: string;
  previewText: string;
  onSaveColor: (color: HighlightDto['color']) => void;
  onDismiss: () => void;
}

export function HighlightActionBar({
  selectedVerseRangeLabel,
  previewText,
  onSaveColor,
  onDismiss,
}: HighlightActionBarProps) {
  const truncatedPreview =
    previewText.length > 64 ? `${previewText.slice(0, 64)}…` : previewText;

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--ochre)' }}
      role="region"
      aria-label="선택한 말씀 하이라이트 저장"
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--ochre)' }}>
          <Highlighter className="h-3.5 w-3.5" aria-hidden="true" />
          선택 구간: {selectedVerseRangeLabel}
        </p>
        <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--muted)' }}>
          “{truncatedPreview}”
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {COLOR_CHOICES.map(({ color, label, cssVar }) => (
          <button
            key={color}
            type="button"
            onClick={() => onSaveColor(color)}
            className="pilgrim-focus-ring flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
            style={{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--bg)',
              color: 'var(--text)',
            }}
          >
            <span
              className="inline-block h-3 w-3 rounded-full border"
              style={{ backgroundColor: cssVar, borderColor: 'var(--border)' }}
              aria-hidden="true"
            />
            {label}
          </button>
        ))}

        <PilgrimButton variant="secondary" onClick={onDismiss} aria-label="선택 닫기">
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </PilgrimButton>
      </div>
    </div>
  );
}
