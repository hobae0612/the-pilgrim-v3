import { KRV1961_RIGHTS_MATRIX } from '@pilgrim/config';
import { formatEffectiveDateSeoul } from '@pilgrim/game-core';
import { PilgrimButton, PilgrimCard, StatusBadge } from '@pilgrim/ui';
import { Download, Share2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { type ShareCardTemplate, buildPilgrimageShareCardSvg } from '../lib/share-card.ts';

interface ShareCardStudioProps {
  completedChapters: number;
  totalChapters: number;
  roundNumber: number;
  streakDays: number;
  currentStageKo: string;
}

const TEMPLATES: ReadonlyArray<{ id: ShareCardTemplate; label: string }> = [
  { id: 'MAP', label: '순례지도형' },
  { id: 'GRASS', label: '잔디형' },
  { id: 'RPG', label: 'RPG형' },
  { id: 'MINIMAL', label: '미니멀형' },
];

export function ShareCardStudio({
  completedChapters,
  totalChapters,
  roundNumber,
  streakDays,
  currentStageKo,
}: ShareCardStudioProps) {
  const [template, setTemplate] = useState<ShareCardTemplate>('MAP');
  const [showProgress, setShowProgress] = useState(true);
  const [showRound, setShowRound] = useState(true);
  const [showStreak, setShowStreak] = useState(true);
  // §21.1 닉네임·소속 교회는 기본 OFF
  const [includeNickname, setIncludeNickname] = useState(false);
  const [nickname, setNickname] = useState('');
  const [includeChurch, setIncludeChurch] = useState(false);
  const [churchName, setChurchName] = useState('');

  const todayIso = formatEffectiveDateSeoul(new Date());

  const output = useMemo(
    () =>
      buildPilgrimageShareCardSvg({
        template,
        completedChapters,
        totalChapters,
        roundNumber,
        streakDays,
        currentStageKo,
        showProgress,
        showRound,
        showStreak,
        includeNickname,
        nickname,
        includeChurch,
        churchName,
        quoteShareAllowed: KRV1961_RIGHTS_MATRIX.quoteShareAllowed,
        generatedDateIso: todayIso,
      }),
    [
      template,
      completedChapters,
      totalChapters,
      roundNumber,
      streakDays,
      currentStageKo,
      showProgress,
      showRound,
      showStreak,
      includeNickname,
      nickname,
      includeChurch,
      churchName,
      todayIso,
    ],
  );

  const handleDownload = () => {
    const blob = new Blob([output.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = output.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <PilgrimCard>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Share2 className="h-4 w-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <h2 className="text-base font-semibold">순례 공유카드 생성 (로컬 전용 · §21.1)</h2>
        </div>
        <StatusBadge label="닉네임·교회 기본 OFF · 진행률 전용" tone="neutral" />
      </div>

      <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
        명시적으로 저장/공유를 누르기 전까지 외부로 전송되지 않으며, 현재 `quoteShareAllowed={String(KRV1961_RIGHTS_MATRIX.quoteShareAllowed)}` 정책에 따라 본문 성구 인용은 포함되지 않습니다.
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {TEMPLATES.map((t) => (
          <PilgrimButton
            key={t.id}
            variant={template === t.id ? 'primary' : 'secondary'}
            onClick={() => setTemplate(t.id)}
          >
            {t.label}
          </PilgrimButton>
        ))}
      </div>

      <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={showProgress}
            onChange={(e) => setShowProgress(e.target.checked)}
          />
          <span>책·전체 진행률 표시</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={showRound}
            onChange={(e) => setShowRound(e.target.checked)}
          />
          <span>순례 회차 표시</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={showStreak}
            onChange={(e) => setShowStreak(e.target.checked)}
          />
          <span>활동 발걸음 수 표시</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeNickname}
            onChange={(e) => setIncludeNickname(e.target.checked)}
          />
          <span>닉네임 표시 (기본 꺼짐)</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeChurch}
            onChange={(e) => setIncludeChurch(e.target.checked)}
          />
          <span>소속 교회 표시 (기본 꺼짐)</span>
        </label>
      </div>

      {includeNickname || includeChurch ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {includeNickname ? (
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="표시할 닉네임"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
            />
          ) : null}
          {includeChurch ? (
            <input
              type="text"
              value={churchName}
              onChange={(e) => setChurchName(e.target.value)}
              placeholder="표시할 교회명"
              className="rounded-lg border px-3 py-1.5 text-xs"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
            />
          ) : null}
        </div>
      ) : null}

      <div
        className="mt-4 overflow-hidden rounded-xl border p-3"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
      >
        <div
          className="mx-auto max-w-xl [&>svg]:h-auto [&>svg]:w-full"
          dangerouslySetInnerHTML={{ __html: output.svg }}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs" style={{ color: 'var(--muted)' }}>
          저장 파일명: <code>{output.filename}</code> (식별자 미포함)
        </span>
        <PilgrimButton onClick={handleDownload}>
          <Download className="h-4 w-4" aria-hidden="true" />
          공유카드 SVG 로컬 저장
        </PilgrimButton>
      </div>
    </PilgrimCard>
  );
}
