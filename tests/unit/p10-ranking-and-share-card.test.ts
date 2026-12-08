import {
  calculateSeasonChurchScore,
  evaluateChurchChangeCooldown,
  evaluateContributionTrust,
  resolvePilgrimageMilestone,
} from '@pilgrim/game-core';
import { describe, expect, it } from 'vitest';
import { buildPilgrimageShareCardSvg } from '../../apps/web/src/lib/share-card.ts';

describe('P10 Ranking Formula, Trust/Cooldown Guards, Milestones & Share Card', () => {
  it('computes exact 0.4P + 0.3R + 0.2C + 0.1G score and hides groups below 5 active participants', () => {
    const hidden = calculateSeasonChurchScore({
      activeEligibleParticipants: 4,
      seasonEligibleParticipants: 5,
      totalEligibleUnits: 20,
      activeParticipantDays: 12,
      possibleParticipantDays: 450,
    });
    expect(hidden.visibilityStatus).toBe('HIDDEN_SMALL_GROUP');
    expect(hidden.score).toBe(0);

    const zeroDenom = calculateSeasonChurchScore({
      activeEligibleParticipants: 5,
      seasonEligibleParticipants: 0,
      totalEligibleUnits: 20,
      activeParticipantDays: 10,
      possibleParticipantDays: 0,
    });
    expect(zeroDenom.visibilityStatus).toBe('HIDDEN_SMALL_GROUP');

    // 5 active / 10 enrolled (P=0.5), 30 units / 10 days = 3/day / 3 target (R=1.0),
    // 10 / 100 possible days (C=0.1), 30 / (10*30=300) goal (G=0.1)
    // score = round(1000 * (0.4*0.5 + 0.3*1.0 + 0.2*0.1 + 0.1*0.1)) = round(1000 * 0.53) = 530
    const publicScore = calculateSeasonChurchScore({
      activeEligibleParticipants: 5,
      seasonEligibleParticipants: 10,
      totalEligibleUnits: 30,
      activeParticipantDays: 10,
      possibleParticipantDays: 100,
    });
    expect(publicScore.visibilityStatus).toBe('PUBLIC');
    expect(publicScore.score).toBe(530);
    expect(publicScore.formulaVersion).toBe('RANKING_V1');
  });

  it('enforces 30-day church change cooldown, contribution trust holds, and multi-round milestones', () => {
    const blocked = evaluateChurchChangeCooldown(
      '2026-11-10T00:00:00.000Z',
      '2026-12-08T00:00:00.000Z', // 28 days later
      30,
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.remainingDays).toBe(2);

    const allowed = evaluateChurchChangeCooldown(
      '2026-11-01T00:00:00.000Z',
      '2026-12-08T00:00:00.000Z', // 37 days later
      30,
    );
    expect(allowed.allowed).toBe(true);
    expect(allowed.remainingDays).toBe(0);

    expect(
      evaluateContributionTrust({ activeSeconds: 20, dailyUnitsAlreadyAccepted: 2 }).status,
    ).toBe('ELIGIBLE');
    expect(
      evaluateContributionTrust({ activeSeconds: 20, dailyUnitsAlreadyAccepted: 5 }),
    ).toEqual({ status: 'HELD', holdReason: 'DAILY_RANKING_CAP_REACHED' });
    expect(
      evaluateContributionTrust({ activeSeconds: 7, dailyUnitsAlreadyAccepted: 3 }),
    ).toEqual({ status: 'HELD', holdReason: 'RAPID_COMPLETION_BURST' });

    expect(resolvePilgrimageMilestone(0)).toBeNull();
    expect(resolvePilgrimageMilestone(1)?.id).toBe('ROUND_1_PILGRIM');
    expect(resolvePilgrimageMilestone(3)?.id).toBe('ROUND_3_STEADFAST');
    expect(resolvePilgrimageMilestone(5)?.id).toBe('ROUND_5_MORNING_STAR');
    expect(resolvePilgrimageMilestone(10)?.id).toBe('ROUND_10_ETERNAL_DAWN');
  });

  it('builds 4 Share Card SVG templates with privacy defaults (nickname/church OFF), XSS escaping & quoteShareAllowed block', () => {
    const defaultCard = buildPilgrimageShareCardSvg({
      template: 'MAP',
      completedChapters: 12,
      totalChapters: 1189,
      roundNumber: 1,
      streakDays: 4,
      currentStageKo: '좁은 문',
      nickname: '비공개닉네임',
      churchName: '비공개교회',
      quoteText: '태초에 하나님이',
      quoteShareAllowed: false,
      generatedDateIso: '2026-12-08T10:00:00.000Z',
    });

    expect(defaultCard.filename).toBe('the-pilgrim-share-2026-12-08.svg');
    expect(defaultCard.includesNickname).toBe(false);
    expect(defaultCard.includesChurch).toBe(false);
    expect(defaultCard.quoteBlockedByLicense).toBe(true);
    expect(defaultCard.svg).not.toContain('비공개닉네임');
    expect(defaultCard.svg).not.toContain('비공개교회');
    expect(defaultCard.svg).not.toContain('태초에 하나님이');
    expect(defaultCard.svg).toContain('통독 진행률 12 / 1189장');

    const optedInDarkCard = buildPilgrimageShareCardSvg({
      template: 'RPG',
      completedChapters: 1189,
      totalChapters: 1189,
      roundNumber: 2,
      streakDays: 90,
      currentStageKo: '천성 문<script>alert(1)</script>',
      includeNickname: true,
      nickname: '요한<img src=x>',
      includeChurch: true,
      churchName: '새벽문교회',
      quoteShareAllowed: true,
      quoteText: '인용허용시문구',
      generatedDateIso: '2026-12-08',
    });

    expect(optedInDarkCard.includesNickname).toBe(true);
    expect(optedInDarkCard.includesChurch).toBe(true);
    expect(optedInDarkCard.quoteBlockedByLicense).toBe(false);
    expect(optedInDarkCard.svg).not.toContain('<script>');
    expect(optedInDarkCard.svg).toContain('&lt;script&gt;');
    expect(optedInDarkCard.svg).toContain('요한&lt;img src=x&gt;');
    expect(optedInDarkCard.svg).toContain('인용허용시문구');

    for (const template of ['GRASS', 'MINIMAL'] as const) {
      const card = buildPilgrimageShareCardSvg({
        template,
        completedChapters: 5,
        totalChapters: 1189,
        roundNumber: 1,
        streakDays: 2,
        currentStageKo: '멸망의 성',
        generatedDateIso: '2026-12-08',
      });
      expect(card.svg).toContain('<svg');
    }
  });
});
