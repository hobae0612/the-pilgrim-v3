import { DEFAULT_COMEBACK_CONFIG } from '@pilgrim/config';

const SEOUL_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export interface ComebackEvaluation {
  isReturningPilgrim: boolean;
  daysSinceLastActivity: number | null;
}

export function formatEffectiveDateSeoul(date: Date): string {
  return SEOUL_DATE_FORMATTER.format(date);
}

function parseEffectiveDateUtcMs(effectiveDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(effectiveDate);
  if (!match) {
    throw new Error(`INVALID_EFFECTIVE_DATE: ${effectiveDate}`);
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function daysBetweenEffectiveDates(fromDate: string, toDate: string): number {
  const diffMs = parseEffectiveDateUtcMs(toDate) - parseEffectiveDateUtcMs(fromDate);
  return Math.max(0, Math.floor(diffMs / 86_400_000));
}

export function evaluateComebackState(
  lastEffectiveDate: string | null,
  todayEffectiveDate: string,
  thresholdDays: number = DEFAULT_COMEBACK_CONFIG.inactivityDaysThreshold,
): ComebackEvaluation {
  if (!lastEffectiveDate) {
    return { isReturningPilgrim: false, daysSinceLastActivity: null };
  }
  const daysSinceLastActivity = daysBetweenEffectiveDates(lastEffectiveDate, todayEffectiveDate);
  return {
    isReturningPilgrim: daysSinceLastActivity >= thresholdDays,
    daysSinceLastActivity,
  };
}
