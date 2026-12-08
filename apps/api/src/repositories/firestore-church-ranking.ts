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
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getOrInitFirebaseAdminApp } from '../security/auth-adapter.ts';

interface FirestoreRankingDoc extends PublicChurchRankingEntryDto {
  visibilityStatus: 'PUBLIC' | 'HIDDEN_SMALL_GROUP';
}

export class FirestoreChurchAndRankingRepository implements ChurchAndRankingRepository {
  private readonly db: Firestore;
  private seeded = false;

  constructor(options: { environment: string; firestore?: Firestore | undefined }) {
    this.db = options.firestore ?? getFirestore(getOrInitFirebaseAdminApp(options.environment));
  }

  private async ensureSeedChurchesInDev(): Promise<void> {
    if (this.seeded) {
      return;
    }
    this.seeded = true;
    const existing = await this.db.collection('churches').limit(1).get();
    if (!existing.empty) {
      return;
    }
    const batch = this.db.batch();
    for (const church of DEFAULT_SEED_CHURCHES) {
      batch.set(this.db.collection('churches').doc(church.id), church);
    }
    await batch.commit();
  }

  async listActiveChurches(filter?: {
    query?: string | undefined;
    regionCode?: string | undefined;
    limit?: number | undefined;
  }): Promise<ChurchDto[]> {
    await this.ensureSeedChurchesInDev();
    const snap = await this.db.collection('churches').where('status', '==', 'ACTIVE').get();
    const q = filter?.query?.trim().toLowerCase();
    const region = filter?.regionCode?.trim().toUpperCase();
    const limit = Math.max(1, Math.min(100, filter?.limit ?? 30));

    return snap.docs
      .map((doc) => doc.data() as ChurchDto)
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
    await this.ensureSeedChurchesInDev();
    const snap = await this.db.collection('churches').doc(churchId).get();
    if (!snap.exists) {
      return null;
    }
    return snap.data() as ChurchDto;
  }

  async upsertChurch(church: ChurchDto): Promise<ChurchDto> {
    await this.db.collection('churches').doc(church.id).set(church);
    return church;
  }

  async getMembership(userId: string): Promise<ChurchMembershipDto | null> {
    const snap = await this.db.collection('churchMemberships').doc(userId).get();
    if (!snap.exists) {
      return null;
    }
    return snap.data() as ChurchMembershipDto;
  }

  async saveMembership(membership: ChurchMembershipDto): Promise<ChurchMembershipDto> {
    await this.db.collection('churchMemberships').doc(membership.userId).set(membership);
    return membership;
  }

  async recordContribution(
    contribution: SeasonContributionDto,
  ): Promise<{ created: boolean; contribution: SeasonContributionDto }> {
    const ref = this.db.collection('seasonContributions').doc(contribution.id);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) {
        return { created: false, contribution: snap.data() as SeasonContributionDto };
      }
      tx.set(ref, contribution);
      return { created: true, contribution };
    });
  }

  async listContributionsByUserAndDate(
    userId: string,
    seasonId: string,
    effectiveDate: string,
  ): Promise<SeasonContributionDto[]> {
    const snap = await this.db
      .collection('seasonContributions')
      .where('userId', '==', userId)
      .get();
    return snap.docs
      .map((doc) => doc.data() as SeasonContributionDto)
      .filter((c) => c.seasonId === seasonId && c.effectiveDate === effectiveDate);
  }

  async purgeUserContributions(userId: string): Promise<number> {
    let deleted = 0;
    const membershipRef = this.db.collection('churchMemberships').doc(userId);
    const mSnap = await membershipRef.get();
    if (mSnap.exists) {
      await membershipRef.delete();
      deleted += 1;
    }

    while (true) {
      const snap = await this.db
        .collection('seasonContributions')
        .where('userId', '==', userId)
        .limit(200)
        .get();
      if (snap.empty) {
        break;
      }
      const batch = this.db.batch();
      for (const doc of snap.docs) {
        batch.delete(doc.ref);
      }
      await batch.commit();
      deleted += snap.size;
    }
    return deleted;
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
    const [churchesSnap, membershipsSnap, contribSnap, metaSnap] = await Promise.all([
      this.db.collection('churches').where('status', '==', 'ACTIVE').get(),
      this.db.collection('churchMemberships').where('rankingOptIn', '==', true).get(),
      this.db.collection('seasonContributions').where('seasonId', '==', seasonId).get(),
      this.db.collection('rankings').doc(seasonId).get(),
    ]);

    const enrolledByChurch = new Map<string, Set<string>>();
    const optedInUsers = new Set<string>();
    for (const doc of membershipsSnap.docs) {
      const m = doc.data() as ChurchMembershipDto;
      if (m.rankingOptIn && m.eligibilityStatus === 'ELIGIBLE') {
        optedInUsers.add(m.userId);
        let set = enrolledByChurch.get(m.churchId);
        if (!set) {
          set = new Set<string>();
          enrolledByChurch.set(m.churchId, set);
        }
        set.add(m.userId);
      }
    }

    const activeUsersByChurch = new Map<string, Set<string>>();
    const activeDaysByChurch = new Map<string, Set<string>>();
    const totalUnitsByChurch = new Map<string, number>();

    for (const doc of contribSnap.docs) {
      const c = doc.data() as SeasonContributionDto;
      if (c.contributionStatus !== 'ELIGIBLE' || !optedInUsers.has(c.userId)) {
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

    const prevMeta = metaSnap.exists
      ? (metaSnap.data() as { projectionVersion?: number })
      : { projectionVersion: 0 };
    const nextVersion = (prevMeta.projectionVersion ?? 0) + 1;

    const scoredEntries: Array<{
      churchId: string;
      churchName: string;
      regionLabel: string;
      score: number;
    }> = [];
    let hiddenCount = 0;

    for (const doc of churchesSnap.docs) {
      const church = doc.data() as ChurchDto;
      const enrolledCount = enrolledByChurch.get(church.id)?.size ?? 0;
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

    const rankingsSeasonRef = this.db.collection('rankings').doc(seasonId);
    const oldChurchesSnap = await rankingsSeasonRef.collection('churches').get();
    const batch = this.db.batch();
    for (const oldDoc of oldChurchesSnap.docs) {
      batch.delete(oldDoc.ref);
    }

    scoredEntries.forEach((entry, idx) => {
      const rankDoc: FirestoreRankingDoc = {
        rank: idx + 1,
        churchId: entry.churchId,
        regionLabel: entry.regionLabel,
        churchName: entry.churchName,
        score: entry.score,
        formulaVersion: config.formulaVersion,
        asOf: nowIso,
        projectionVersion: nextVersion,
        visibilityStatus: 'PUBLIC',
      };
      batch.set(rankingsSeasonRef.collection('churches').doc(entry.churchId), rankDoc);
    });

    batch.set(rankingsSeasonRef, {
      seasonId,
      formulaVersion: config.formulaVersion,
      asOf: nowIso,
      projectionVersion: nextVersion,
      publicCount: scoredEntries.length,
      hiddenCount,
    });

    await batch.commit();
    return { publicCount: scoredEntries.length, hiddenCount };
  }

  async listPublicRankings(input: {
    seasonId: string;
    limit: number;
    cursor?: string | undefined;
  }): Promise<PublicRankingListResponse> {
    const seasonRef = this.db.collection('rankings').doc(input.seasonId);
    const [metaSnap, churchesSnap] = await Promise.all([
      seasonRef.get(),
      seasonRef.collection('churches').where('visibilityStatus', '==', 'PUBLIC').get(),
    ]);

    if (!metaSnap.exists) {
      return {
        seasonId: input.seasonId,
        formulaVersion: 'RANKING_V1',
        asOf: new Date().toISOString(),
        items: [],
        nextCursor: null,
      };
    }

    const meta = metaSnap.data() as {
      formulaVersion: string;
      asOf: string;
    };
    const sorted = churchesSnap.docs
      .map((doc) => {
        const d = doc.data() as FirestoreRankingDoc;
        return {
          rank: d.rank,
          churchId: d.churchId,
          regionLabel: d.regionLabel,
          churchName: d.churchName,
          score: d.score,
          formulaVersion: d.formulaVersion,
          asOf: d.asOf,
          projectionVersion: d.projectionVersion,
        } satisfies PublicChurchRankingEntryDto;
      })
      .sort((a, b) => a.rank - b.rank || a.churchId.localeCompare(b.churchId));

    let startIdx = 0;
    if (input.cursor) {
      const idx = sorted.findIndex((item) => item.churchId === input.cursor);
      if (idx >= 0) {
        startIdx = idx + 1;
      }
    }

    const slice = sorted.slice(startIdx, startIdx + input.limit);
    const hasMore = startIdx + input.limit < sorted.length;
    const last = slice[slice.length - 1];

    return {
      seasonId: input.seasonId,
      formulaVersion: meta.formulaVersion,
      asOf: meta.asOf,
      items: slice,
      nextCursor: hasMore && last ? last.churchId : null,
    };
  }
}
