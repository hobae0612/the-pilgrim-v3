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
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { AppHttpError } from '../errors.ts';
import { getOrInitFirebaseAdminApp } from '../security/auth-adapter.ts';

interface StoredSessionDoc {
  sessionId: string;
  userId: string;
  bookId: BookId;
  chapter: number;
  translationId: string;
  expiresAt: string;
}

interface StoredReceiptDoc {
  eventId: string;
  payloadHash: string;
  result: 'ACCEPTED' | 'ALREADY_COMPLETED';
  savedResponse: CompletionResultDto;
  createdAt: string;
  expiresAt: string;
}

interface StoredCompletionDoc {
  pilgrimageId: string;
  progressUnitId: string;
  bookId: BookId;
  chapter: number;
  eventId: string;
  acceptedAt: string;
}

export class FirestoreReadingRepository
  implements ReadingRepository, ServerOutboxRepository
{
  private readonly db: Firestore;

  constructor(options: { environment: string; firestore?: Firestore | undefined }) {
    if (options.firestore) {
      this.db = options.firestore;
    } else {
      const app = getOrInitFirebaseAdminApp(options.environment);
      this.db = getFirestore(app);
    }
  }

  private userRef(userId: string) {
    return this.db.collection('users').doc(userId);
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
    const doc: StoredSessionDoc = {
      sessionId,
      userId: input.userId,
      bookId: input.bookId,
      chapter: input.chapter,
      translationId: input.translationId,
      expiresAt: input.expiresAtIso,
    };
    await this.userRef(input.userId).collection('readingSessions').doc(sessionId).set(doc);
    return { sessionId, expiresAt: input.expiresAtIso };
  }

  async commitCompletion(input: CommitCompletionRepoInput): Promise<CommitCompletionRepoOutput> {
    return this.db.runTransaction(async (tx) => {
      const uRef = this.userRef(input.userId);
      const receiptRef = uRef.collection('eventReceipts').doc(input.eventId);
      const progressUnitId = `${input.bookId}.${input.chapter}`;
      const completionKey = `${input.pilgrimageId}_${progressUnitId}`;
      const completionRef = uRef.collection('completions').doc(completionKey);
      const pilgrimageRef = uRef.collection('pilgrimages').doc(input.pilgrimageId);
      const progressRef = uRef.collection('progress').doc(input.pilgrimageId);
      const dailyRef = uRef.collection('dailyActivities').doc(input.effectiveDate);
      const sealKey = `${input.pilgrimageId}_${input.bookId}`;
      const sealRef = uRef.collection('bookSeals').doc(sealKey);
      const existingBookSealsQuery = uRef
        .collection('bookSeals')
        .where('bookId', '==', input.bookId);

      const catalogItem = resolveBookCompletionItem(input.bookId, ITEM_CATALOG_V1);
      const grantKey = catalogItem
        ? buildRewardGrantKey(input.pilgrimageId, input.bookId, catalogItem.id)
        : null;
      const rewardGrantRef = grantKey ? uRef.collection('rewardGrants').doc(grantKey) : null;
      const inventoryRef = catalogItem ? uRef.collection('inventory').doc(catalogItem.id) : null;
      const sessionRef = input.sessionId
        ? uRef.collection('readingSessions').doc(input.sessionId)
        : null;

      // Mandatory read-before-write in Firestore transaction
      const [
        userSnap,
        receiptSnap,
        completionSnap,
        pilgrimageSnap,
        progressSnap,
        dailySnap,
        sealSnap,
        existingBookSealsSnap,
        rewardGrantSnap,
        inventorySnap,
        sessionSnap,
      ] = await Promise.all([
        tx.get(uRef),
        tx.get(receiptRef),
        tx.get(completionRef),
        tx.get(pilgrimageRef),
        tx.get(progressRef),
        tx.get(dailyRef),
        tx.get(sealRef),
        tx.get(existingBookSealsQuery),
        rewardGrantRef ? tx.get(rewardGrantRef) : Promise.resolve(null),
        inventoryRef ? tx.get(inventoryRef) : Promise.resolve(null),
        sessionRef ? tx.get(sessionRef) : Promise.resolve(null),
      ]);

      if (!userSnap.exists) {
        throw new AppHttpError('ACCOUNT_NOT_FOUND', 404, '사용자 계정을 찾을 수 없습니다.');
      }
      const user = userSnap.data() as UserDto;
      if (user.status === 'DELETING') {
        throw new AppHttpError('ACCOUNT_DELETING', 403, '탈퇴 처리 중인 계정입니다.');
      }
      if (user.status === 'LOCKED') {
        throw new AppHttpError('ACCOUNT_LOCKED', 403, '보호 잠금 상태의 계정입니다.');
      }

      if (receiptSnap.exists) {
        const receipt = receiptSnap.data() as StoredReceiptDoc;
        if (receipt.payloadHash !== input.payloadHash) {
          throw new AppHttpError(
            'IDEMPOTENCY_CONFLICT',
            409,
            '동일한 eventId로 서로 다른 장 완료를 요청할 수 없습니다.',
          );
        }
        return { httpStatus: 200, result: receipt.savedResponse };
      }

      if (sessionRef) {
        const sessionData = sessionSnap?.exists ? (sessionSnap.data() as StoredSessionDoc) : null;
        if (
          !sessionData ||
          sessionData.expiresAt <= input.nowIso ||
          sessionData.bookId !== input.bookId ||
          sessionData.chapter !== input.chapter ||
          sessionData.translationId !== input.translationId
        ) {
          throw new AppHttpError(
            'INVALID_READING_SESSION',
            400,
            '유효하지 않거나 만료된 읽기 세션입니다.',
          );
        }
      }

      if (!pilgrimageSnap.exists) {
        throw new AppHttpError('PILGRIMAGE_NOT_FOUND', 404, '순례 정보를 찾을 수 없습니다.');
      }
      const pilgrimage = pilgrimageSnap.data() as PilgrimageDto;
      const currentProgress = progressSnap.exists
        ? (progressSnap.data() as ProgressDto)
        : this.makeInitialProgress(input.pilgrimageId, input.totalUnits, input.nowIso);

      if (completionSnap.exists) {
        const savedResponse: CompletionResultDto = {
          status: 'ALREADY_COMPLETED',
          effectiveDate: input.effectiveDate,
          progress: currentProgress,
        };
        const alreadyReceipt: StoredReceiptDoc = {
          eventId: input.eventId,
          payloadHash: input.payloadHash,
          result: 'ALREADY_COMPLETED',
          savedResponse,
          createdAt: input.nowIso,
          expiresAt: input.receiptTtlIso,
        };
        tx.set(receiptRef, alreadyReceipt);
        return { httpStatus: 200, result: savedResponse };
      }

      // Compute next state & perform atomic writes
      const prevBookCount = currentProgress.perBookCounts[input.bookId] ?? 0;
      const nextBookCount = prevBookCount + 1;
      const nextProgress: ProgressDto = {
        schemaVersion: 1,
        pilgrimageId: input.pilgrimageId,
        projectionVersion: currentProgress.projectionVersion,
        completedCount: currentProgress.completedCount + 1,
        totalUnits: input.totalUnits,
        perBookCounts: {
          ...currentProgress.perBookCounts,
          [input.bookId]: nextBookCount,
        },
        lastProcessedEvent: input.eventId,
        revision: currentProgress.revision + 1,
        updatedAt: input.nowIso,
      };

      const completionDoc: StoredCompletionDoc = {
        pilgrimageId: input.pilgrimageId,
        progressUnitId,
        bookId: input.bookId,
        chapter: input.chapter,
        eventId: input.eventId,
        acceptedAt: input.nowIso,
      };

      tx.set(completionRef, completionDoc);
      tx.set(uRef.collection('readingEvents').doc(input.eventId), {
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
      tx.set(progressRef, nextProgress);

      const prevDailyCount = dailySnap.exists
        ? ((dailySnap.data() as DailyActivityDto).acceptedCount ?? 0)
        : 0;
      const nextDaily: DailyActivityDto = {
        effectiveDate: input.effectiveDate,
        acceptedCount: prevDailyCount + 1,
        updatedAt: input.nowIso,
      };
      tx.set(dailyRef, nextDaily);

      let newReward: RewardGrantDto | undefined;
      if (nextBookCount >= input.totalChaptersInBook && !sealSnap.exists) {
        const sealDoc: BookSealDto = {
          pilgrimageId: input.pilgrimageId,
          bookId: input.bookId,
          completedAt: input.nowIso,
          triggerEventId: input.eventId,
        };
        tx.set(sealRef, sealDoc);

        if (catalogItem && rewardGrantRef && inventoryRef && !rewardGrantSnap?.exists) {
          const grant: RewardGrantDto = {
            pilgrimageId: input.pilgrimageId,
            bookId: input.bookId,
            itemId: catalogItem.id,
            triggerEventId: input.eventId,
            grantedAt: input.nowIso,
          };
          tx.set(rewardGrantRef, grant);
          newReward = grant;

          const totalBookSeals = existingBookSealsSnap.size + 1;
          const tier = resolveUpgradeTier(totalBookSeals);
          const existingInv = inventorySnap?.exists
            ? (inventorySnap.data() as InventoryItemDto)
            : null;
          const nextInventory: InventoryItemDto = {
            schemaVersion: 1,
            itemId: catalogItem.id,
            level: tier.level,
            cosmeticVariant: tier.variant,
            equippedSlot: existingInv?.equippedSlot ?? null,
            sourceBookId: input.bookId,
            earnedAt: existingInv?.earnedAt ?? input.nowIso,
            lastUpgradedAt: input.nowIso,
            rewardConfigVersion: REWARD_CONFIG_VERSION,
          };
          tx.set(inventoryRef, nextInventory);
        }
      }

      if (nextProgress.completedCount >= input.totalUnits && pilgrimage.status === 'ACTIVE') {
        tx.update(pilgrimageRef, {
          status: 'COMPLETED',
          completedAt: input.nowIso,
        });
      }

      if (input.enableServerOutbox) {
        const outboxDoc: ServerOutboxEventDto = {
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
        };
        tx.set(this.db.collection('serverOutbox').doc(input.eventId), outboxDoc);
      }

      const savedResponse: CompletionResultDto = {
        status: 'ACCEPTED',
        effectiveDate: input.effectiveDate,
        progress: nextProgress,
        ...(newReward ? { newReward } : {}),
      };
      const acceptedReceipt: StoredReceiptDoc = {
        eventId: input.eventId,
        payloadHash: input.payloadHash,
        result: 'ACCEPTED',
        savedResponse,
        createdAt: input.nowIso,
        expiresAt: input.receiptTtlIso,
      };
      tx.set(receiptRef, acceptedReceipt);

      return { httpStatus: 201, result: savedResponse };
    });
  }

  async getCompletionReceipt(
    userId: string,
    eventId: string,
  ): Promise<{ status: 'ACKNOWLEDGED' | 'UNKNOWN'; savedResponse?: CompletionResultDto | undefined }> {
    const snap = await this.userRef(userId).collection('eventReceipts').doc(eventId).get();
    if (!snap.exists) {
      return { status: 'UNKNOWN' };
    }
    const receipt = snap.data() as StoredReceiptDoc;
    return { status: 'ACKNOWLEDGED', savedResponse: receipt.savedResponse };
  }

  async getProgress(
    userId: string,
    pilgrimageId: string,
    totalUnits: number,
    nowIso: string,
  ): Promise<{ pilgrimage: PilgrimageDto; progress: ProgressDto }> {
    const uRef = this.userRef(userId);
    const [pilgrimageSnap, progressSnap] = await Promise.all([
      uRef.collection('pilgrimages').doc(pilgrimageId).get(),
      uRef.collection('progress').doc(pilgrimageId).get(),
    ]);

    if (!pilgrimageSnap.exists) {
      throw new AppHttpError('PILGRIMAGE_NOT_FOUND', 404, '순례 정보를 찾을 수 없습니다.');
    }

    const pilgrimage = pilgrimageSnap.data() as PilgrimageDto;
    const progress = progressSnap.exists
      ? (progressSnap.data() as ProgressDto)
      : this.makeInitialProgress(pilgrimageId, totalUnits, nowIso);

    return { pilgrimage, progress };
  }

  async listDailyActivities(userId: string, limit = 90): Promise<DailyActivityDto[]> {
    const snap = await this.userRef(userId)
      .collection('dailyActivities')
      .orderBy('effectiveDate', 'desc')
      .limit(limit)
      .get();

    return snap.docs.map((doc) => doc.data() as DailyActivityDto);
  }

  async listInventoryAndSeals(userId: string): Promise<{
    items: InventoryItemDto[];
    seals: BookSealDto[];
  }> {
    const uRef = this.userRef(userId);
    const [invSnap, sealsSnap] = await Promise.all([
      uRef.collection('inventory').get(),
      uRef.collection('bookSeals').get(),
    ]);

    return {
      items: invSnap.docs.map((d) => d.data() as InventoryItemDto),
      seals: sealsSnap.docs.map((d) => d.data() as BookSealDto),
    };
  }

  async getPosition(userId: string, scope: string): Promise<ReadingPositionDto | null> {
    const snap = await this.userRef(userId).collection('positions').doc(scope).get();
    if (!snap.exists) {
      return null;
    }
    return snap.data() as ReadingPositionDto;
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
    const posRef = this.userRef(input.userId).collection('positions').doc(input.scope);

    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(posRef);
      if (!snap.exists) {
        if (input.expectedRevision !== 0) {
          return {
            status: 'CONFLICT',
            current: { ...input.position, updatedAt: input.nowIso, revision: 0 },
          };
        }
        const created: ReadingPositionDto = {
          ...input.position,
          updatedAt: input.nowIso,
          revision: 1,
        };
        tx.set(posRef, created);
        return { status: 'UPDATED', position: created };
      }

      const current = snap.data() as ReadingPositionDto;
      if (current.revision !== input.expectedRevision) {
        return { status: 'CONFLICT', current };
      }

      const updated: ReadingPositionDto = {
        ...input.position,
        updatedAt: input.nowIso,
        revision: current.revision + 1,
      };
      tx.set(posRef, updated);
      return { status: 'UPDATED', position: updated };
    });
  }

  async rebuildProgressFromCompletions(
    userId: string,
    pilgrimageId: string,
    totalUnits: number,
    nowIso: string,
  ): Promise<ProgressDto> {
    const snap = await this.userRef(userId)
      .collection('completions')
      .where('pilgrimageId', '==', pilgrimageId)
      .get();

    const perBookCounts: Partial<Record<BookId, number>> = {};
    let lastEvent: string | undefined;
    let lastAcceptedAt = '';

    for (const doc of snap.docs) {
      const comp = doc.data() as StoredCompletionDoc;
      perBookCounts[comp.bookId] = (perBookCounts[comp.bookId] ?? 0) + 1;
      if (comp.acceptedAt >= lastAcceptedAt) {
        lastAcceptedAt = comp.acceptedAt;
        lastEvent = comp.eventId;
      }
    }

    return {
      schemaVersion: 1,
      pilgrimageId,
      projectionVersion: 1,
      completedCount: snap.size,
      totalUnits,
      perBookCounts,
      ...(lastEvent ? { lastProcessedEvent: lastEvent } : {}),
      revision: snap.size,
      updatedAt: nowIso,
    };
  }

  async listPilgrimages(userId: string): Promise<PilgrimageDto[]> {
    const snap = await this.userRef(userId)
      .collection('pilgrimages')
      .orderBy('number', 'asc')
      .get();
    return snap.docs.map((doc) => doc.data() as PilgrimageDto);
  }

  async startNextPilgrimage(input: {
    userId: string;
    nowIso: string;
  }): Promise<PilgrimageDto> {
    return this.db.runTransaction(async (tx) => {
      const uRef = this.userRef(input.userId);
      const userSnap = await tx.get(uRef);
      if (!userSnap.exists) {
        throw new AppHttpError('ACCOUNT_NOT_FOUND', 404, '사용자 계정을 찾을 수 없습니다.');
      }
      const user = userSnap.data() as UserDto;
      const currentPilgRef = uRef.collection('pilgrimages').doc(user.currentPilgrimageId);
      const currentPilgSnap = await tx.get(currentPilgRef);
      if (!currentPilgSnap.exists) {
        throw new AppHttpError('PILGRIMAGE_NOT_FOUND', 404, '현재 순례 정보를 찾을 수 없습니다.');
      }
      const current = currentPilgSnap.data() as PilgrimageDto;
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
      tx.set(uRef.collection('pilgrimages').doc(nextId), nextPilgrimage);
      tx.update(uRef, {
        currentPilgrimageId: nextId,
        updatedAt: input.nowIso,
        revision: user.revision + 1,
      });
      return nextPilgrimage;
    });
  }

  async equipInventoryItem(input: {
    userId: string;
    itemId: string;
    slot: EquipSlot;
    equipped: boolean;
    nowIso: string;
  }): Promise<InventoryItemDto> {
    return this.db.runTransaction(async (tx) => {
      const invCol = this.userRef(input.userId).collection('inventory');
      const targetRef = invCol.doc(input.itemId);
      const slotQuery = invCol.where('equippedSlot', '==', input.slot);

      const [targetSnap, slotSnap] = await Promise.all([
        tx.get(targetRef),
        input.equipped ? tx.get(slotQuery) : Promise.resolve(null),
      ]);

      if (!targetSnap.exists) {
        throw new AppHttpError('ITEM_NOT_OWNED', 404, '보유하지 않은 장비는 장착할 수 없습니다.');
      }

      const target = targetSnap.data() as InventoryItemDto;
      if (input.equipped) {
        if (slotSnap) {
          for (const doc of slotSnap.docs) {
            if (doc.id !== input.itemId) {
              tx.update(doc.ref, { equippedSlot: null });
            }
          }
        }
        tx.update(targetRef, { equippedSlot: input.slot });
        return { ...target, equippedSlot: input.slot };
      }

      tx.update(targetRef, { equippedSlot: null });
      return { ...target, equippedSlot: null };
    });
  }

  async backfillRewardsFromLedger(input: {
    userId: string;
    catalog: readonly ItemCatalogEntry[];
    nowIso: string;
  }): Promise<BackfillResultDto> {
    return this.db.runTransaction(async (tx) => {
      const uRef = this.userRef(input.userId);
      const [sealsSnap, grantsSnap, invSnap] = await Promise.all([
        tx.get(uRef.collection('bookSeals')),
        tx.get(uRef.collection('rewardGrants')),
        tx.get(uRef.collection('inventory')),
      ]);

      const seals = sealsSnap.docs.map((d) => d.data() as BookSealDto);
      const existingGrantKeys = new Set(grantsSnap.docs.map((d) => d.id));
      const invMap = new Map<string, InventoryItemDto>(
        invSnap.docs.map((d) => [d.id, d.data() as InventoryItemDto]),
      );

      const sealCountsByBook = new Map<BookId, number>();
      for (const seal of seals) {
        sealCountsByBook.set(seal.bookId, (sealCountsByBook.get(seal.bookId) ?? 0) + 1);
      }

      const granted: RewardGrantDto[] = [];
      let skippedExisting = 0;

      for (const seal of seals) {
        const matchingItems = input.catalog.filter((item) => item.sourceBookId === seal.bookId);
        for (const item of matchingItems) {
          const grantKey = buildRewardGrantKey(seal.pilgrimageId, seal.bookId, item.id);
          if (existingGrantKeys.has(grantKey)) {
            skippedExisting += 1;
            continue;
          }
          existingGrantKeys.add(grantKey);

          const grant: RewardGrantDto = {
            pilgrimageId: seal.pilgrimageId,
            bookId: seal.bookId,
            itemId: item.id,
            triggerEventId: seal.triggerEventId,
            grantedAt: input.nowIso,
          };
          tx.set(uRef.collection('rewardGrants').doc(grantKey), grant);
          granted.push(grant);

          const totalSeals = sealCountsByBook.get(seal.bookId) ?? 1;
          const tier = resolveUpgradeTier(totalSeals);
          const existingInv = invMap.get(item.id);
          const nextInv: InventoryItemDto = {
            schemaVersion: 1,
            itemId: item.id,
            level: tier.level,
            cosmeticVariant: tier.variant,
            equippedSlot: existingInv?.equippedSlot ?? null,
            sourceBookId: seal.bookId,
            earnedAt: existingInv?.earnedAt ?? input.nowIso,
            lastUpgradedAt: input.nowIso,
            rewardConfigVersion: REWARD_CONFIG_VERSION,
          };
          invMap.set(item.id, nextInv);
          tx.set(uRef.collection('inventory').doc(item.id), nextInv);
        }
      }

      return { granted, skippedExisting };
    });
  }

  async acquirePendingLease(
    workerId: string,
    nowIso: string,
    leaseMs: number,
  ): Promise<OutboxLease | null> {
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(
        this.db
          .collection('serverOutbox')
          .where('status', '==', 'PENDING')
          .where('nextAttemptAt', '<=', nowIso)
          .limit(1),
      );
      const doc = snap.docs[0];
      if (!doc) {
        return null;
      }

      const event = doc.data() as ServerOutboxEventDto;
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
      tx.set(doc.ref, updated);
      return {
        eventId: event.eventId,
        leaseOwner: workerId,
        fencingToken: nextToken,
        payload: updated,
      };
    });
  }

  async markDone(lease: OutboxLease, _nowIso: string): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('serverOutbox').doc(lease.eventId);
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new AppHttpError('OUTBOX_NOT_FOUND', 404, 'Outbox 이벤트를 찾을 수 없습니다.');
      }
      const event = snap.data() as ServerOutboxEventDto;
      if (event.status !== 'LEASED' || event.fencingToken !== lease.fencingToken) {
        throw new AppHttpError('LEASE_CONFLICT', 409, 'Outbox lease 토큰이 일치하지 않습니다.');
      }
      tx.update(ref, { status: 'DONE' });
    });
  }

  async markFailed(
    lease: OutboxLease,
    errorMessage: string,
    nextAttemptAt: string,
    maxAttempts: number,
  ): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('serverOutbox').doc(lease.eventId);
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new AppHttpError('OUTBOX_NOT_FOUND', 404, 'Outbox 이벤트를 찾을 수 없습니다.');
      }
      const event = snap.data() as ServerOutboxEventDto;
      if (event.status !== 'LEASED' || event.fencingToken !== lease.fencingToken) {
        throw new AppHttpError('LEASE_CONFLICT', 409, 'Outbox lease 토큰이 일치하지 않습니다.');
      }
      const dead = event.attempts >= maxAttempts;
      tx.update(ref, {
        status: dead ? 'DEAD' : 'PENDING',
        nextAttemptAt,
        lastError: errorMessage,
      });
    });
  }

  async listAllForDiagnostics(): Promise<ServerOutboxEventDto[]> {
    const snap = await this.db.collection('serverOutbox').get();
    return snap.docs.map((doc) => doc.data() as ServerOutboxEventDto);
  }
}
