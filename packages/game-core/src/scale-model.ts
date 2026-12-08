export const ARCHIVE_MONTHLY_WRITE_THRESHOLD = 30_000_000;
export const POSTGRES_MONTHLY_WRITE_THRESHOLD = 100_000_000;
export const POSTGRES_PEAK_RPS_THRESHOLD = 150;

export interface ScaleWorkloadInput {
  dau: number;
  avgChaptersPerDay: number;
  writesPerCompletion?: number | undefined;
  highlightMutationsPerDau?: number | undefined;
  positionFlushesPerDau?: number | undefined;
  sessionReadsPerDau?: number | undefined;
  workerReadsPerDay?: number | undefined;
  adminReadsPerDay?: number | undefined;
  peakConcurrencyFactor?: number | undefined;
}

export interface ScaleWorkloadEstimate {
  dau: number;
  dailyWrites: number;
  dailyReads: number;
  monthlyWrites: number;
  monthlyReads: number;
  peakRpsEstimate: number;
  shouldEvaluateArchive: boolean;
  shouldEvaluatePostgresMigration: boolean;
  migrationTriggerReasons: string[];
  disclaimer: string;
}

/**
 * §25.2 / §27.1 운영 부하·DB 확장 판단 계수 추정기:
 * 단순 가입자 수가 아니라 실측 DAU·읽기/쓰기량·peak RPS 증거를 기준으로
 * Archive 분리 및 부분/전체 PostgreSQL 전환 검토 필요성을 판단한다.
 */
export function estimateScaleWorkload(input: ScaleWorkloadInput): ScaleWorkloadEstimate {
  const dau = Math.max(0, Math.round(input.dau));
  const avgChapters = Math.max(0, input.avgChaptersPerDay);
  const writesPerCompletion = input.writesPerCompletion ?? 6;
  const highlightMutationsPerDau = input.highlightMutationsPerDau ?? 0.5;
  const positionFlushesPerDau = input.positionFlushesPerDau ?? 2;
  const sessionReadsPerDau = input.sessionReadsPerDau ?? 8;
  const workerReadsPerDay = input.workerReadsPerDay ?? 500;
  const adminReadsPerDay = input.adminReadsPerDay ?? 200;
  const peakConcurrencyFactor = input.peakConcurrencyFactor ?? 5;

  const dailyWrites = Math.round(
    dau * (avgChapters * writesPerCompletion + highlightMutationsPerDau + positionFlushesPerDau),
  );
  const dailyReads = Math.round(dau * sessionReadsPerDau + workerReadsPerDay + adminReadsPerDay);
  const monthlyWrites = dailyWrites * 30;
  const monthlyReads = dailyReads * 30;
  const peakRpsEstimate =
    Math.round((((dailyWrites + dailyReads) / 86_400) * peakConcurrencyFactor) * 100) / 100;

  const migrationTriggerReasons: string[] = [];
  const shouldEvaluateArchive = monthlyWrites >= ARCHIVE_MONTHLY_WRITE_THRESHOLD;
  if (shouldEvaluateArchive) {
    migrationTriggerReasons.push(
      `월간 쓰기 추정량(${monthlyWrites.toLocaleString('en-US')})이 Archive 분리 기준(${ARCHIVE_MONTHLY_WRITE_THRESHOLD.toLocaleString('en-US')})에 도달했습니다.`,
    );
  }
  if (peakRpsEstimate >= POSTGRES_PEAK_RPS_THRESHOLD) {
    migrationTriggerReasons.push(
      `추정 peak RPS(${peakRpsEstimate})가 전환 검토 기준(${POSTGRES_PEAK_RPS_THRESHOLD}) 이상입니다.`,
    );
  }
  if (monthlyWrites >= POSTGRES_MONTHLY_WRITE_THRESHOLD) {
    migrationTriggerReasons.push(
      `월간 쓰기 추정량(${monthlyWrites.toLocaleString('en-US')})이 부분/전체 PostgreSQL 전환 검토 기준(${POSTGRES_MONTHLY_WRITE_THRESHOLD.toLocaleString('en-US')}) 이상입니다.`,
    );
  }

  return {
    dau,
    dailyWrites,
    dailyReads,
    monthlyWrites,
    monthlyReads,
    peakRpsEstimate,
    shouldEvaluateArchive,
    shouldEvaluatePostgresMigration:
      peakRpsEstimate >= POSTGRES_PEAK_RPS_THRESHOLD ||
      monthlyWrites >= POSTGRES_MONTHLY_WRITE_THRESHOLD,
    migrationTriggerReasons,
    disclaimer: '구조 검토용 추정 계수이며 실제 청구 견적이 아닙니다. 부하 시험 실측값으로 갱신하세요.',
  };
}
