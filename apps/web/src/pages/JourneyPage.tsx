import { PROTESTANT_66_BOOKS } from '@pilgrim/bible-core';
import {
  PILGRIMAGE_STAGES_V1,
  PROTESTANT_66_CHAPTER_COUNTS,
  PROTESTANT_66_PROGRESS_SCHEME_V1,
} from '@pilgrim/config';
import {
  calculatePercentage,
  resolvePilgrimMapPosition,
  resolvePilgrimageMilestone,
} from '@pilgrim/game-core';
import { PilgrimButton, PilgrimCard, StatusBadge } from '@pilgrim/ui';
import { useMemo, useState } from 'react';
import { CommunityRankingPanel } from '../components/CommunityRankingPanel.tsx';
import { ShareCardStudio } from '../components/ShareCardStudio.tsx';
import { JourneyMapVisual } from '../components/pixel/JourneyMapVisual.tsx';
import { PixelSceneFrame } from '../components/pixel/PixelSceneFrame.tsx';
import { useAuthSessionStore } from '../stores/auth-session.ts';
import { useLocalBetaProgressStore } from '../stores/local-beta-progress.ts';

type JourneySubTab = 'map' | 'ranking' | 'share';

export function JourneyPage() {
  const [subTab, setSubTab] = useState<JourneySubTab>('map');
  const [testamentTab, setTestamentTab] = useState<'ALL' | 'OT' | 'NT'>('ALL');
  const completedKeys = useLocalBetaProgressStore((s) => s.completedKeys);
  const dailyCounts = useLocalBetaProgressStore((s) => s.dailyCounts);

  const authMode = useAuthSessionStore((s) => s.mode);
  const serverProgress = useAuthSessionStore((s) => s.serverProgress);
  const serverPilgrimages = useAuthSessionStore((s) => s.serverPilgrimages);
  const startNextPilgrimageLive = useAuthSessionStore((s) => s.startNextPilgrimageLive);
  const [nextRoundNotice, setNextRoundNotice] = useState<string | null>(null);

  const isLive = authMode === 'AUTHENTICATED' && serverProgress !== null;
  const totalUnits = isLive
    ? serverProgress.progress.totalUnits
    : PROTESTANT_66_PROGRESS_SCHEME_V1.totalUnits;
  const completedCount = isLive ? serverProgress.progress.completedCount : completedKeys.length;
  const position = resolvePilgrimMapPosition(completedCount, totalUnits, PILGRIMAGE_STAGES_V1);
  const completedRoundsCount = isLive
    ? (serverPilgrimages?.pilgrimages.filter((p) => p.status === 'COMPLETED').length ?? 0)
    : completedCount >= totalUnits
      ? 1
      : 0;
  const currentRoundNumber = isLive ? serverProgress.pilgrimage.number : 1;
  const milestone = resolvePilgrimageMilestone(completedRoundsCount);
  const streakDays = isLive
    ? serverProgress.recentActivities.length
    : Object.keys(dailyCounts).length;

  const visibleBooks = useMemo(() => {
    if (testamentTab === 'ALL') {
      return PROTESTANT_66_BOOKS;
    }
    return PROTESTANT_66_BOOKS.filter((b) => b.testament === testamentTab);
  }, [testamentTab]);

  return (
    <div className="space-y-4">
      <PilgrimCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold">천로역정 12거점 순례 지도</h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
              현재 위치: {position.currentStage.nameKo} ({completedCount} / {totalUnits}장 ·{' '}
              {calculatePercentage(completedCount, totalUnits)}%)
            </p>
          </div>
          <StatusBadge label="상징 여정 모티프 (1678)" tone="ochre" />
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <PilgrimButton
            variant={subTab === 'map' ? 'primary' : 'secondary'}
            onClick={() => setSubTab('map')}
          >
            순례 지도
          </PilgrimButton>
          <PilgrimButton
            variant={subTab === 'ranking' ? 'primary' : 'secondary'}
            onClick={() => setSubTab('ranking')}
          >
            공동 랭킹
          </PilgrimButton>
          <PilgrimButton
            variant={subTab === 'share' ? 'primary' : 'secondary'}
            onClick={() => setSubTab('share')}
          >
            공유카드
          </PilgrimButton>
          {milestone ? (
            <StatusBadge label={`기념 칭호: ${milestone.titleKo}`} tone="accent" />
          ) : null}
          {isLive && completedCount >= totalUnits ? (
            <PilgrimButton
              onClick={() => {
                void startNextPilgrimageLive().then((ok) => {
                  if (ok) {
                    setNextRoundNotice('새 순례 회차(다음 회독)가 시작되었습니다.');
                  }
                });
              }}
            >
              다음 회독 순례 시작 ({currentRoundNumber + 1}회독)
            </PilgrimButton>
          ) : null}
        </div>
        {nextRoundNotice ? (
          <p className="mt-2 text-xs" style={{ color: 'var(--accent)' }}>
            {nextRoundNotice}
          </p>
        ) : null}

        {subTab === 'map' ? (
          <>
            <div className="mt-4">
              <PixelSceneFrame title="JourneyMap">
                {({ paused }) => (
                  <JourneyMapVisual
                    stages={PILGRIMAGE_STAGES_V1}
                    pilgrimPoint={position.point}
                    currentStageId={position.currentStage.id}
                    paused={paused}
                  />
                )}
              </PixelSceneFrame>
            </div>

            <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
              안내: 이 지도는 존 버니언 『천로역정』(1678)의 상징적 모티프를 재해석한 여정 지도이며, 실제 성경 속 역사·지리 지도가 아닙니다.
            </p>
          </>
        ) : null}
      </PilgrimCard>

      {subTab === 'ranking' ? <CommunityRankingPanel /> : null}

      {subTab === 'share' ? (
        <ShareCardStudio
          completedChapters={completedCount}
          totalChapters={totalUnits}
          roundNumber={currentRoundNumber}
          streakDays={streakDays}
          currentStageKo={position.currentStage.nameKo}
        />
      ) : null}

      <PilgrimCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">66권 책별 진행률 ({PROTESTANT_66_BOOKS.length}권)</h2>
          <div className="flex gap-1">
            {(['ALL', 'OT', 'NT'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTestamentTab(tab)}
                className="pilgrim-focus-ring rounded-lg px-3 py-1 text-xs font-medium"
                style={{
                  backgroundColor: testamentTab === tab ? 'var(--soft)' : 'transparent',
                  color: testamentTab === tab ? 'var(--accent)' : 'var(--muted)',
                }}
              >
                {tab === 'ALL' ? '전체' : tab === 'OT' ? '구약 (39)' : '신약 (27)'}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {visibleBooks.map((book) => {
            const totalInBook = PROTESTANT_66_CHAPTER_COUNTS[book.bookId];
            const doneInBook = isLive
              ? (serverProgress.progress.perBookCounts[book.bookId] ?? 0)
              : completedKeys.filter((k) => k.startsWith(`${book.bookId}.`)).length;
            return (
              <div
                key={book.bookId}
                className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
              >
                <span className="font-medium">
                  {book.order}. {book.nameKo}
                </span>
                <span style={{ color: 'var(--muted)' }}>
                  {doneInBook} / {totalInBook}장
                </span>
              </div>
            );
          })}
        </div>
      </PilgrimCard>
    </div>
  );
}
