import { PilgrimButton, StatusBadge } from '@pilgrim/ui';
import { BookOpen, Highlighter, Moon, Settings2, Sun } from 'lucide-react';
import { type ReaderFontWeight, useUiPreferencesStore } from '../../stores/ui-preferences.ts';

export type ReaderSubTab = 'read' | 'highlights';

interface ReaderToolbarProps {
  translationLabel: string;
  providerLabel: string;
  deliveryMode: string;
  publishAllowed: boolean;
  approvalStatus: string;
  activeTab: ReaderSubTab;
  onChangeTab: (tab: ReaderSubTab) => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  highlightCount: number;
}

export function ReaderToolbar({
  translationLabel,
  providerLabel,
  deliveryMode,
  publishAllowed,
  approvalStatus,
  activeTab,
  onChangeTab,
  settingsOpen,
  onToggleSettings,
  highlightCount,
}: ReaderToolbarProps) {
  const theme = useUiPreferencesStore((s) => s.theme);
  const highContrast = useUiPreferencesStore((s) => s.highContrast);
  const fontSizePx = useUiPreferencesStore((s) => s.fontSizePx);
  const lineHeight = useUiPreferencesStore((s) => s.lineHeight);
  const fontWeight = useUiPreferencesStore((s) => s.fontWeight);
  const readerViewMode = useUiPreferencesStore((s) => s.readerViewMode);
  const twoPageSpread = useUiPreferencesStore((s) => s.twoPageSpread);

  const toggleTheme = useUiPreferencesStore((s) => s.toggleTheme);
  const toggleHighContrast = useUiPreferencesStore((s) => s.toggleHighContrast);
  const setFontSizePx = useUiPreferencesStore((s) => s.setFontSizePx);
  const setLineHeight = useUiPreferencesStore((s) => s.setLineHeight);
  const setFontWeight = useUiPreferencesStore((s) => s.setFontWeight);
  const setReaderViewMode = useUiPreferencesStore((s) => s.setReaderViewMode);
  const toggleTwoPageSpread = useUiPreferencesStore((s) => s.toggleTwoPageSpread);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">말씀 Reader</h1>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
            {translationLabel} · {providerLabel} · 전달 {deliveryMode} · 상태{' '}
            {publishAllowed ? 'APPROVED' : approvalStatus}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge label="100% 모던 UI (WebGL 0%)" tone="accent" />
          <StatusBadge
            label={publishAllowed ? '공개 발행 승인' : '로컬 검수 전용'}
            tone={publishAllowed ? 'accent' : 'ochre'}
          />

          <div
            className="flex rounded-lg border p-0.5"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
            role="tablist"
            aria-label="말씀 화면 탭"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'read'}
              onClick={() => onChangeTab('read')}
              className="pilgrim-focus-ring flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium"
              style={{
                backgroundColor: activeTab === 'read' ? 'var(--soft)' : 'transparent',
                color: activeTab === 'read' ? 'var(--accent)' : 'var(--muted)',
              }}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              본문 읽기
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'highlights'}
              onClick={() => onChangeTab('highlights')}
              className="pilgrim-focus-ring flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium"
              style={{
                backgroundColor: activeTab === 'highlights' ? 'var(--soft)' : 'transparent',
                color: activeTab === 'highlights' ? 'var(--accent)' : 'var(--muted)',
              }}
            >
              <Highlighter className="h-3.5 w-3.5" aria-hidden="true" />
              나의 말씀 ({highlightCount})
            </button>
          </div>

          <PilgrimButton
            variant="secondary"
            aria-expanded={settingsOpen}
            aria-controls="reader-display-settings"
            onClick={onToggleSettings}
          >
            <Settings2 className="h-4 w-4" aria-hidden="true" />
            보기 설정
          </PilgrimButton>
        </div>
      </div>

      {settingsOpen ? (
        <div
          id="reader-display-settings"
          className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
        >
          <div className="space-y-1">
            <label htmlFor="reader-font-size" className="block text-xs font-medium">
              글자 크기 ({fontSizePx}px)
            </label>
            <input
              id="reader-font-size"
              type="range"
              min={18}
              max={34}
              value={fontSizePx}
              onChange={(e) => setFontSizePx(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="reader-line-height" className="block text-xs font-medium">
              줄간격 ({lineHeight.toFixed(2)})
            </label>
            <input
              id="reader-line-height"
              type="range"
              min={1.65}
              max={2.25}
              step={0.05}
              value={lineHeight}
              onChange={(e) => setLineHeight(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <span className="block text-xs font-medium">글자 굵기</span>
            <div className="flex gap-1.5">
              {([400, 500, 600] as readonly ReaderFontWeight[]).map((weight) => (
                <PilgrimButton
                  key={weight}
                  variant={fontWeight === weight ? 'primary' : 'secondary'}
                  onClick={() => setFontWeight(weight)}
                >
                  {weight === 400 ? '보통' : weight === 500 ? '중간' : '굵게'}
                </PilgrimButton>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium">보기 방식 · 대비</span>
            <div className="flex flex-wrap gap-1.5">
              <PilgrimButton
                variant={readerViewMode === 'scroll' ? 'primary' : 'secondary'}
                onClick={() => setReaderViewMode('scroll')}
              >
                스크롤
              </PilgrimButton>
              <PilgrimButton
                variant={readerViewMode === 'page' ? 'primary' : 'secondary'}
                onClick={() => setReaderViewMode('page')}
              >
                페이지
              </PilgrimButton>
              {readerViewMode === 'page' ? (
                <PilgrimButton
                  variant={twoPageSpread ? 'primary' : 'secondary'}
                  onClick={toggleTwoPageSpread}
                >
                  두 쪽 {twoPageSpread ? '켜짐' : '꺼짐'}
                </PilgrimButton>
              ) : null}
              <PilgrimButton variant="secondary" onClick={toggleTheme} aria-label="테마 전환">
                {theme === 'light' ? (
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </PilgrimButton>
              <PilgrimButton variant="secondary" onClick={toggleHighContrast}>
                고대비 {highContrast ? 'ON' : 'OFF'}
              </PilgrimButton>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
