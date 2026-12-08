import { randomUUID } from 'node:crypto';
import { ITEM_CATALOG_V1, REWARD_CONFIG_VERSION } from '@pilgrim/config';
import { buildRewardGrantKey, resolveBookCompletionItem, resolveUpgradeTier } from '@pilgrim/game-core';
import type {
  BackfillResultDto,
  BookId,
  BookSealDto,
  CommitCompletionRepoInput,
  CommitCompletionRepoOutput,
  CompletionResultDto,
  DailyActivityDto,
  EquipSlot,
  InventoryItemDto,
  ItemCatalogEntry,
  OutboxLease,
  PilgrimageDto,
  ProgressDto,
  ReadingPositionDto,
  ReadingRepository,
  ReadingSessionDto,
  RewardGrantDto,
  ServerOutboxEventDto,
  ServerOutboxRepository,
  UserDto,
} from '@pilgrim/types';
import { AppHttpError } from '../errors.ts';
import type { InMemoryAccountAndDeletionRepository } from './in-memory-account.ts';

interface StoredSession {
  sessionId: string;
  userId: string;
  bookId: BookId;
  chapter: number;
  translationId: string;
  expiresAt: string;
}

interface StoredReceipt {
  eventId: string;
  payloadHash: string;
  result: 'ACCEPTED' | 'ALREADY_COMPLETED';
  savedResponse: CompletionResultDto;
  createdAt: string;
  expiresAt: string;
}

interface StoredCompletion {
  pilgrimageId: string;
  progressUnitId: string;
  bookId: BookId;
  chapter: number;
  eventId: string;
  acceptedAt: string;
}

export class InMemoryReadingRepository
  implements ReadingRepository, ServerOutboxRepository
{
  private readonly accountRepo: InMemoryAccountAndDeletionRepository | undefined;
  private readonly sessions = new Map<string, Map<string, StoredSession>>();
  private readonly receipts = new Map<string, Map<string, StoredReceipt>>();
  private readonly completions = new Map<string, Map<string, StoredCompletion>>();
  private readonly readingEvents = new Map<string, Map<string, Record<string, unknown>>>();
  private readonly progresses = new Map<string, Map<string, ProgressDto>>();
  private readonly dailyActivities = new Map<string, Map<string, DailyActivityDto>>();
  private readonly bookSeals = new Map<string, Map<string, BookSealDto>>();
  private readonly rewardGrants = new Map<string, Map<string, RewardGrantDto>>();
  private readonly inventories = new Map<string, Map<string, InventoryItemDto>>();
  private readonly positions = new Map<string, Map<string, ReadingPositionDto>>();
  private readonly outbox = new Map<string, ServerOutboxEventDto>();

  constructor(accountRepo?: InMemoryAccountAndDeletionRepository) {
    this.accountRepo = accountRepo;
  }

  private getUserMap<T>(store: Map<string, Map<string, T>>, userId: string): Map<string, T> {
    let map = store.get(userId);
    if (!map) {
      map = new Map<string, T>();
      store.set(userId, map);
    }
    return map;
  }

  private async getUserOrThrow(userId: string): Promise<UserDto | null> {
    if (!this.accountRepo) {
      return null;
    }
    return this.accountRepo.getUserById(userId);
  }

  private getOrCreatePilgrimage(userId: string, pilgrimageId: string, nowIso: string): PilgrimageDto {
    if (this.accountRepo) {
      const map = this.accountRepo.getInternalPilgrimagesForUser(userId);
      const found = map.get(pilgrimageId);
      if (found) {
        return found;
      }
      throw new AppHttpError('PILGRIMAGE_NOT_FOUND', 404, '순례 정보를 찾을 수 없습니다.');
    }

    return {
      id: pilgrimageId,
      number: 1,
      canonId: 'PROTESTANT_66',
      canonVersion: 'mapping-candidate-1',
      progressSchemeId: 'CHAPTER_V1',
      status: 'ACTIVE',
      startedAt: nowIso,
    };
  }

  private makeInitialProgress(pilgrimageId: string, totalUnits: number, nowIso: string): ProgressDto {
    return {
      schemaVersion: 1,
      pilgrimageId,
      projectionVersion: 1,
      completedCount: 0,
      totalUnits,
      perBookCounts: {},
      revision: 0,
      updatedAt: nowIso,
    };
  }

  async createSession(input: {
    userId: string;
    bookId: BookId;
    chapter: number;
    translationId: string;
    nowIso: string;
    expiresAtIso: string;
  }): Promise<ReadingSessionDto> {
    const sessionId = randomUUID();
    this.getUserMap(this.sessions, input.userId).set(sessionId, {
      sessionId,
      userId: input.userId,
      bookId: input.bookId,
      chapter: input.chapter,
      translationId: input.translationId,
      expiresAt: input.expiresAtIso,
    });
    return { sessionId, expiresAt: input.expiresAtIso };
  }

  async commitCompletion(input: CommitCompletionRepoInput): Promise<CommitCompletionRepoOutput> {
    const user = await this.getUserOrThrow(input.userId);
    if (user && user.status === 'DELETING') {
      throw new AppHttpError('ACCOUNT_DELETING', 403, '탈퇴 처리 중인 계정입니다.');
    }
    if (user && user.status === 'LOCKED') {
      throw new AppHttpError('ACCOUNT_LOCKED', 403, '보호 잠금 상태의 계정입니다.');
    }

    const userReceipts = this.getUserMap(this.receipts, input.userId);
    const existingReceipt = userReceipts.get(input.eventId);
    if (existingReceipt) {
      if (existingReceipt.payloadHash !== input.payloadHash) {
        throw new AppHttpError(
          'IDEMPOTENCY_CONFLICT',
          409,
          '동일한 eventId로 서로 다른 장 완료를 요청할 수 없습니다.',
        );
      }
      return { httpStatus: 200, result: existingReceipt.savedResponse };
    }

    if (input.sessionId) {
      const session = this.getUserMap(this.sessions, input.userId).get(input.sessionId);
      if (
        !session ||
        session.expiresAt <= input.nowIso ||
        session.bookId !== input.bookId ||
        session.chapter !== input.chapter ||
        session.translationId !== input.translationId
      ) {
        throw new AppHttpError(
          'INVALID_READING_SESSION',
          400,
          '유효하지 않거나 만료된 읽기 세션입니다.',
        );
      }
    }

    const pilgrimage = this.getOrCreatePilgrimage(input.userId, input.pilgrimageId, input.nowIso);
    const userProgresses = this.getUserMap(this.progresses, input.userId);
    const currentProgress =
      userProgresses.get(input.pilgrimageId) ??
      this.makeInitialProgress(input.pilgrimageId, input.totalUnits, input.nowIso);

    const progressUnitId = `${input.bookId}.${input.chapter}`;
    const completionKey = `${input.pilgrimageId}_${progressUnitId}`;
    const userCompletions = this.getUserMap(this.completions, input.userId);

    if (userCompletions.has(completionKey)) {
      const savedResponse: CompletionResultDto = {
        status: 'ALREADY_COMPLETED',
        effectiveDate: input.effectiveDate,
        progress: currentProgress,
      };
      userReceipts.set(input.eventId, {
        eventId: input.eventId,
        payloadHash: input.payloadHash,
        result: 'ALREADY_COMPLETED',
        savedResponse,
        createdAt: input.nowIso,
        expiresAt: input.receiptTtlIso,
      });
      return { httpStatus: 200, result: savedResponse };
    }

    // New chapter completion
    const prevBookCount = currentProgress.perBookCounts[input.bookId] ?? 0;
    const nextBookCount = prevBookCount + 1;
    const nextPerBookCounts = {
      ...currentProgress.perBookCounts,
      [input.bookId]: nextBookCount,
    };
    const nextProgress: ProgressDto = {
      schemaVersion: 1,
      pilgrimageId: input.pilgrimageId,
      projectionVersion: currentProgress.projectionVersion,
      completedCount: currentProgress.completedCount + 1,
      totalUnits: input.totalUnits,
      perBookCounts: nextPerBookCounts,
      lastProcessedEvent: input.eventId,
      revision: currentProgress.revision + 1,
      updatedAt: input.nowIso,
    };

    userCompletions.set(completionKey, {
      pilgrimageId: input.pilgrimageId,
      progressUnitId,
      bookId: input.bookId,
      chapter: input.chapter,
      eventId: input.eventId,
      acceptedAt: input.nowIso,
    });
    this.getUserMap(this.readingEvents, input.userId).set(input.eventId, {
      id: input.eventId,
      schemaVersion: 1,
      userId: input.userId,
      pilgrimageId: input.pilgrimageId,
      translationId: input.translationId,
      contentVersion: input.contentVersion,
      bookId: input.bookId,
      chapter: input.chapter,
      progressUnitId,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      clientOccurredAt: input.clientOccurredAt,
      receivedAt: input.nowIso,
      effectiveDate: input.effectiveDate,
      activeSeconds: input.evidence.activeSeconds,
      validationStatus: 'ACCEPTED',
      payloadHash: input.payloadHash,
    });
    userProgresses.set(input.pilgrimageId, nextProgress);

    // Sync daily activity (개인 잔디)
    const userDaily = this.getUserMap(this.dailyActivities, input.userId);
    const prevDaily = userDaily.get(input.effectiveDate);
    userDaily.set(input.effectiveDate, {
      effectiveDate: input.effectiveDate,
      acceptedCount: (prevDaily?.acceptedCount ?? 0) + 1,
      updatedAt: input.nowIso,
    });

    // Book completion check -> seal + optional item grant
    let newReward: RewardGrantDto | undefined;
    const userSeals = this.getUserMap(this.bookSeals, input.userId);
    const sealKey = `${input.pilgrimageId}_${input.bookId}`;
    if (nextBookCount >= input.totalChaptersInBook && !userSeals.has(sealKey)) {
      userSeals.set(sealKey, {
        pilgrimageId: input.pilgrimageId,
        bookId: input.bookId,
        completedAt: input.nowIso,
        triggerEventId: input.eventId,
      });

      const catalogItem = resolveBookCompletionItem(input.bookId, ITEM_CATALOG_V1);
      if (catalogItem) {
        const grantKey = buildRewardGrantKey(input.pilgrimageId, input.bookId, catalogItem.id);
        const userGrants = this.getUserMap(this.rewardGrants, input.userId);
        if (!userGrants.has(grantKey)) {
          const grant: RewardGrantDto = {
            pilgrimageId: input.pilgrimageId,
            bookId: input.bookId,
            itemId: catalogItem.id,
            triggerEventId: input.eventId,
            grantedAt: input.nowIso,
          };
          userGrants.set(grantKey, grant);
          newReward = grant;

          let totalBookSeals = 0;
          for (const seal of userSeals.values()) {
            if (seal.bookId === input.bookId) {
              totalBookSeals += 1;
            }
          }
          const tier = resolveUpgradeTier(totalBookSeals);
          const userInv = this.getUserMap(this.inventories, input.userId);
          const existingInv = userInv.get(catalogItem.id);
          userInv.set(catalogItem.id, {
            schemaVersion: 1,
            itemId: catalogItem.id,
            level: tier.level,
            cosmeticVariant: tier.variant,
            equippedSlot: existingInv?.equippedSlot ?? null,
            sourceBookId: input.bookId,
            earnedAt: existingInv?.earnedAt ?? input.nowIso,
            lastUpgradedAt: input.nowIso,
            rewardConfigVersion: REWARD_CONFIG_VERSION,
          });
        }
      }
    }

    if (nextProgress.completedCount >= input.totalUnits && pilgrimage.status === 'ACTIVE') {
      pilgrimage.status = 'COMPLETED';
      pilgrimage.completedAt = input.nowIso;
    }

    if (input.enableServerOutbox) {
      this.outbox.set(input.eventId, {
        eventId: input.eventId,
        eventType: 'COMPLETION_ACCEPTED',
        userId: input.userId,
        pilgrimageId: input.pilgrimageId,
        bookId: input.bookId,
        chapter: input.chapter,
        effectiveDate: input.effectiveDate,
        status: 'PENDING',
        attempts: 0,
        fencingToken: 0,
        nextAttemptAt: input.nowIso,
        createdAt: input.nowIso,
        expiresAt: input.outboxTtlIso,
      });
    }

    const savedResponse: CompletionResultDto = {
      status: 'ACCEPTED',
      effectiveDate: input.effectiveDate,
      progress: nextProgress,
      ...(newReward ? { newReward } : {}),
    };

    userReceipts.set(input.eventId, {
      eventId: input.eventId,
      payloadHash: input.payloadHash,
      result: 'ACCEPTED',
      savedResponse,
      createdAt: input.nowIso,
      expiresAt: input.receiptTtlIso,
    });

    return { httpStatus: 201, result: savedResponse };
  }

  async getCompletionReceipt(
    userId: string,
    eventId: string,
  ): Promise<{ status: 'ACKNOWLEDGED' | 'UNKNOWN'; savedResponse?: CompletionResultDto | undefined }> {
    const receipt = this.getUserMap(this.receipts, userId).get(eventId);
    if (!receipt) {
      return { status: 'UNKNOWN' };
    }
    return { status: 'ACKNOWLEDGED', savedResponse: receipt.savedResponse };
  }

  async getProgress(
    userId: string,
    pilgrimageId: string,
    totalUnits: number,
    nowIso: string,
  ): Promise<{ pilgrimage: PilgrimageDto; progress: ProgressDto }> {
    const pilgrimage = this.getOrCreatePilgrimage(userId, pilgrimageId, nowIso);
    const progress =
      this.getUserMap(this.progresses, userId).get(pilgrimageId) ??
      this.makeInitialProgress(pilgrimageId, totalUnits, nowIso);
    return { pilgrimage, progress };
  }

  async listDailyActivities(userId: string, limit = 90): Promise<DailyActivityDto[]> {
    const map = this.getUserMap(this.dailyActivities, userId);
    return Array.from(map.values())
      .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))
      .slice(0, limit);
  }

  async listInventoryAndSeals(userId: string): Promise<{
    items: InventoryItemDto[];
    seals: BookSealDto[];
  }> {
    return {
      items: Array.from(this.getUserMap(this.inventories, userId).values()),
      seals: Array.from(this.getUserMap(this.bookSeals, userId).values()),
    };
  }

  async getPosition(userId: string, scope: string): Promise<ReadingPositionDto | null> {
    return this.getUserMap(this.positions, userId).get(scope) ?? null;
  }

  async upsertPosition(input: {
    userId: string;
    scope: string;
    expectedRevision: number;
    position: Omit<ReadingPositionDto, 'updatedAt' | 'revision'>;
    nowIso: string;
  }): Promise<
    | { status: 'UPDATED'; position: ReadingPositionDto }
    | { status: 'CONFLICT'; current: ReadingPositionDto }
  > {
    const userPositions = this.getUserMap(this.positions, input.userId);
    const current = userPositions.get(input.scope);

    if (!current) {
      if (input.expectedRevision !== 0) {
        const placeholder: ReadingPositionDto = {
          ...input.position,
          updatedAt: input.nowIso,
          revision: 0,
        };
        return { status: 'CONFLICT', current: placeholder };
      }
      const created: ReadingPositionDto = {
        ...input.position,
        updatedAt: input.nowIso,
        revision: 1,
      };
      userPositions.set(input.scope, created);
      return { status: 'UPDATED', position: created };
    }

    if (current.revision !== input.expectedRevision) {
      return { status: 'CONFLICT', current };
    }

    const updated: ReadingPositionDto = {
      ...input.position,
      updatedAt: input.nowIso,
      revision: current.revision + 1,
    };
    userPositions.set(input.scope, updated);
    return { status: 'UPDATED', position: updated };
  }

  async rebuildProgressFromCompletions(
    userId: string,
    pilgrimageId: string,
    totalUnits: number,
    nowIso: string,
  ): Promise<ProgressDto> {
    const completions = Array.from(this.getUserMap(this.completions, userId).values()).filter(
      (c) => c.pilgrimageId === pilgrimageId,
    );

    const perBookCounts: Partial<Record<BookId, number>> = {};
    let lastEvent: string | undefined;
    let lastAcceptedAt = '';

    for (const c of completions) {
      perBookCounts[c.bookId] = (perBookCounts[c.bookId] ?? 0) + 1;
      if (c.acceptedAt >= lastAcceptedAt) {
        lastAcceptedAt = c.acceptedAt;
        lastEvent = c.eventId;
      }
    }

    return {
      schemaVersion: 1,
      pilgrimageId,
      projectionVersion: 1,
      completedCount: completions.length,
      totalUnits,
      perBookCounts,
      ...(lastEvent ? { lastProcessedEvent: lastEvent } : {}),
      revision: completions.length,
      updatedAt: nowIso,
    };
  }

  async listPilgrimages(userId: string): Promise<PilgrimageDto[]> {
    if (!this.accountRepo) {
      return [];
    }
    return Array.from(this.accountRepo.getInternalPilgrimagesForUser(userId).values()).sort(
      (a, b) => a.number - b.number,
    );
  }

  async startNextPilgrimage(input: {
    userId: string;
    nowIso: string;
  }): Promise<PilgrimageDto> {
    if (!this.accountRepo) {
      throw new AppHttpError('ACCOUNT_REPO_REQUIRED', 500, '계정 저장소를 찾을 수 없습니다.');
    }
    const user = await this.accountRepo.getUserById(input.userId);
    if (!user) {
      throw new AppHttpError('ACCOUNT_NOT_FOUND', 404, '사용자 계정을 찾을 수 없습니다.');
    }
    const pilgMap = this.accountRepo.getInternalPilgrimagesForUser(input.userId);
    const current = pilgMap.get(user.currentPilgrimageId);
    if (!current) {
      throw new AppHttpError('PILGRIMAGE_NOT_FOUND', 404, '현재 순례 정보를 찾을 수 없습니다.');
    }
    if (current.status !== 'COMPLETED') {
      throw new AppHttpError(
        'ACTIVE_PILGRIMAGE_EXISTS',
        409,
        '현재 진행 중인 순례를 완독한 뒤에 새 순례를 시작할 수 있습니다.',
      );
    }

    const nextId = randomUUID();
    const nextPilgrimage: PilgrimageDto = {
      id: nextId,
      number: current.number + 1,
      canonId: current.canonId,
      canonVersion: current.canonVersion,
      progressSchemeId: current.progressSchemeId,
      status: 'ACTIVE',
      startedAt: input.nowIso,
    };
    pilgMap.set(nextId, nextPilgrimage);
    user.currentPilgrimageId = nextId;
    user.updatedAt = input.nowIso;
    user.revision += 1;
    return nextPilgrimage;
  }

  async equipInventoryItem(input: {
    userId: string;
    itemId: string;
    slot: EquipSlot;
    equipped: boolean;
    nowIso: string;
  }): Promise<InventoryItemDto> {
    const userInv = this.getUserMap(this.inventories, input.userId);
    const target = userInv.get(input.itemId);
    if (!target) {
      throw new AppHttpError('ITEM_NOT_OWNED', 404, '보유하지 않은 장비는 장착할 수 없습니다.');
    }

    if (input.equipped) {
      for (const [id, item] of userInv.entries()) {
        if (id !== input.itemId && item.equippedSlot === input.slot) {
          userInv.set(id, { ...item, equippedSlot: null });
        }
      }
      const next: InventoryItemDto = { ...target, equippedSlot: input.slot };
      userInv.set(input.itemId, next);
      return next;
    }

    const unequipped: InventoryItemDto = { ...target, equippedSlot: null };
    userInv.set(input.itemId, unequipped);
    return unequipped;
  }

  async backfillRewardsFromLedger(input: {
    userId: string;
    catalog: readonly ItemCatalogEntry[];
    nowIso: string;
  }): Promise<BackfillResultDto> {
    const userSeals = this.getUserMap(this.bookSeals, input.userId);
    const userGrants = this.getUserMap(this.rewardGrants, input.userId);
    const userInv = this.getUserMap(this.inventories, input.userId);

    const sealCountsByBook = new Map<BookId, number>();
    for (const seal of userSeals.values()) {
      sealCountsByBook.set(seal.bookId, (sealCountsByBook.get(seal.bookId) ?? 0) + 1);
    }

    const granted: RewardGrantDto[] = [];
    let skippedExisting = 0;

    for (const seal of userSeals.values()) {
      const matchingItems = input.catalog.filter((item) => item.sourceBookId === seal.bookId);
      for (const item of matchingItems) {
        const grantKey = buildRewardGrantKey(seal.pilgrimageId, seal.bookId, item.id);
        if (userGrants.has(grantKey)) {
          skippedExisting += 1;
          continue;
        }
        const grant: RewardGrantDto = {
          pilgrimageId: seal.pilgrimageId,
          bookId: seal.bookId,
          itemId: item.id,
          triggerEventId: seal.triggerEventId,
          grantedAt: input.nowIso,
        };
        userGrants.set(grantKey, grant);
        granted.push(grant);

        const totalSeals = sealCountsByBook.get(seal.bookId) ?? 1;
        const tier = resolveUpgradeTier(totalSeals);
        const existingInv = userInv.get(item.id);
        userInv.set(item.id, {
          schemaVersion: 1,
          itemId: item.id,
          level: tier.level,
          cosmeticVariant: tier.variant,
          equippedSlot: existingInv?.equippedSlot ?? null,
          sourceBookId: seal.bookId,
          earnedAt: existingInv?.earnedAt ?? input.nowIso,
          lastUpgradedAt: input.nowIso,
          rewardConfigVersion: REWARD_CONFIG_VERSION,
        });
      }
    }

    return { granted, skippedExisting };
  }

  async acquirePendingLease(
    workerId: string,
    nowIso: string,
    leaseMs: number,
  ): Promise<OutboxLease | null> {
    for (const event of this.outbox.values()) {
      if (
        (event.status === 'PENDING' || event.status === 'LEASED') &&
        event.nextAttemptAt <= nowIso
      ) {
        const nextToken = event.fencingToken + 1;
        const nextAttemptAt = new Date(Date.parse(nowIso) + leaseMs).toISOString();
        const updated: ServerOutboxEventDto = {
          ...event,
          status: 'LEASED',
          leaseOwner: workerId,
          fencingToken: nextToken,
          attempts: event.attempts + 1,
          nextAttemptAt,
        };
        this.outbox.set(event.eventId, updated);
        return {
          eventId: event.eventId,
          leaseOwner: workerId,
          fencingToken: nextToken,
          payload: updated,
        };
      }
    }
    return null;
  }

  async markDone(lease: OutboxLease, _nowIso: string): Promise<void> {
    const event = this.outbox.get(lease.eventId);
    if (!event || event.status !== 'LEASED' || event.fencingToken !== lease.fencingToken) {
      throw new AppHttpError('LEASE_CONFLICT', 409, 'Outbox lease 토큰이 일치하지 않습니다.');
    }
    this.outbox.set(lease.eventId, { ...event, status: 'DONE' });
  }

  async markFailed(
    lease: OutboxLease,
    errorMessage: string,
    nextAttemptAt: string,
    maxAttempts: number,
  ): Promise<void> {
    const event = this.outbox.get(lease.eventId);
    if (!event || event.status !== 'LEASED' || event.fencingToken !== lease.fencingToken) {
      throw new AppHttpError('LEASE_CONFLICT', 409, 'Outbox lease 토큰이 일치하지 않습니다.');
    }
    const dead = event.attempts >= maxAttempts;
    this.outbox.set(lease.eventId, {
      ...event,
      status: dead ? 'DEAD' : 'PENDING',
      nextAttemptAt,
      lastError: errorMessage,
    });
  }

  async listAllForDiagnostics(): Promise<ServerOutboxEventDto[]> {
    return Array.from(this.outbox.values());
  }

  purgeUserData(userId: string): number {
    let deleted = 0;
    const perUserMaps: Array<Map<string, Map<string, unknown>>> = [
      this.sessions,
      this.receipts,
      this.completions,
      this.readingEvents,
      this.progresses,
      this.dailyActivities,
      this.bookSeals,
      this.rewardGrants,
      this.inventories,
      this.positions,
    ];
    for (const store of perUserMaps) {
      const userMap = store.get(userId);
      if (userMap) {
        deleted += userMap.size;
        store.delete(userId);
      }
    }
    for (const [eventId, event] of this.outbox.entries()) {
      if (event.userId === userId) {
        this.outbox.delete(eventId);
        deleted += 1;
      }
    }
    return deleted;
  }

  countUserData(userId: string): number {
    let remaining = 0;
    const perUserMaps: Array<Map<string, Map<string, unknown>>> = [
      this.sessions,
      this.receipts,
      this.completions,
      this.readingEvents,
      this.progresses,
      this.dailyActivities,
      this.bookSeals,
      this.rewardGrants,
      this.inventories,
      this.positions,
    ];
    for (const store of perUserMaps) {
      remaining += store.get(userId)?.size ?? 0;
    }
    for (const event of this.outbox.values()) {
      if (event.userId === userId) {
        remaining += 1;
      }
    }
    return remaining;
  }

  purgeExpiredOutbox(nowIso: string): number {
    let deleted = 0;
    for (const [eventId, event] of this.outbox.entries()) {
      if (event.expiresAt <= nowIso) {
        this.outbox.delete(eventId);
        deleted += 1;
      }
    }
    return deleted;
  }
}
