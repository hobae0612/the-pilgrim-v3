import { KRV1961_RIGHTS_MATRIX } from '@pilgrim/config';
import { calculatePercentage } from '@pilgrim/game-core';

export type ShareCardTemplate = 'MAP' | 'GRASS' | 'RPG' | 'MINIMAL';

export interface ShareCardBuildInput {
  template: ShareCardTemplate;
  completedChapters: number;
  totalChapters: number;
  roundNumber: number;
  streakDays: number;
  currentStageKo: string;
  showProgress?: boolean | undefined;
  showRound?: boolean | undefined;
  showStreak?: boolean | undefined;
  includeNickname?: boolean | undefined;
  nickname?: string | undefined;
  includeChurch?: boolean | undefined;
  churchName?: string | undefined;
  quoteText?: string | undefined;
  quoteShareAllowed?: boolean | undefined;
  generatedDateIso: string;
}

export interface ShareCardBuildOutput {
  svg: string;
  filename: string;
  quoteBlockedByLicense: boolean;
  includesNickname: boolean;
  includesChurch: boolean;
}

function escapeXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildSafeShareFilename(generatedDateIso: string): string {
  const safeDate = /^(\d{4}-\d{2}-\d{2})/.exec(generatedDateIso)?.[1] ?? '2026-12-08';
  return `the-pilgrim-share-${safeDate}.svg`;
}

const TEMPLATE_ACCENTS: Record<
  ShareCardTemplate,
  { bg: string; panel: string; accent: string; title: string }
> = {
  MAP: { bg: '#f5f1e8', panel: '#ebe3d3', accent: '#3a6b4c', title: '순례 지도 기록' },
  GRASS: { bg: '#f1f5ee', panel: '#e1eadb', accent: '#2f6a44', title: '말씀 잔디 발걸음' },
  RPG: { bg: '#202634', panel: '#2b3346', accent: '#d6a449', title: '여정의 순례자' },
  MINIMAL: { bg: '#faf8f4', panel: '#f0ece3', accent: '#4a463f', title: 'THE PILGRIM' },
};

/**
 * §21.1 로컬 SVG 순례 공유카드 생성기:
 * - `includeNickname`, `includeChurch`는 기본 OFF.
 * - `quoteShareAllowed === false`일 때 성경 본문 인용을 차단하고 진행률 전용 카드로만 생성한다.
 * - SVG 메타데이터 및 파일명에 `userId`, `churchId`, 토큰 등 민감 식별자를 넣지 않는다.
 */
export function buildPilgrimageShareCardSvg(input: ShareCardBuildInput): ShareCardBuildOutput {
  const palette = TEMPLATE_ACCENTS[input.template];
  const isDark = input.template === 'RPG';
  const textColor = isDark ? '#f5f1e8' : '#24211c';
  const mutedColor = isDark ? '#c3cad9' : '#6b655c';

  const includeNickname = input.includeNickname === true && Boolean(input.nickname?.trim());
  const includeChurch = input.includeChurch === true && Boolean(input.churchName?.trim());
  const showProgress = input.showProgress !== false;
  const showRound = input.showRound !== false;
  const showStreak = input.showStreak !== false;

  const quoteAllowed = input.quoteShareAllowed ?? KRV1961_RIGHTS_MATRIX.quoteShareAllowed;
  const requestedQuote = input.quoteText?.trim() ?? '';
  const quoteBlockedByLicense = requestedQuote.length > 0 && !quoteAllowed;
  const renderedQuote = quoteAllowed && requestedQuote.length > 0 ? requestedQuote : null;

  const percent = calculatePercentage(input.completedChapters, input.totalChapters);
  const safeStage = escapeXml(input.currentStageKo);
  const safeNickname = includeNickname && input.nickname ? escapeXml(input.nickname.trim()) : null;
  const safeChurch =
    includeChurch && input.churchName ? escapeXml(input.churchName.trim()) : null;
  const safeDate = /^(\d{4}-\d{2}-\d{2})/.exec(input.generatedDateIso)?.[1] ?? '2026-12-08';

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360" role="img" aria-label="THE PILGRIM 순례 공유카드">`,
    `<rect width="640" height="360" rx="20" fill="${palette.bg}" />`,
    `<rect x="24" y="24" width="592" height="312" rx="16" fill="${palette.panel}" />`,
    `<text x="48" y="64" font-family="sans-serif" font-size="13" font-weight="700" fill="${palette.accent}">${escapeXml(palette.title)} · ${escapeXml(safeDate)}</text>`,
    `<text x="48" y="102" font-family="sans-serif" font-size="24" font-weight="700" fill="${textColor}">${safeStage}</text>`,
  ];

  let nextY = 148;
  if (showProgress) {
    lines.push(
      `<text x="48" y="${nextY}" font-family="sans-serif" font-size="18" font-weight="600" fill="${textColor}">통독 진행률 ${input.completedChapters} / ${input.totalChapters}장 (${percent}%)</text>`,
    );
    nextY += 34;
  }
  if (showRound || showStreak) {
    const parts: string[] = [];
    if (showRound) {
      parts.push(`${input.roundNumber}회차 순례`);
    }
    if (showStreak) {
      parts.push(`활동 발걸음 ${input.streakDays}일`);
    }
    lines.push(
      `<text x="48" y="${nextY}" font-family="sans-serif" font-size="15" fill="${mutedColor}">${escapeXml(parts.join(' · '))}</text>`,
    );
    nextY += 32;
  }

  if (safeNickname || safeChurch) {
    const identityLine = [safeNickname ? `순례자 ${safeNickname}` : null, safeChurch]
      .filter(Boolean)
      .join(' · ');
    lines.push(
      `<text x="48" y="${nextY}" font-family="sans-serif" font-size="14" fill="${palette.accent}">${identityLine}</text>`,
    );
    nextY += 30;
  }

  if (renderedQuote) {
    lines.push(
      `<text x="48" y="${nextY}" font-family="serif" font-size="14" fill="${textColor}">“${escapeXml(renderedQuote)}”</text>`,
    );
  }

  lines.push(
    `<text x="48" y="308" font-family="sans-serif" font-size="12" fill="${mutedColor}">THE PILGRIM · 말씀을 따라 걷는 성경 통독 (개인 기록 로컬 생성 카드)</text>`,
    `</svg>`,
  );

  return {
    svg: lines.join('\n'),
    filename: buildSafeShareFilename(input.generatedDateIso),
    quoteBlockedByLicense,
    includesNickname: Boolean(safeNickname),
    includesChurch: Boolean(safeChurch),
  };
}
