import { DEFAULT_RANKING_CONFIG, type RankingConfig } from '@pilgrim/config';
import type { RankingVisibilityStatus } from '@pilgrim/types';

export interface ChurchScoreCalculationInput {
  activeEligibleParticipants: number;
  seasonEligibleParticipants: number;
  totalEligibleUnits: number;
  activeParticipantDays: number;
  possibleParticipantDays: number;
  config?: RankingConfig | undefined;
}

export interface ChurchScoreCalculationResult {
  score: number;
  visibilityStatus: RankingVisibilityStatus;
  components: {
    P: number;
    R: number;
    C: number;
    G: number;
  };
  formulaVersion: string;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

/**
 * §20.3 시즌 점수 기본식:
 * score = round(1000 * (0.4*P + 0.3*R + 0.2*C + 0.1*G))
 * - 분모가 0이거나 활성 참여자가 최소 인원(기본 5명) 미만이면 비공개(`HIDDEN_SMALL_GROUP`) 처리한다.
 */
export function calculateSeasonChurchScore(
  input: ChurchScoreCalculationInput,
): ChurchScoreCalculationResult {
  const cfg = input.config ?? DEFAULT_RANKING_CONFIG;

  if (
    input.seasonEligibleParticipants <= 0 ||
    input.possibleParticipantDays <= 0 ||
    input.activeEligibleParticipants < cfg.minParticipantsForPublicVisibility
  ) {
    return {
      score: 0,
      visibilityStatus: 'HIDDEN_SMALL_GROUP',
      components: { P: 0, R: 0, C: 0, G: 0 },
      formulaVersion: cfg.formulaVersion,
    };
  }

  const P = clamp01(input.activeEligibleParticipants / input.seasonEligibleParticipants);
  const dailyAvgChapters = input.totalEligibleUnits / Math.max(1, input.activeParticipantDays);
  const R = clamp01(dailyAvgChapters / Math.max(1, cfg.targetDailyChaptersPerParticipant));
  const C = clamp01(input.activeParticipantDays / input.possibleParticipantDays);
  const seasonGoalTotal = input.seasonEligibleParticipants * cfg.seasonGoalUnitsPerParticipant;
  const G = clamp01(input.totalEligibleUnits / Math.max(1, seasonGoalTotal));

  const weighted =
    cfg.weights.participation * P +
    cfg.weights.readingVolume * R +
    cfg.weights.consistency * C +
    cfg.weights.goalAchievement * G;

  return {
    score: Math.round(1000 * weighted),
    visibilityStatus: 'PUBLIC',
    components: { P, R, C, G },
    formulaVersion: cfg.formulaVersion,
  };
}

export interface ChurchChangeCooldownResult {
  allowed: boolean;
  nextAllowedChangeAt: string | null;
  remainingDays: number;
}

export function evaluateChurchChangeCooldown(
  lastChangedAtIso: string | null,
  nowIso: string,
  cooldownDays = DEFAULT_RANKING_CONFIG.churchChangeCooldownDays,
): ChurchChangeCooldownResult {
  if (!lastChangedAtIso) {
    return { allowed: true, nextAllowedChangeAt: null, remainingDays: 0 };
  }
  const lastMs = Date.parse(lastChangedAtIso);
  const nowMs = Date.parse(nowIso);
  const cooldownMs = cooldownDays * 86_400_000;
  const unlockMs = lastMs + cooldownMs;
  if (nowMs >= unlockMs) {
    return { allowed: true, nextAllowedChangeAt: null, remainingDays: 0 };
  }
  const remainingDays = Math.max(1, Math.ceil((unlockMs - nowMs) / 86_400_000));
  return {
    allowed: false,
    nextAllowedChangeAt: new Date(unlockMs).toISOString(),
    remainingDays,
  };
}

export interface ContributionTrustResult {
  status: 'ELIGIBLE' | 'HELD';
  holdReason?: string | undefined;
}

/**
 * §20.4 남용 방지(개인 기록은 유지하고 랭킹 기여만 보류):
 * - 일일 상한 초과 또는 비정상 초고속 반복 완료 시 랭킹 기여를 보류(`HELD`)한다.
 */
export function evaluateContributionTrust(input: {
  activeSeconds: number;
  dailyUnitsAlreadyAccepted: number;
  originatedOffline?: boolean | undefined;
  config?: RankingConfig | undefined;
}): ContributionTrustResult {
  const cfg = input.config ?? DEFAULT_RANKING_CONFIG;

  if (input.originatedOffline) {
    return {
      status: 'HELD',
      holdReason: 'OFFLINE_EVIDENCE_REVIEW',
    };
  }
  if (input.dailyUnitsAlreadyAccepted >= cfg.dailyUnitCapPerUser) {
    return {
      status: 'HELD',
      holdReason: 'DAILY_RANKING_CAP_REACHED',
    };
  }
  if (input.activeSeconds < 10 && input.dailyUnitsAlreadyAccepted >= 3) {
    return {
      status: 'HELD',
      holdReason: 'RAPID_COMPLETION_BURST',
    };
  }

  return { status: 'ELIGIBLE' };
}
