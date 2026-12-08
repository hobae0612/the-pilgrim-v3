export function calculateProgressRatio(completedCount: number, totalUnits: number): number {
  if (!Number.isFinite(completedCount) || !Number.isFinite(totalUnits) || totalUnits <= 0) {
    return 0;
  }
  const raw = completedCount / totalUnits;
  return Math.min(1, Math.max(0, raw));
}

export function calculatePercentage(completedCount: number, totalUnits: number): number {
  const ratio = calculateProgressRatio(completedCount, totalUnits);
  return Math.round(ratio * 1000) / 10;
}

export function isBookCompleted(completedInBook: number, totalChaptersInBook: number): boolean {
  return totalChaptersInBook > 0 && completedInBook >= totalChaptersInBook;
}
