import {
  COSMETIC_UPGRADE_TIERS,
  ITEM_CATALOG_V1,
  PILGRIMAGE_MILESTONE_TITLES,
  type CosmeticUpgradeTier,
  type PilgrimageMilestoneConfig,
} from '@pilgrim/config';
import type { BookId, ItemCatalogEntry } from '@pilgrim/types';

export function resolveBookCompletionItem(
  bookId: BookId,
  catalog: readonly ItemCatalogEntry[] = ITEM_CATALOG_V1,
): ItemCatalogEntry | null {
  return catalog.find((item) => item.sourceBookId === bookId) ?? null;
}

export function resolveUpgradeTier(bookCompletionCount: number): CosmeticUpgradeTier {
  const count = Math.max(1, Math.floor(bookCompletionCount));
  for (const tier of COSMETIC_UPGRADE_TIERS) {
    if (count >= tier.minCompletions) {
      return tier;
    }
  }
  const baseTier = COSMETIC_UPGRADE_TIERS[COSMETIC_UPGRADE_TIERS.length - 1];
  if (!baseTier) {
    throw new Error('COSMETIC_UPGRADE_TIERS_EMPTY');
  }
  return baseTier;
}

export function buildRewardGrantKey(pilgrimageId: string, bookId: BookId, itemId: string): string {
  return `${pilgrimageId}_${bookId}_${itemId}`;
}

export function resolvePilgrimageMilestone(
  completedRoundCount: number,
  milestones: readonly PilgrimageMilestoneConfig[] = PILGRIMAGE_MILESTONE_TITLES,
): PilgrimageMilestoneConfig | null {
  const count = Math.floor(completedRoundCount);
  if (count < 1) {
    return null;
  }
  const sorted = [...milestones].sort((a, b) => b.minCompletedRounds - a.minCompletedRounds);
  return sorted.find((m) => count >= m.minCompletedRounds) ?? null;
}
