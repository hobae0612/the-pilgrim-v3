import type { PilgrimageStageConfig } from '@pilgrim/types';

interface JourneyMapVisualProps {
  stages: readonly PilgrimageStageConfig[];
  pilgrimPoint: { x: number; y: number };
  currentStageId: string;
  paused: boolean;
}

export function JourneyMapVisual({
  stages,
  pilgrimPoint,
  currentStageId,
  paused,
}: JourneyMapVisualProps) {
  const pathPoints = stages.map((s) => `${s.mapAnchor.x},${s.mapAnchor.y}`).join(' ');

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox="0 0 880 320"
        className="pixelated-art block h-auto min-w-[640px] w-full rounded-xl border"
        style={{
          backgroundColor: 'var(--bg)',
          borderColor: 'var(--border)',
        }}
        role="img"
        aria-label="천로역정 12거점 상징 순례 지도"
      >
        <polyline
          fill="none"
          stroke="var(--border)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={pathPoints}
        />

        {stages.map((stage) => {
          const isCurrent = stage.id === currentStageId;
          return (
            <g key={stage.id} transform={`translate(${stage.mapAnchor.x}, ${stage.mapAnchor.y})`}>
              <rect
                x={isCurrent ? -8 : -6}
                y={isCurrent ? -8 : -6}
                width={isCurrent ? 16 : 12}
                height={isCurrent ? 16 : 12}
                fill={isCurrent ? 'var(--ochre)' : 'var(--surface)'}
                stroke="var(--accent)"
                strokeWidth="2"
              />
              <text
                x="0"
                y={stage.order % 2 === 0 ? -14 : 22}
                textAnchor="middle"
                fontSize="10"
                fill="var(--muted)"
              >
                {stage.order}.{stage.nameKo}
              </text>
            </g>
          );
        })}

        <g transform={`translate(${pilgrimPoint.x}, ${pilgrimPoint.y})`}>
          {!paused ? (
            <circle r="14" fill="var(--hl-ochre)" />
          ) : null}
          <rect x="-5" y="-18" width="10" height="12" fill="var(--accent)" />
          <rect x="-4" y="-24" width="8" height="6" fill="var(--ochre)" />
        </g>
      </svg>
    </div>
  );
}
