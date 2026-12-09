import {
  ITEM_CATALOG_V1,
  PILGRIMAGE_STAGES_V1,
  PROTESTANT_66_PROGRESS_SCHEME_V1,
} from '@pilgrim/config';
import {
  calculatePercentage,
  evaluateComebackState,
  formatEffectiveDateSeoul,
  resolveBookCompletionItem,
  resolvePilgrimMapPosition,
} from '@pilgrim/game-core';
import { PilgrimButton, PilgrimCard, StatusBadge } from '@pilgrim/ui';
import { BookOpen, Compass, Flame, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PixelSceneFrame } from '../components/pixel/PixelSceneFrame.tsx';
import { WordGrassGrid } from '../components/pixel/WordGrassGrid.tsx';
import { SyncStatusBar } from '../components/SyncStatusBar.tsx';
import { loadLocalReadingPosition } from '../lib/reader-position.ts';
import { useAuthSessionStore } from '../stores/auth-session.ts';
import { useLocalBetaProgressStore } from '../stores/local-beta-progress.ts';
import { useUiPreferencesStore } from '../stores/ui-preferences.ts';

export function HomePage() {
  const navigate = useNavigate();
  const theme = useUiPreferencesStore((s) => s.theme);
  const completedKeys = useLocalBetaProgressStore((s) => s.completedKeys);
  const dailyCounts = useLocalBetaProgressStore((s) => s.dailyCounts);
  const lastActivityDate = useLocalBetaProgressStore((s) => s.lastActivityDate);
  const localPosition = loadLocalReadingPosition();

  const authMode = useAuthSessionStore((s) => s.mode);
  const serverProgress = useAuthSessionStore((s) => s.serverProgress);
  const serverReadingPosition = useAuthSessionStore((s) => s.serverReadingPosition);

  const [previewReturning, setPreviewReturning] = useState(false);

  const isLive = authMode === 'AUTHENTICATED' && serverProgress !== null;
  const completedCount = isLive ? serverProgress.progress.completedCount : completedKeys.length;
  const totalUnits = isLive
    ? serverProgress.progress.totalUnits
    : PROTESTANT_66_PROGRESS_SCHEME_V1.totalUnits;
  const position = resolvePilgrimMapPosition(completedCount, totalUnits, PILGRIMAGE_STAGES_V1);
  const percent = calculatePercentage(completedCount, totalUnits);

  const todaySeoul = formatEffectiveDateSeoul(new Date());
  const serverLatestActivityDate = isLive
    ? serverProgress.recentActivities
        .map((a) => a.effectiveDate)
        .sort()
        .at(-1) ?? null
    : lastActivityDate;
  const effectiveLastActiveDate = previewReturning ? '2026-11-25' : serverLatestActivityDate;
  const comeback = evaluateComebackState(effectiveLastActiveDate, todaySeoul);
  const effectiveResumePosition = (isLive ? serverReadingPosition : null) ?? localPosition;
  const nextBookReward = resolveBookCompletionItem(
    effectiveResumePosition?.bookId ?? 'GEN',
    ITEM_CATALOG_V1,
  );
  const grassActivities = isLive
    ? [...serverProgress.recentActivities].sort((a, b) =>
        a.effectiveDate.localeCompare(b.effectiveDate),
      )
    : Object.entries(dailyCounts)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([effectiveDate, acceptedCount]) => ({
          effectiveDate,
          acceptedCount,
          updatedAt: `${effectiveDate}T00:00:00.000Z`,
        }));

  const resumeBookLabel = effectiveResumePosition?.bookId ?? '창세기';
  const resumeChapter = effectiveResumePosition?.chapter ?? 1;

  return (
    <div className="space-y-4">
      <SyncStatusBar compact />
      {comeback.isReturningPilgrim ? (
        <PilgrimCard>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <StatusBadge label="이탈 복귀 안내 (§19A)" tone="ochre" />
              <h2 className="mt-2 text-lg font-semibold">
                [{resumeBookLabel} {resumeChapter}장]에서 멈춘 걸음이 기다리고 있어요
              </h2>
              <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
                이전의 걸음은 그대로 남아 있습니다. 오늘부터 다시 걸을 수 있어요.
              </p>
            </div>
            <PilgrimButton onClick={() => navigate('/word')}>
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              가볍게 1장 이어 읽기
            </PilgrimButton>
          </div>
        </PilgrimCard>
      ) : null}

      <PilgrimCard className="overflow-hidden" style={{ padding: 0 }}>
        <PixelSceneFrame title="HomeLandscape">
          {() => (
            <img
              src={theme === 'dark' ? '/art/home-landscape/night.png' : '/art/home-landscape/dawn.png'}
              alt={
                theme === 'dark'
                  ? '달빛 아래 좁은 문과 순례길을 걷는 순례자 픽셀 풍경'
                  : '여명 아래 좁은 문과 천성을 향해 걷는 순례자 픽셀 풍경'
              }
              width={960}
              height={400}
              loading="eager"
              decoding="async"
              className="pixelated-art block h-auto w-full object-cover"
              style={{ backgroundColor: 'var(--soft)' }}
            />
          )}
        </PixelSceneFrame>
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <StatusBadge
                label={`${position.currentStage.order}거점 · ${position.currentStage.nameKo}`}
                tone="accent"
              />
              <h1 className="mt-2 text-xl font-semibold">오늘의 말씀 순례</h1>
              <p className="text-sm" style={{ color: 'var(--muted)' }}>
                멈춘 걸음이 있어도 괜찮아요. 오늘부터 다시 한 장을 걸을 수 있습니다.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <PilgrimButton
                variant="secondary"
                onClick={() => setPreviewReturning((prev) => !prev)}
              >
                {previewReturning ? '일반 상태 보기' : '7일+ 복귀 카드 미리보기'}
              </PilgrimButton>
              <PilgrimButton onClick={() => navigate('/word')}>
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                가볍게 1장 읽기
              </PilgrimButton>
            </div>
          </div>
        </div>
      </PilgrimCard>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <PilgrimCard>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium" style={{ color: 'var(--muted)' }}>
              전체 순례 진행
            </h2>
            <Compass className="h-4 w-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold">
            {completedCount} / {totalUnits}장 ({percent}%)
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
            진행률은 P5 원장(`ProgressScheme`)에서 동적으로 산출됩니다.
          </p>
        </PilgrimCard>

        <PilgrimCard>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium" style={{ color: 'var(--muted)' }}>
              다음 책 완독 장비 예고
            </h2>
            <Sparkles className="h-4 w-4" style={{ color: 'var(--ochre)' }} aria-hidden="true" />
          </div>
          <p className="mt-2 text-base font-semibold">
            {nextBookReward ? nextBookReward.nameKo : '완독 인장 (66권 전체)'}
          </p>
          <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
            {nextBookReward ? nextBookReward.descriptionKo : '모든 책 완독 시 기념 인장이 부여됩니다.'}
          </p>
        </PilgrimCard>

        <PilgrimCard>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-medium" style={{ color: 'var(--muted)' }}>
              말씀 잔디 (Asia/Seoul)
            </h2>
            <Flame className="h-4 w-4" style={{ color: 'var(--ochre)' }} aria-hidden="true" />
          </div>
          <WordGrassGrid activities={grassActivities} todayEffectiveDate={todaySeoul} />
        </PilgrimCard>
      </div>
    </div>
  );
}
