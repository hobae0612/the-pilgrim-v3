import {
  ITEM_CATALOG_V1,
  KRV1961_RIGHTS_MATRIX,
  PILGRIMAGE_STAGES_V1,
  PROTESTANT_66_PROGRESS_SCHEME_V1,
  type ProgressScheme,
} from '@pilgrim/config';
import { formatEffectiveDateSeoul, resolvePilgrimMapPosition } from '@pilgrim/game-core';
import type {
  BookId,
  CommitCompletionRepoOutput,
  CompletionReceiptResponse,
  CompletionRequest,
  CreateReadingSessionRequest,
  InventoryItemDto,
  MeInventoryResponse,
  MeProgressResponse,
  PilgrimageDto,
  PilgrimageListResponse,
  ReadingPositionDto,
  ReadingRepository,
  ReadingSessionResponse,
  UpsertReadingPositionRequest,
} from '@pilgrim/types';
import { AppHttpError } from '../errors.ts';
import { sha256Hex } from '../security/recovery-crypto.ts';

const SESSION_TTL_MS = 30 * 60_000;
const RECEIPT_TTL_MS = 30 * 86_400_000;
const OUTBOX_TTL_MS = 7 * 86_400_000;
const DEFAULT_MIN_ACTIVE_SECONDS = 5;

export interface ReadingServiceOptions {
  readingRepo: ReadingRepository;
  progressScheme?: ProgressScheme | undefined;
  minActiveSeconds?: number | undefined;
  enableServerOutbox?: boolean | undefined;
  now?: (() => Date) | undefined;
}

export class ReadingService {
  private readonly readingRepo: ReadingRepository;
  private readonly progressScheme: ProgressScheme;
  private readonly minActiveSeconds: number;
  private readonly enableServerOutbox: boolean;
  private readonly now: () => Date;

  constructor(options: ReadingServiceOptions) {
    this.readingRepo = options.readingRepo;
    this.progressScheme = options.progressScheme ?? PROTESTANT_66_PROGRESS_SCHEME_V1;
    this.minActiveSeconds = options.minActiveSeconds ?? DEFAULT_MIN_ACTIVE_SECONDS;
    this.enableServerOutbox =
      options.enableServerOutbox ?? process.env['PILGRIM_ENABLE_SERVER_OUTBOX'] === 'true';
    this.now = options.now ?? (() => new Date());
  }

  private assertValidTranslationAndChapter(translationId: string, bookId: BookId, chapter: number): number {
    if (translationId !== KRV1961_RIGHTS_MATRIX.translationId) {
      throw new AppHttpError('UNSUPPORTED_TRANSLATION', 400, '지원하지 않는 번역본입니다.');
    }
    if (!KRV1961_RIGHTS_MATRIX.readerAllowed) {
      throw new AppHttpError('BIBLE_READER_DISABLED', 403, '현재 번역본 읽기 권한이 비활성화되어 있습니다.');
    }
    const totalChaptersInBook = this.progressScheme.chapterCountsByBook[bookId];
    if (!totalChaptersInBook || chapter < 1 || chapter > totalChaptersInBook) {
      throw new AppHttpError(
        'INVALID_CHAPTER',
        400,
        `유효하지 않은 장 번호입니다 (${bookId} ${chapter}장).`,
      );
    }
    return totalChaptersInBook;
  }

  async createSession(
    userId: string,
    payload: CreateReadingSessionRequest,
  ): Promise<ReadingSessionResponse> {
    this.assertValidTranslationAndChapter(payload.translationId, payload.bookId, payload.chapter);
    const nowDate = this.now();
    const nowIso = nowDate.toISOString();
    const expiresAtIso = new Date(nowDate.getTime() + SESSION_TTL_MS).toISOString();

    return this.readingRepo.createSession({
      userId,
      bookId: payload.bookId,
      chapter: payload.chapter,
      translationId: payload.translationId,
      nowIso,
      expiresAtIso,
    });
  }

  async commitCompletion(
    userId: string,
    payload: CompletionRequest,
  ): Promise<CommitCompletionRepoOutput> {
    const totalChaptersInBook = this.assertValidTranslationAndChapter(
      payload.translationId,
      payload.bookId,
      payload.chapter,
    );

    if (
      !payload.evidence.endReached ||
      payload.evidence.activeSeconds < this.minActiveSeconds
    ) {
      throw new AppHttpError(
        'INSUFFICIENT_READING_EVIDENCE',
        400,
        `장 완료 기준(끝까지 읽기 및 최소 ${this.minActiveSeconds}초 활성 읽기)을 충족해 주세요.`,
      );
    }

    const nowDate = this.now();
    const nowIso = nowDate.toISOString();
    const effectiveDate = formatEffectiveDateSeoul(nowDate);
    const receiptTtlIso = new Date(nowDate.getTime() + RECEIPT_TTL_MS).toISOString();
    const outboxTtlIso = new Date(nowDate.getTime() + OUTBOX_TTL_MS).toISOString();

    const payloadHash = sha256Hex(
      JSON.stringify({
        pilgrimageId: payload.pilgrimageId,
        translationId: payload.translationId,
        contentVersion: payload.contentVersion,
        bookId: payload.bookId,
        chapter: payload.chapter,
      }),
    );

    return this.readingRepo.commitCompletion({
      ...payload,
      userId,
      payloadHash,
      effectiveDate,
      nowIso,
      receiptTtlIso,
      outboxTtlIso,
      totalUnits: this.progressScheme.totalUnits,
      totalChaptersInBook,
      enableServerOutbox: this.enableServerOutbox,
    });
  }

  async getCompletionReceipt(
    userId: string,
    eventId: string,
  ): Promise<CompletionReceiptResponse> {
    return this.readingRepo.getCompletionReceipt(userId, eventId);
  }

  async getMyProgress(
    userId: string,
    pilgrimageId: string,
  ): Promise<MeProgressResponse> {
    const nowIso = this.now().toISOString();
    const [{ pilgrimage, progress }, recentActivities] = await Promise.all([
      this.readingRepo.getProgress(userId, pilgrimageId, this.progressScheme.totalUnits, nowIso),
      this.readingRepo.listDailyActivities(userId, 90),
    ]);

    const mapPos = resolvePilgrimMapPosition(
      progress.completedCount,
      progress.totalUnits,
      PILGRIMAGE_STAGES_V1,
    );

    return {
      pilgrimage,
      progress,
      stage: mapPos.currentStage,
      recentActivities,
    };
  }

  async getMyInventory(userId: string): Promise<MeInventoryResponse> {
    return this.readingRepo.listInventoryAndSeals(userId);
  }

  async getReadingPosition(userId: string, scope = 'default'): Promise<ReadingPositionDto | null> {
    return this.readingRepo.getPosition(userId, scope);
  }

  async upsertReadingPosition(
    userId: string,
    payload: UpsertReadingPositionRequest,
    scope = 'default',
  ): Promise<ReadingPositionDto> {
    this.assertValidTranslationAndChapter(
      payload.position.translationId,
      payload.position.bookId,
      payload.position.chapter,
    );

    const nowIso = this.now().toISOString();
    const result = await this.readingRepo.upsertPosition({
      userId,
      scope,
      expectedRevision: payload.expectedRevision,
      position: payload.position,
      nowIso,
    });

    if (result.status === 'CONFLICT') {
      throw new AppHttpError(
        'SYNC_CONFLICT',
        409,
        '다른 기기의 읽기 위치 변경을 확인해 주세요.',
      );
    }

    return result.position;
  }

  async listPilgrimages(userId: string, currentPilgrimageId: string): Promise<PilgrimageListResponse> {
    const pilgrimages = await this.readingRepo.listPilgrimages(userId);
    return { pilgrimages, currentPilgrimageId };
  }

  async startNextPilgrimage(userId: string): Promise<PilgrimageDto> {
    return this.readingRepo.startNextPilgrimage({
      userId,
      nowIso: this.now().toISOString(),
    });
  }

  async equipInventoryItem(
    userId: string,
    itemId: string,
    equipped: boolean,
  ): Promise<InventoryItemDto> {
    const catalogItem = ITEM_CATALOG_V1.find((entry) => entry.id === itemId);
    if (!catalogItem) {
      throw new AppHttpError('ITEM_NOT_FOUND', 404, '카탈로그에 존재하지 않는 장비입니다.');
    }
    return this.readingRepo.equipInventoryItem({
      userId,
      itemId,
      slot: catalogItem.slot,
      equipped,
      nowIso: this.now().toISOString(),
    });
  }
}
