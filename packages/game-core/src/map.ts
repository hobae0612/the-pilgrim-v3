import { PILGRIMAGE_STAGES_V1 } from '@pilgrim/config';
import type { PilgrimageStageConfig } from '@pilgrim/types';
import { calculateProgressRatio } from './progress.ts';

export interface PilgrimMapPosition {
  ratio: number;
  currentStage: PilgrimageStageConfig;
  point: { x: number; y: number };
}

export function resolvePilgrimMapPosition(
  completedCount: number,
  totalUnits: number,
  stages: readonly PilgrimageStageConfig[] = PILGRIMAGE_STAGES_V1,
): PilgrimMapPosition {
  const firstStage = stages[0];
  if (!firstStage) {
    throw new Error('PILGRIMAGE_STAGES_EMPTY');
  }
  const lastStage = stages[stages.length - 1] ?? firstStage;
  const ratio = calculateProgressRatio(completedCount, totalUnits);

  const stageIdx = stages.findIndex(
    (stage, idx) =>
      ratio >= stage.minRatio &&
      (ratio < stage.maxRatio || (idx === stages.length - 1 && ratio <= stage.maxRatio)),
  );
  const resolvedIdx = stageIdx >= 0 ? stageIdx : ratio >= 1 ? stages.length - 1 : 0;
  const currentStage = stages[resolvedIdx] ?? lastStage;
  const nextStage = stages[resolvedIdx + 1] ?? currentStage;

  const span = Math.max(0.0001, currentStage.maxRatio - currentStage.minRatio);
  const localT = Math.min(1, Math.max(0, (ratio - currentStage.minRatio) / span));

  const x = Math.round(
    currentStage.mapAnchor.x + (nextStage.mapAnchor.x - currentStage.mapAnchor.x) * localT,
  );
  const y = Math.round(
    currentStage.mapAnchor.y + (nextStage.mapAnchor.y - currentStage.mapAnchor.y) * localT,
  );

  return {
    ratio,
    currentStage,
    point: { x, y },
  };
}
