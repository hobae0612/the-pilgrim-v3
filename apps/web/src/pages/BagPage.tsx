import { PROTESTANT_66_BOOKS, getBookMeta } from '@pilgrim/bible-core';
import {
  COSMETIC_UPGRADE_TIERS,
  ITEM_CATALOG_V1,
  PILGRIMAGE_MILESTONE_TITLES,
} from '@pilgrim/config';
import type { CosmeticVariant, EquipSlot } from '@pilgrim/types';
import { PilgrimButton, PilgrimCard, StatusBadge } from '@pilgrim/ui';
import { useMemo, useState } from 'react';
import { PilgrimFigureVisual } from '../components/pixel/PilgrimFigureVisual.tsx';
import { PixelSceneFrame } from '../components/pixel/PixelSceneFrame.tsx';
import { useAuthSessionStore } from '../stores/auth-session.ts';

export function BagPage() {
  const [previewEquipped, setPreviewEquipped] = useState<
    Partial<Record<EquipSlot, { id: string; nameKo: string; level: number; variant: CosmeticVariant }>>
  >({});

  const authMode = useAuthSessionStore((s) => s.mode);
  const serverInventory = useAuthSessionStore((s) => s.serverInventory);
  const equipInventoryItemLive = useAuthSessionStore((s) => s.equipInventoryItemLive);
  const isLive = authMode === 'AUTHENTICATED' && serverInventory !== null;

  const liveEquippedBySlot = useMemo(() => {
    const map: Partial<
      Record<EquipSlot, { id: string; nameKo: string; level: number; variant: CosmeticVariant }>
    > = {};
    if (!serverInventory) {
      return map;
    }
    for (const owned of serverInventory.items) {
      if (!owned.equippedSlot) {
        continue;
      }
      const catalogItem = ITEM_CATALOG_V1.find((entry) => entry.id === owned.itemId);
      if (catalogItem) {
        map[owned.equippedSlot] = {
          id: catalogItem.id,
          nameKo: catalogItem.nameKo,
          level: owned.level,
          variant: owned.cosmeticVariant,
        };
      }
    }
    return map;
  }, [serverInventory]);

  const effectiveEquipped = isLive ? liveEquippedBySlot : previewEquipped;

  const togglePreviewEquip = (slot: EquipSlot, id: string, nameKo: string) => {
    setPreviewEquipped((prev) => {
      if (prev[slot]?.id === id) {
        const next = { ...prev };
        delete next[slot];
        return next;
      }
      return {
        ...prev,
        [slot]: { id, nameKo, level: 1, variant: 'BASE' },
      };
    });
  };

  return (
    <div className="space-y-4">
      <PilgrimCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold">순례자의 가방 (D-04 확정: 대표 14종 + 66권 인장)</h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
              각 책 완독 시 서버 `RewardGrant` 원장을 통해 코스메틱 장비와 책 완독 인장이 부여됩니다. 어떤 장비·강화도 점수나 랭킹 가중치에 영향을 주지 않습니다.
            </p>
          </div>
          <StatusBadge label="4슬롯 코스메틱 · 유료/가챠 없음" tone="accent" />
        </div>

        <div className="mt-4">
          <PixelSceneFrame title="PilgrimPreview">
            {({ paused }) => (
              <PilgrimFigureVisual equippedBySlot={effectiveEquipped} paused={paused} />
            )}
          </PixelSceneFrame>
        </div>
      </PilgrimCard>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ITEM_CATALOG_V1.map((item) => {
          const book = getBookMeta(item.sourceBookId);
          const ownedItem = isLive
            ? serverInventory.items.find((owned) => owned.itemId === item.id)
            : undefined;
          const isEquipped = isLive
            ? Boolean(ownedItem?.equippedSlot)
            : previewEquipped[item.slot]?.id === item.id;
          return (
            <PilgrimCard key={item.id}>
              <div className="flex items-center justify-between">
                <StatusBadge label={item.slot} tone="ochre" />
                <span className="text-xs" style={{ color: 'var(--muted)' }}>
                  {ownedItem ? `획득 완료 · Lv.${ownedItem.level}` : `${book.nameKo} 완독 보상`}
                </span>
              </div>
              <h2 className="mt-2 text-base font-semibold">{item.nameKo}</h2>
              <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
                {item.descriptionKo}
              </p>
              <div className="mt-3">
                <PilgrimButton
                  variant={isEquipped ? 'primary' : 'secondary'}
                  disabled={isLive && !ownedItem}
                  onClick={() => {
                    if (isLive) {
                      void equipInventoryItemLive(item.id, !isEquipped);
                    } else {
                      togglePreviewEquip(item.slot, item.id, item.nameKo);
                    }
                  }}
                >
                  {isLive
                    ? !ownedItem
                      ? '미획득 (완독 시 해금)'
                      : isEquipped
                        ? '장착 해제'
                        : '장착하기'
                    : isEquipped
                      ? '미리보기 장착 해제'
                      : '미리보기 착용'}
                </PilgrimButton>
              </div>
            </PilgrimCard>
          );
        })}
      </div>

      <PilgrimCard>
        <h2 className="text-base font-semibold">반복 통독 외형 강화 (1~5단계) & 전 66권 완독 인장</h2>
        <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
          동일한 책을 다음 순례 회차에서 다시 완독할 때마다 서버가 외형 단계를 강화하며, 추후 카탈로그에 새 장비가 추가되면 기존 완독자에게 소급 지급됩니다.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {COSMETIC_UPGRADE_TIERS.map((tier) => (
            <StatusBadge key={tier.level} label={`Lv.${tier.level} · ${tier.labelKo}`} tone="neutral" />
          ))}
        </div>
        <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
          66권 전체 인장 슬롯:{' '}
          {isLive
            ? `${serverInventory.seals.length} / ${PROTESTANT_66_BOOKS.length}권 획득 (서버 원장)`
            : `${PROTESTANT_66_BOOKS.length}권 지원 (현재 로컬 프리뷰)`}
        </p>
        <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <p className="text-xs font-medium">반복 완독·계승 기념 칭호 (§18.3)</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PILGRIMAGE_MILESTONE_TITLES.slice()
              .reverse()
              .map((m) => (
                <StatusBadge
                  key={m.id}
                  label={`${m.minCompletedRounds}회 완독 · ${m.titleKo}`}
                  tone="ochre"
                />
              ))}
          </div>
        </div>
      </PilgrimCard>
    </div>
  );
}
