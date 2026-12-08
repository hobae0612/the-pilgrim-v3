import { DEFAULT_COMEBACK_CONFIG } from '@pilgrim/config';
import type { BetaKpiSummaryDto } from '@pilgrim/types';
import { daysBetweenEffectiveDates } from './comeback.ts';

export const DEFAULT_MIN_COHORT_SIZE = 10;
export const DEFAULT_RETURN_WINDOW_DAYS = 30;

export interface ComebackCohortRecord {
  activeDates: readonly string[];
}

export interface RetentionCohortRecord {
  signupEffectiveDate: string;
  activeDates: readonly string[];
}

export interface BetaCohortUserSnapshot {
  signupEffectiveDate: string;
  completedChapterCount: number;
  startedSecondPilgrimage: boolean;
  activeDates: readonly string[];
}

export interface ComebackCohortResult {
  inactiveCohortCount: number;
  returnedWithin30dCount: number;
  returnRate: number | null;
}

export interface RetentionCohortResult {
  eligibleCohortCount: number;
  activeOnTargetDayCount: number;
  retentionRate: number | null;
}

function uniqueSortedDates(dates: readonly string[]): string[] {
  return Array.from(new Set(dates)).sort((a, b) => a.localeCompare(b));
}

function roundRatio(numerator: number, denominator: number): number | null {
  if (denominator <= 0) {
    return null;
  }
  return Math.round((numerator / denominator) * 1000) / 1000;
}

/**
 * §19A / §29.1 핵심 지표:
 * `inactivityDays`(기본 7일) 이상 중단한 사용자 중 이후 `returnWindowDays`(기본 30일) 안에 다시 읽은 비율을 산출한다.
 */
export function evaluateComebackCohortReturn(
  records: readonly ComebackCohortRecord[],
  config?: {
    inactivityDays?: number | undefined;
    returnWindowDays?: number | undefined;
    asOfEffectiveDate?: string | undefined;
  },
): ComebackCohortResult {
  const inactivityDays = config?.inactivityDays ?? DEFAULT_COMEBACK_CONFIG.inactivityDaysThreshold;
  const returnWindowDays = config?.returnWindowDays ?? DEFAULT_RETURN_WINDOW_DAYS;
  const maxGapForReturn = inactivityDays + returnWindowDays;

  let inactiveCohortCount = 0;
  let returnedWithin30dCount = 0;

  for (const record of records) {
    const sorted = uniqueSortedDates(record.activeDates);
    if (sorted.length === 0) {
      continue;
    }

    let enteredInactive = false;
    let returnedInWindow = false;

    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const next = sorted[i];
      if (!prev || !next) {
        continue;
      }
      const gap = daysBetweenEffectiveDates(prev, next);
      if (gap >= inactivityDays) {
        enteredInactive = true;
        if (gap <= maxGapForReturn) {
          returnedInWindow = true;
          break;
        }
      }
    }

    if (!enteredInactive && config?.asOfEffectiveDate) {
      const last = sorted[sorted.length - 1];
      if (last && last <= config.asOfEffectiveDate) {
        const trailingGap = daysBetweenEffectiveDates(last, config.asOfEffectiveDate);
        if (trailingGap >= inactivityDays) {
          enteredInactive = true;
        }
      }
    }

    if (enteredInactive) {
      inactiveCohortCount += 1;
      if (returnedInWindow) {
        returnedWithin30dCount += 1;
      }
    }
  }

  return {
    inactiveCohortCount,
    returnedWithin30dCount,
    returnRate: roundRatio(returnedWithin30dCount, inactiveCohortCount),
  };
}

/**
 * §29.1 코호트 유지율(D7 / D30): 가입 후 정확히 `targetDay`일 경과한 날짜에 유효 읽기 활동이 있는 비율.
 */
export function evaluateRetentionCohort(
  records: readonly RetentionCohortRecord[],
  targetDay: 7 | 30,
  asOfEffectiveDate: string,
): RetentionCohortResult {
  let eligibleCohortCount = 0;
  let activeOnTargetDayCount = 0;

  for (const record of records) {
    if (record.signupEffectiveDate > asOfEffectiveDate) {
      continue;
    }
    const elapsedDays = daysBetweenEffectiveDates(record.signupEffectiveDate, asOfEffectiveDate);
    if (elapsedDays < targetDay) {
      continue;
    }

    eligibleCohortCount += 1;
    const hitTargetDay = record.activeDates.some(
      (date) =>
        date >= record.signupEffectiveDate &&
        daysBetweenEffectiveDates(record.signupEffectiveDate, date) === targetDay,
    );
    if (hitTargetDay) {
      activeOnTargetDayCount += 1;
    }
  }

  return {
    eligibleCohortCount,
    activeOnTargetDayCount,
    retentionRate: roundRatio(activeOnTargetDayCount, eligibleCohortCount),
  };
}

/**
 * §21.4 개인정보 최소화 1차 집계 KPI:
 * - 최소 집단 크기(`minCohortSize`, 기본 10명) 미만이면 소규모 집단 추정을 막기 위해 비율을 마스킹한다.
 * - `userId`, 교회 ID, 성구/책/장 식별자는 포함하지 않는다.
 */
export function evaluateBetaKpiSummary(input: {
  asOfEffectiveDate: string;
  consentedUsers: readonly BetaCohortUserSnapshot[];
  minCohortSize?: number | undefined;
}): BetaKpiSummaryDto {
  const minCohortSize = Math.max(1, input.minCohortSize ?? DEFAULT_MIN_COHORT_SIZE);
  const cohortSize = input.consentedUsers.length;
  const suppressed = cohortSize < minCohortSize;

  if (suppressed) {
    return {
      schemaVersion: 1,
      asOfEffectiveDate: input.asOfEffectiveDate,
      cohortSize,
      minCohortSize,
      suppressed: true,
      firstPilgrimageStartRate: null,
      d7RetentionRate: null,
      d30RetentionRate: null,
      comeback7dTo30dReturnRate: null,
      comebackCohortCount: 0,
      comebackReturnedCount: 0,
      secondPilgrimageStartRate: null,
      externalAnalyticsEnabled: false,
    };
  }

  const startedCount = input.consentedUsers.filter((u) => u.completedChapterCount >= 1).length;
  const secondStartedCount = input.consentedUsers.filter((u) => u.startedSecondPilgrimage).length;
  const d7 = evaluateRetentionCohort(input.consentedUsers, 7, input.asOfEffectiveDate);
  const d30 = evaluateRetentionCohort(input.consentedUsers, 30, input.asOfEffectiveDate);
  const comeback = evaluateComebackCohortReturn(input.consentedUsers, {
    asOfEffectiveDate: input.asOfEffectiveDate,
  });

  return {
    schemaVersion: 1,
    asOfEffectiveDate: input.asOfEffectiveDate,
    cohortSize,
    minCohortSize,
    suppressed: false,
    firstPilgrimageStartRate: roundRatio(startedCount, cohortSize),
    d7RetentionRate: d7.retentionRate,
    d30RetentionRate: d30.retentionRate,
    comeback7dTo30dReturnRate: comeback.returnRate,
    comebackCohortCount: comeback.inactiveCohortCount,
    comebackReturnedCount: comeback.returnedWithin30dCount,
    secondPilgrimageStartRate: roundRatio(secondStartedCount, cohortSize),
    externalAnalyticsEnabled: false,
  };
}
