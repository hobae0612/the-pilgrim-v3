import type { CosmeticVariant, EquipSlot } from '@pilgrim/types';

interface PilgrimFigureVisualProps {
  equippedBySlot: Partial<Record<EquipSlot, { nameKo: string; level: number; variant: CosmeticVariant }>>;
  paused: boolean;
}

export function PilgrimFigureVisual({ equippedBySlot, paused }: PilgrimFigureVisualProps) {
  const hasStaff = Boolean(equippedBySlot['STAFF']);
  const hasLamp = Boolean(equippedBySlot['LAMP']);
  const hasBoots = Boolean(equippedBySlot['BOOTS']);
  const hasCloak = Boolean(equippedBySlot['CLOAK_BAG']);

  return (
    <div className="flex flex-col items-center gap-2">
      <svg
        viewBox="0 0 160 120"
        className="pixelated-art h-40 w-52 rounded-xl border"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
        role="img"
        aria-label="순례자 4슬롯 장비 착용 미리보기"
      >
        <rect x="20" y="96" width="120" height="10" fill="var(--soft)" />

        {/* Cloak / Bag slot */}
        <rect
          x="64"
          y="46"
          width="30"
          height="32"
          fill={hasCloak ? 'var(--accent)' : 'var(--muted)'}
        />

        {/* Head */}
        <rect x="70" y="26" width="18" height="18" fill="var(--text-2)" />

        {/* Boots slot */}
        <rect
          x="68"
          y="78"
          width="8"
          height="18"
          fill={hasBoots ? 'var(--ochre)' : 'var(--border)'}
        />
        <rect
          x="82"
          y="78"
          width="8"
          height="18"
          fill={hasBoots ? 'var(--ochre)' : 'var(--border)'}
        />

        {/* Staff slot */}
        {hasStaff ? (
          <rect x="54" y="28" width="4" height="68" fill="var(--ochre)" />
        ) : null}

        {/* Lamp slot */}
        {hasLamp ? (
          <g>
            {!paused ? <circle cx="106" cy="54" r="10" fill="var(--hl-ochre)" /> : null}
            <rect x="102" y="48" width="8" height="12" fill="var(--ochre)" />
          </g>
        ) : null}
      </svg>

      <div className="flex flex-wrap justify-center gap-2 text-xs" style={{ color: 'var(--muted)' }}>
        <span>지팡이: {equippedBySlot['STAFF']?.nameKo ?? '미장착'}</span>
        <span>·</span>
        <span>등불: {equippedBySlot['LAMP']?.nameKo ?? '미장착'}</span>
        <span>·</span>
        <span>신발: {equippedBySlot['BOOTS']?.nameKo ?? '미장착'}</span>
        <span>·</span>
        <span>망토/가방: {equippedBySlot['CLOAK_BAG']?.nameKo ?? '미장착'}</span>
      </div>
    </div>
  );
}
