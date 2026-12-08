import {
  ITEM_CATALOG_V1,
  PILGRIMAGE_STAGES_V1,
  PROTESTANT_66_PROGRESS_SCHEME_V1,
} from '@pilgrim/config';
import {
  buildRewardGrantKey,
  calculatePercentage,
  calculateProgressRatio,
  daysBetweenEffectiveDates,
  evaluateComebackState,
  formatEffectiveDateSeoul,
  isBookCompleted,
  resolveBookCompletionItem,
  resolvePilgrimMapPosition,
  resolveUpgradeTier,
} from '@pilgrim/game-core';
import { describe, expect, it } from 'vitest';

describe('game-core progress & 12-stage map position', () => {
  it('guards division by zero and clamps ratios cleanly', () => {
    expect(calculateProgressRatio(5, 0)).toBe(0);
    expect(calculateProgressRatio(-3, 100)).toBe(0);
    expect(calculateProgressRatio(150, 100)).toBe(1);
    expect(calculatePercentage(1, 2)).toBe(50);
    expect(isBookCompleted(50, 50)).toBe(true);
    expect(isBookCompleted(49, 50)).toBe(false);
  });

  it('maps 0%, 50%, and 100% progress deterministically across 12 stages', () => {
    expect(PILGRIMAGE_STAGES_V1).toHaveLength(12);

    const start = resolvePilgrimMapPosition(0, 1189);
    expect(start.currentStage.id).toBe('CITY_GATE');
    expect(start.point).toEqual({ x: 48, y: 242 });

    const mid = resolvePilgrimMapPosition(600, 1189);
    expect(mid.currentStage.id).toBe('VALLEY_OF_HUMILITY');

    const end = resolvePilgrimMapPosition(1189, 1189);
    expect(end.currentStage.id).toBe('CELESTIAL_GATE');
    expect(end.point).toEqual({ x: 836, y: 92 });

    expect(Object.keys(PROTESTANT_66_PROGRESS_SCHEME_V1.chapterCountsByBook)).toHaveLength(66);
    expect(PROTESTANT_66_PROGRESS_SCHEME_V1.totalUnits).toBe(1189);
  });
});

describe('game-core D-04 rewards & comeback evaluation', () => {
  it('provides 14 confirmed items across 4 slots and resolves upgrade tiers 1..5', () => {
    expect(ITEM_CATALOG_V1).toHaveLength(14);
    expect(resolveBookCompletionItem('EXO')?.id).toBe('MOSES_STAFF');
    expect(resolveBookCompletionItem('PHM')).toBeNull();

    expect(resolveUpgradeTier(1).variant).toBe('BASE');
    expect(resolveUpgradeTier(2).variant).toBe('TRIMMED');
    expect(resolveUpgradeTier(3).variant).toBe('GLOW_ACCENT');
    expect(resolveUpgradeTier(5).variant).toBe('HERITAGE');
    expect(resolveUpgradeTier(10).variant).toBe('DAWN_CROWN');

    expect(buildRewardGrantKey('pilg-1', 'EXO', 'MOSES_STAFF')).toBe('pilg-1_EXO_MOSES_STAFF');
  });

  it('evaluates Asia/Seoul effective dates and 7-day comeback state without judgment', () => {
    const seoulDate = formatEffectiveDateSeoul(new Date('2026-12-08T15:30:00.000Z'));
    expect(seoulDate).toBe('2026-12-09');
    expect(daysBetweenEffectiveDates('2026-12-01', '2026-12-08')).toBe(7);

    expect(evaluateComebackState('2026-12-02', '2026-12-08').isReturningPilgrim).toBe(false);
    expect(evaluateComebackState('2026-12-01', '2026-12-08').isReturningPilgrim).toBe(true);
    expect(evaluateComebackState(null, '2026-12-08').isReturningPilgrim).toBe(false);
  });
});
