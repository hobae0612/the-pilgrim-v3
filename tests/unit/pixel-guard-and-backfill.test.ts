import { PROTESTANT_66_PROGRESS_SCHEME_V1 } from '@pilgrim/config';
import { evaluateComebackState } from '@pilgrim/game-core';
import { describe, expect, it } from 'vitest';
import { shouldPausePixelScene } from '../../apps/web/src/lib/pixel-guard.ts';

describe('P6 pixelcore 4-way auto-pause guard & §19A comeback boundary', () => {
  it('pauses pixel scene whenever any of the 4 safety conditions is active', () => {
    expect(
      shouldPausePixelScene({
        prefersReducedMotion: false,
        calmMotion: false,
        isDocumentHidden: false,
        isInViewport: true,
      }),
    ).toBe(false);

    expect(
      shouldPausePixelScene({
        prefersReducedMotion: true,
        calmMotion: false,
        isDocumentHidden: false,
        isInViewport: true,
      }),
    ).toBe(true);

    expect(
      shouldPausePixelScene({
        prefersReducedMotion: false,
        calmMotion: true,
        isDocumentHidden: false,
        isInViewport: true,
      }),
    ).toBe(true);

    expect(
      shouldPausePixelScene({
        prefersReducedMotion: false,
        calmMotion: false,
        isDocumentHidden: true,
        isInViewport: true,
      }),
    ).toBe(true);

    expect(
      shouldPausePixelScene({
        prefersReducedMotion: false,
        calmMotion: false,
        isDocumentHidden: false,
        isInViewport: false,
      }),
    ).toBe(true);
  });

  it('triggers comeback UX strictly at >= 7 days inactivity without negative scoring', () => {
    expect(evaluateComebackState('2026-12-02', '2026-12-08').isReturningPilgrim).toBe(false);
    expect(evaluateComebackState('2026-12-01', '2026-12-08').isReturningPilgrim).toBe(true);
    expect(PROTESTANT_66_PROGRESS_SCHEME_V1.totalUnits).toBe(1189);
  });
});
