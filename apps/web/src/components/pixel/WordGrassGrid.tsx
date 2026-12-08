import type { DailyActivityDto } from '@pilgrim/types';

interface WordGrassGridProps {
  activities: readonly DailyActivityDto[];
  todayEffectiveDate: string;
}

function addDaysIso(effectiveDate: string, deltaDays: number): string {
  const parts = effectiveDate.split('-').map(Number);
  const utc = Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1);
  const shifted = new Date(utc + deltaDays * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

function getGrassColor(count: number): string {
  if (count <= 0) {
    return 'var(--soft)';
  }
  if (count === 1) {
    return 'var(--hl-leaf)';
  }
  if (count <= 3) {
    return 'var(--accent)';
  }
  return 'var(--ochre)';
}

export function WordGrassGrid({ activities, todayEffectiveDate }: WordGrassGridProps) {
  const countMap = new Map(activities.map((a) => [a.effectiveDate, a.acceptedCount]));
  const days = Array.from({ length: 28 }, (_, idx) => {
    const date = addDaysIso(todayEffectiveDate, idx - 27);
    return { date, count: countMap.get(date) ?? 0 };
  });

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-7 gap-1.5" role="list" aria-label="최근 28일 말씀 잔디 (Asia/Seoul)">
        {days.map((day) => (
          <div
            key={day.date}
            role="listitem"
            title={`${day.date}: ${day.count}장`}
            aria-label={`${day.date} ${day.count}장 완료`}
            className="h-5 rounded border"
            style={{
              backgroundColor: getGrassColor(day.count),
              borderColor: 'var(--border)',
            }}
          />
        ))}
      </div>
      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--muted)' }}>
        <span>4주 전</span>
        <span>오늘 ({todayEffectiveDate})</span>
      </div>
    </div>
  );
}
