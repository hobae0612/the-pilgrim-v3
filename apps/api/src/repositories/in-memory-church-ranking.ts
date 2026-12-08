import { DEFAULT_SEED_CHURCHES } from '@pilgrim/config';
import { calculateSeasonChurchScore } from '@pilgrim/game-core';
import type {
  ChurchAndRankingRepository,
  ChurchDto,
  ChurchMembershipDto,
  PublicChurchRankingEntryDto,
  PublicRankingListResponse,
  SeasonContributionDto,
} from '@pilgrim/types';
import type { InMemoryPurgeParticipant } from './in-memory-account.ts';

interface StoredSeasonProjection {
  seasonId: string;
  formulaVersion: string;
  asOf: string;
  projectionVersion: number;
  items: PublicChurchRankingEntryDto[];
}

export class InMemoryChurchAndRankingRepository
  implements ChurchAndRankingRepository, InMemoryPurgeParticipant
{
  private readonly churches = new Map<string, ChurchDto>();
  private readonly memberships = new Map<string, ChurchMembershipDto>();
  private readonly contributions = new Map<string, SeasonContributionDto>();
  private readonly projections = new Map<string, StoredSeasonProjection>();

  constructor(options?: { seedDefaults?: boolean | undefined }) {
    if (options?.seedDefaults !== false) {
      for (const church of DEFAULT_SEED_CHURCHES) {
        this.churches.set(church.id, { ...church });
      }
    }
  }

  async listActiveChurches(filter?: {
    query?: string | undefined;
    regionCode?: string | undefined;
    limit?: number | undefined;
  }): Promise<ChurchDto[]> {
    const q = filter?.query?.trim().toLowerCase();
    const region = filter?.regionCode?.trim().toUpperCase();
    const limit = Math.max(1, Math.min(100, filter?.limit ?? 30));

    return Array.from(this.churches.values())
      .filter((c) => c.status === 'ACTIVE')
      .filter((c) => (!region ? true : c.regionCode.toUpperCase() === region))
      .filter((c) =>
        !q
          ? true
          : c.name.toLowerCase().includes(q) ||
            c.regionLabel.toLowerCase().includes(q) ||
            c.publicAddress.toLowerCase().includes(q),
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
      .slice(0, limit);
  }

  async getChurchById(churchId: string): Promise<ChurchDto | null> {
    return this.churches.get(churchId) ?? null;
  }

  async upsertChurch(church: ChurchDto): Promise<ChurchDto> {
    this.churches.set(church.id, church);
    return church;
  }

  async getMembership(userId: string): Promise<ChurchMembershipDto | null> {
    return this.memberships.get(userId) ?? null;
  }

  async saveMembership(membership: ChurchMembershipDto): Promise<ChurchMembershipDto> {
    this.memberships.set(membership.userId, membership);
    return membership;
  }

  async recordContribution(
    contribution: SeasonContributionDto,
  ): Promise<{ created: boolean; contribution: SeasonContributionDto }> {
    const existing = this.contributions.get(contribution.id);
    if (existing) {
      return { created: false, contribution: existing };
    }
    this.contributions.set(contribution.id, contribution);
    return { created: true, contribution };
  }

  async listContributionsByUserAndDate(
    userId: string,
    seasonId: string,
    effectiveDate: string,
  ): Promise<SeasonContributionDto[]> {
    return Array.from(this.contributions.values()).filter(
      (c) =>
        c.userId === userId && c.seasonId === seasonId && c.effectiveDate === effectiveDate,
    );
  }

  async purgeUserContributions(userId: string): Promise<number> {
    let deleted = 0;
    if (this.memberships.delete(userId)) {
      deleted += 1;
    }
    for (const [id, c] of this.contributions.entries()) {
      if (c.userId === userId) {
        this.contributions.delete(id);
        deleted += 1;
      }
    }
    return deleted;
  }

  purgeUserData(userId: string): number {
    let deleted = 0;
    if (this.memberships.delete(userId)) {
      deleted += 1;
    }
    for (const [id, c] of this.contributions.entries()) {
      if (c.userId === userId) {
        this.contributions.delete(id);
        deleted += 1;
      }
    }
    return deleted;
  }

  countUserData(userId: string): number {
    let count = this.memberships.has(userId) ? 1 : 0;
    for (const c of this.contributions.values()) {
      if (c.userId === userId) {
        count += 1;
      }
    }
    return count;
  }

  async recomputeSeasonRankings(
    seasonId: string,
    nowIso: string,
    config: {
      formulaVersion: string;
      seasonDays: number;
      minParticipantsForPublicVisibility: number;
      targetDailyChaptersPerParticipant: number;
      seasonGoalUnitsPerParticipant: number;
      weights: {
        participation: number;
        readingVolume: number;
        consistency: number;
        goalAchievement: number;
      };
    },
  ): Promise<{ publicCount: number; hiddenCount: number }> {
    const enrolledEligibleByChurch = new Map<string, Set<string>>();
    for (const m of this.memberships.values()) {
      if (m.rankingOptIn && m.eligibilityStatus === 'ELIGIBLE') {
        let set = enrolledEligibleByChurch.get(m.churchId);
        if (!set) {
          set = new Set<string>();
          enrolledEligibleByChurch.set(m.churchId, set);
        }
        set.add(m.userId);
      }
    }

    const activeUsersByChurch = new Map<string, Set<string>>();
    const activeDaysByChurch = new Map<string, Set<string>>();
    const totalUnitsByChurch = new Map<string, number>();

    for (const c of this.contributions.values()) {
      if (c.seasonId !== seasonId || c.contributionStatus !== 'ELIGIBLE') {
        continue;
      }
      const ownerMembership = this.memberships.get(c.userId);
      if (!ownerMembership || !ownerMembership.rankingOptIn) {
        continue;
      }

      let users = activeUsersByChurch.get(c.churchId);
      if (!users) {
        users = new Set<string>();
        activeUsersByChurch.set(c.churchId, users);
      }
      users.add(c.userId);

      let days = activeDaysByChurch.get(c.churchId);
      if (!days) {
        days = new Set<string>();
        activeDaysByChurch.set(c.churchId, days);
      }
      days.add(`${c.userId}:${c.effectiveDate}`);

      totalUnitsByChurch.set(c.churchId, (totalUnitsByChurch.get(c.churchId) ?? 0) + c.eligibleUnits);
    }

    const prevProjection = this.projections.get(seasonId);
    const nextVersion = (prevProjection?.projectionVersion ?? 0) + 1;

    const scoredEntries: Array<{
      churchId: string;
      churchName: string;
      regionLabel: string;
      score: number;
    }> = [];
    let hiddenCount = 0;

    for (const church of this.churches.values()) {
      if (church.status !== 'ACTIVE') {
        continue;
      }
      const enrolledCount = enrolledEligibleByChurch.get(church.id)?.size ?? 0;
      const activeCount = activeUsersByChurch.get(church.id)?.size ?? 0;
      const seasonEligibleParticipants = Math.max(enrolledCount, activeCount);
      if (seasonEligibleParticipants === 0) {
        continue;
      }
      const activeParticipantDays = activeDaysByChurch.get(church.id)?.size ?? 0;
      const totalEligibleUnits = totalUnitsByChurch.get(church.id) ?? 0;

      const calc = calculateSeasonChurchScore({
        activeEligibleParticipants: activeCount,
        seasonEligibleParticipants,
        totalEligibleUnits,
        activeParticipantDays,
        possibleParticipantDays: seasonEligibleParticipants * config.seasonDays,
        config: {
          ...config,
          activeSeasonId: seasonId,
          minActiveDaysForEligibility: 3,
          churchChangeCooldownDays: 30,
          dailyUnitCapPerUser: 5,
        },
      });

      if (calc.visibilityStatus === 'PUBLIC') {
        scoredEntries.push({
          churchId: church.id,
          churchName: church.name,
          regionLabel: church.regionLabel,
          score: calc.score,
        });
      } else {
        hiddenCount += 1;
      }
    }

    scoredEntries.sort((a, b) => b.score - a.score || a.churchId.localeCompare(b.churchId));

    const publicItems: PublicChurchRankingEntryDto[] = scoredEntries.map((entry, idx) => ({
      rank: idx + 1,
      churchId: entry.churchId,
      regionLabel: entry.regionLabel,
      churchName: entry.churchName,
      score: entry.score,
      formulaVersion: config.formulaVersion,
      asOf: nowIso,
      projectionVersion: nextVersion,
    }));

    this.projections.set(seasonId, {
      seasonId,
      formulaVersion: config.formulaVersion,
      asOf: nowIso,
      projectionVersion: nextVersion,
      items: publicItems,
    });

    return { publicCount: publicItems.length, hiddenCount };
  }

  async listPublicRankings(input: {
    seasonId: string;
    limit: number;
    cursor?: string | undefined;
  }): Promise<PublicRankingListResponse> {
    const projection = this.projections.get(input.seasonId);
    if (!projection) {
      return {
        seasonId: input.seasonId,
        formulaVersion: 'RANKING_V1',
        asOf: new Date().toISOString(),
        items: [],
        nextCursor: null,
      };
    }

    let startIdx = 0;
    if (input.cursor) {
      const idx = projection.items.findIndex((item) => item.churchId === input.cursor);
      if (idx >= 0) {
        startIdx = idx + 1;
      }
    }

    const slice = projection.items.slice(startIdx, startIdx + input.limit);
    const hasMore = startIdx + input.limit < projection.items.length;
    const last = slice[slice.length - 1];

    return {
      seasonId: projection.seasonId,
      formulaVersion: projection.formulaVersion,
      asOf: projection.asOf,
      items: slice,
      nextCursor: hasMore && last ? last.churchId : null,
    };
  }
}
