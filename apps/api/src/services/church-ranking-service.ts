import { DEFAULT_RANKING_CONFIG, type RankingConfig } from '@pilgrim/config';
import {
  evaluateChurchChangeCooldown,
  evaluateContributionTrust,
} from '@pilgrim/game-core';
import type {
  AdminUpsertChurchRequest,
  AuditLogRepository,
  ChurchAndRankingRepository,
  ChurchDto,
  ChurchMembershipDto,
  PublicRankingListResponse,
  SeasonContributionDto,
  UpdateMyChurchRequest,
} from '@pilgrim/types';
import { AppHttpError } from '../errors.ts';
import { hashAuditSummary } from '../security/log-redaction.ts';
import { sha256Hex } from '../security/recovery-crypto.ts';

export interface ChurchRankingServiceOptions {
  churchRankingRepo: ChurchAndRankingRepository;
  auditLogRepo: AuditLogRepository;
  config?: RankingConfig | undefined;
  now?: (() => Date) | undefined;
}

export class ChurchRankingService {
  private readonly repo: ChurchAndRankingRepository;
  private readonly auditLogRepo: AuditLogRepository;
  private readonly config: RankingConfig;
  private readonly now: () => Date;

  constructor(options: ChurchRankingServiceOptions) {
    this.repo = options.churchRankingRepo;
    this.auditLogRepo = options.auditLogRepo;
    this.config = options.config ?? DEFAULT_RANKING_CONFIG;
    this.now = options.now ?? (() => new Date());
  }

  async searchChurches(filter?: {
    query?: string | undefined;
    regionCode?: string | undefined;
    limit?: number | undefined;
  }): Promise<ChurchDto[]> {
    return this.repo.listActiveChurches(filter);
  }

  async getMyChurch(userId: string): Promise<{
    membership: ChurchMembershipDto | null;
    church: ChurchDto | null;
    cooldown: { allowed: boolean; nextAllowedChangeAt: string | null; remainingDays: number };
    config: {
      activeSeasonId: string;
      formulaVersion: string;
      churchChangeCooldownDays: number;
      minActiveDaysForEligibility: number;
      minParticipantsForPublicVisibility: number;
    };
  }> {
    const nowIso = this.now().toISOString();
    const membership = await this.repo.getMembership(userId);
    const church = membership ? await this.repo.getChurchById(membership.churchId) : null;
    const cooldown = evaluateChurchChangeCooldown(
      membership?.changedAt ?? null,
      nowIso,
      this.config.churchChangeCooldownDays,
    );

    return {
      membership,
      church,
      cooldown,
      config: {
        activeSeasonId: this.config.activeSeasonId,
        formulaVersion: this.config.formulaVersion,
        churchChangeCooldownDays: this.config.churchChangeCooldownDays,
        minActiveDaysForEligibility: this.config.minActiveDaysForEligibility,
        minParticipantsForPublicVisibility: this.config.minParticipantsForPublicVisibility,
      },
    };
  }

  async updateMyChurch(
    userId: string,
    payload: UpdateMyChurchRequest,
  ): Promise<{ membership: ChurchMembershipDto; church: ChurchDto | null }> {
    const nowIso = this.now().toISOString();
    const existing = await this.repo.getMembership(userId);

    const targetChurchId = payload.churchId ?? existing?.churchId;
    if (!targetChurchId) {
      throw new AppHttpError('CHURCH_REQUIRED', 400, '먼저 소속 교회를 선택해 주세요.');
    }

    const church = await this.repo.getChurchById(targetChurchId);
    if (!church || church.status !== 'ACTIVE') {
      throw new AppHttpError(
        'CHURCH_NOT_SELECTABLE',
        400,
        '선택할 수 없는 교회입니다. 공개 활성 상태의 교회를 선택해 주세요.',
      );
    }

    const isChangingChurch = Boolean(existing && payload.churchId && payload.churchId !== existing.churchId);
    if (isChangingChurch && existing) {
      const cooldown = evaluateChurchChangeCooldown(
        existing.changedAt,
        nowIso,
        this.config.churchChangeCooldownDays,
      );
      if (!cooldown.allowed) {
        throw new AppHttpError(
          'CHURCH_CHANGE_COOLDOWN',
          409,
          `소속 교회 변경은 ${this.config.churchChangeCooldownDays}일에 1회만 가능합니다 (${cooldown.remainingDays}일 후 변경 가능).`,
        );
      }
    }

    const nextOptIn = payload.rankingOptIn ?? existing?.rankingOptIn ?? false;
    const nextMembership: ChurchMembershipDto = {
      userId,
      churchId: targetChurchId,
      selectedAt: existing?.selectedAt ?? nowIso,
      changedAt: isChangingChurch || !existing ? nowIso : existing.changedAt,
      rankingOptIn: nextOptIn,
      ...(nextOptIn
        ? { rankingOptInAt: existing?.rankingOptInAt ?? nowIso }
        : existing?.rankingOptInAt
          ? { rankingOptInAt: existing.rankingOptInAt }
          : {}),
      effectiveSeason: this.config.activeSeasonId,
      eligibilityStatus: nextOptIn ? 'ELIGIBLE' : 'OPTED_OUT',
    };

    const saved = await this.repo.saveMembership(nextMembership);

    // §23.3 랭킹 참여 철회 시 즉시 기존 공개 집계 정정
    if (existing?.rankingOptIn && nextOptIn === false) {
      await this.repo.purgeUserContributions(userId);
      await this.repo.saveMembership(saved);
      await this.repo.recomputeSeasonRankings(this.config.activeSeasonId, nowIso, this.config);
    }

    return { membership: saved, church };
  }

  async recordCompletionContribution(input: {
    userId: string;
    eventId: string;
    effectiveDate: string;
    activeSeconds: number;
    userActiveDayCount: number;
    originatedOffline?: boolean | undefined;
  }): Promise<{ recorded: boolean; contribution?: SeasonContributionDto | undefined }> {
    const membership = await this.repo.getMembership(input.userId);
    if (!membership || !membership.rankingOptIn) {
      return { recorded: false };
    }
    if (input.userActiveDayCount < this.config.minActiveDaysForEligibility) {
      return { recorded: false };
    }

    const nowIso = this.now().toISOString();
    const todayContribs = await this.repo.listContributionsByUserAndDate(
      input.userId,
      this.config.activeSeasonId,
      input.effectiveDate,
    );
    const acceptedToday = todayContribs.filter((c) => c.contributionStatus === 'ELIGIBLE').length;

    const trust = evaluateContributionTrust({
      activeSeconds: input.activeSeconds,
      dailyUnitsAlreadyAccepted: acceptedToday,
      originatedOffline: input.originatedOffline,
      config: this.config,
    });

    const contribId = `${this.config.activeSeasonId}_${input.userId}_${input.eventId}`;
    const holdRefId =
      trust.status === 'HELD'
        ? `HOLD-${sha256Hex(`${contribId}:${trust.holdReason ?? 'REVIEW'}`).slice(0, 12).toUpperCase()}`
        : undefined;

    const contribution: SeasonContributionDto = {
      id: contribId,
      userId: input.userId,
      churchId: membership.churchId,
      seasonId: this.config.activeSeasonId,
      eventId: input.eventId,
      effectiveDate: input.effectiveDate,
      eligibleUnits: trust.status === 'ELIGIBLE' ? 1 : 0,
      contributionStatus: trust.status,
      ...(holdRefId ? { holdRefId } : {}),
      ...(trust.holdReason ? { holdReason: trust.holdReason } : {}),
      contributionVersion: 1,
      createdAt: nowIso,
    };

    const result = await this.repo.recordContribution(contribution);
    return { recorded: result.created, contribution: result.contribution };
  }

  async recomputeSeasonRankings(
    seasonId: string,
    actorUid: string,
    requestId: string,
    actorRole: 'ADMIN' | 'SYSTEM_WORKER' = 'ADMIN',
  ): Promise<{ publicCount: number; hiddenCount: number }> {
    const nowIso = this.now().toISOString();
    const result = await this.repo.recomputeSeasonRankings(seasonId, nowIso, this.config);

    await this.auditLogRepo.append({
      actorUid,
      actorRole,
      action: 'RANKING_RECOMPUTE',
      targetType: 'RANKING_SEASON',
      targetId: seasonId,
      summaryHash: hashAuditSummary(result),
      afterSummary: `public=${result.publicCount},hidden=${result.hiddenCount}`,
      reason: 'Recomputed season church rankings',
      requestId,
      occurredAt: nowIso,
    });

    return result;
  }

  async getPublicRankings(input: {
    seasonId: string;
    limit: number;
    cursor?: string | undefined;
  }): Promise<PublicRankingListResponse> {
    return this.repo.listPublicRankings(input);
  }

  async adminUpsertChurch(
    payload: AdminUpsertChurchRequest,
    actorUid: string,
    requestId: string,
  ): Promise<ChurchDto> {
    const nowIso = this.now().toISOString();
    const prev = await this.repo.getChurchById(payload.id);
    const updated: ChurchDto = {
      schemaVersion: 1,
      id: payload.id,
      name: payload.name,
      regionCode: payload.regionCode.toUpperCase(),
      regionLabel: payload.regionLabel,
      publicAddress: payload.publicAddress,
      sourceReference: payload.sourceReference,
      status: payload.status,
      ...(payload.mergedInto ? { mergedInto: payload.mergedInto } : {}),
      updatedAt: nowIso,
    };
    await this.repo.upsertChurch(updated);

    await this.auditLogRepo.append({
      actorUid,
      actorRole: 'ADMIN',
      action: 'CHURCH_UPDATE',
      targetType: 'CHURCH',
      targetId: updated.id,
      summaryHash: hashAuditSummary(updated),
      beforeSummary: prev ? `${prev.name} (${prev.status})` : 'NEW',
      afterSummary: `${updated.name} (${updated.status})`,
      reason: payload.reason,
      requestId,
      occurredAt: nowIso,
    });

    return updated;
  }

  async purgeUserRankingLinks(userId: string): Promise<void> {
    const deleted = await this.repo.purgeUserContributions(userId);
    if (deleted > 0) {
      await this.repo.recomputeSeasonRankings(
        this.config.activeSeasonId,
        this.now().toISOString(),
        this.config,
      );
    }
  }
}
