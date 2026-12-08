import type {
  ApprovedIdentityDto,
  AuditLogDto,
  BackfillResultDto,
  BibleCatalogResponse,
  BibleDeliveryMode,
  BookId,
  BookSealDto,
  ChapterDocumentDto,
  ChurchDto,
  ChurchMembershipDto,
  CompletionRequest,
  CompletionResultDto,
  DailyActivityDto,
  DeletionJobDto,
  DeletionStep,
  DeletionTombstoneDto,
  EquipSlot,
  HighlightDto,
  InventoryItemDto,
  ItemCatalogEntry,
  PageRequest,
  PilgrimageDto,
  ProgressDto,
  PublicRankingListResponse,
  ReadingPositionDto,
  SeasonContributionDto,
  SecurityEventDto,
  ServerOutboxEventDto,
  TtlCleanupReportDto,
  UserDto,
} from './domain.ts';

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ConsentSnapshot {
  policyVersion: string;
  items: Record<string, boolean>;
  grantedAt: string;
  noticeRef: string;
}

export interface AuthIdentityRecord {
  firebaseUid: string;
  userId: string;
  provider: string;
  status: 'ACTIVE' | 'MOVED' | 'DELETING';
  movedTo?: string | undefined;
  updatedAt: string;
}

export interface AccountSecurityProfile {
  approvedIdentities: ApprovedIdentityDto[];
  activeRecoveryKeyId: string | null;
  activePepperKeyVersion: string | null;
  recentSecurityEvents: SecurityEventDto[];
}

export interface RecoveryVerifierRecord {
  keyId: string;
  userId: string;
  hmacDigest: string;
  pepperKeyVersion: string;
  status: 'ACTIVE' | 'REVOKED';
  createdAt: string;
  revokedAt?: string | undefined;
  expiresAt?: string | undefined;
}

export interface AccountRepository {
  getIdentityByFirebaseUid(firebaseUid: string): Promise<AuthIdentityRecord | null>;

  resolveOrCreateByFirebaseUid(input: {
    firebaseUid: string;
    provider: string;
    ageBand: 'AGE_14_PLUS';
    nickname: string;
    locale: string;
    timezone: string;
    consents: ConsentSnapshot;
    nowIso: string;
  }): Promise<{ userId: string; user: UserDto; created: boolean }>;

  getUserById(userId: string): Promise<UserDto | null>;

  getSecurityProfile(userId: string): Promise<AccountSecurityProfile>;

  recordSecurityEvent(
    userId: string,
    event: Omit<SecurityEventDto, 'id'>,
  ): Promise<SecurityEventDto>;

  approveIdentityD2(input: {
    userId: string;
    providerId: 'google.com';
    providerUid: string;
    via: 'LINK' | 'SIGN_IN';
    nowIso: string;
  }): Promise<ApprovedIdentityDto>;

  reclaimByApprovedGoogle(input: {
    firebaseUid: string;
    googleSub: string;
    nowIso: string;
  }): Promise<{ userId: string; revokedUids: string[] } | null>;

  rotateRecoveryKey(input: {
    userId: string;
    keyId: string;
    hmacDigest: string;
    pepperKeyVersion: string;
    nowIso: string;
    revokedTtlIso: string;
  }): Promise<void>;

  getRecoveryVerifier(keyId: string): Promise<RecoveryVerifierRecord | null>;

  checkAndIncrementRecoveryRateLimit(input: {
    bucketKey: string;
    maxAttempts: number;
    windowMs: number;
    nowIso: string;
  }): Promise<{ allowed: boolean; retryAfterSec: number }>;

  createRecoverySession(input: {
    sessionId: string;
    verifierId: string;
    userId: string;
    proofChallenge: string;
    nowIso: string;
    expiresAtIso: string;
  }): Promise<void>;

  rebindIdentityD3(input: {
    sessionId: string;
    proofVerifierHash: string;
    newFirebaseUid: string;
    nowIso: string;
    revokedTtlIso: string;
  }): Promise<{ userId: string; previousUids: string[] }>;
}

export interface ReadingSessionDto {
  sessionId: string;
  expiresAt: string;
}

export interface CommitCompletionRepoInput extends CompletionRequest {
  userId: string;
  payloadHash: string;
  effectiveDate: string;
  nowIso: string;
  receiptTtlIso: string;
  outboxTtlIso: string;
  totalUnits: number;
  totalChaptersInBook: number;
  enableServerOutbox: boolean;
}

export interface CommitCompletionRepoOutput {
  httpStatus: 200 | 201;
  result: CompletionResultDto;
}

export interface ReadingRepository {
  createSession(input: {
    userId: string;
    bookId: BookId;
    chapter: number;
    translationId: string;
    nowIso: string;
    expiresAtIso: string;
  }): Promise<ReadingSessionDto>;

  commitCompletion(input: CommitCompletionRepoInput): Promise<CommitCompletionRepoOutput>;

  getCompletionReceipt(
    userId: string,
    eventId: string,
  ): Promise<{ status: 'ACKNOWLEDGED' | 'UNKNOWN'; savedResponse?: CompletionResultDto | undefined }>;

  getProgress(
    userId: string,
    pilgrimageId: string,
    totalUnits: number,
    nowIso: string,
  ): Promise<{ pilgrimage: PilgrimageDto; progress: ProgressDto }>;

  listDailyActivities(userId: string, limit?: number | undefined): Promise<DailyActivityDto[]>;

  listInventoryAndSeals(userId: string): Promise<{
    items: InventoryItemDto[];
    seals: BookSealDto[];
  }>;

  getPosition(userId: string, scope: string): Promise<ReadingPositionDto | null>;

  upsertPosition(input: {
    userId: string;
    scope: string;
    expectedRevision: number;
    position: Omit<ReadingPositionDto, 'updatedAt' | 'revision'>;
    nowIso: string;
  }): Promise<
    | { status: 'UPDATED'; position: ReadingPositionDto }
    | { status: 'CONFLICT'; current: ReadingPositionDto }
  >;

  rebuildProgressFromCompletions(
    userId: string,
    pilgrimageId: string,
    totalUnits: number,
    nowIso: string,
  ): Promise<ProgressDto>;

  listPilgrimages(userId: string): Promise<PilgrimageDto[]>;

  startNextPilgrimage(input: { userId: string; nowIso: string }): Promise<PilgrimageDto>;

  equipInventoryItem(input: {
    userId: string;
    itemId: string;
    slot: EquipSlot;
    equipped: boolean;
    nowIso: string;
  }): Promise<InventoryItemDto>;

  backfillRewardsFromLedger(input: {
    userId: string;
    catalog: readonly ItemCatalogEntry[];
    nowIso: string;
  }): Promise<BackfillResultDto>;
}

export interface OutboxLease {
  eventId: string;
  leaseOwner: string;
  fencingToken: number;
  payload: ServerOutboxEventDto;
}

export interface ServerOutboxRepository {
  acquirePendingLease(
    workerId: string,
    nowIso: string,
    leaseMs: number,
  ): Promise<OutboxLease | null>;
  markDone(lease: OutboxLease, nowIso: string): Promise<void>;
  markFailed(
    lease: OutboxLease,
    errorMessage: string,
    nextAttemptAt: string,
    maxAttempts: number,
  ): Promise<void>;
  listAllForDiagnostics(): Promise<ServerOutboxEventDto[]>;
}

export interface HighlightFilter {
  bookId?: BookId | undefined;
  color?: HighlightDto['color'] | undefined;
  translationId?: string | undefined;
  sourcePilgrimageId?: string | undefined;
}

export type HighlightMutationInput = Omit<
  HighlightDto,
  'id' | 'schemaVersion' | 'userId' | 'createdAt' | 'updatedAt' | 'revision' | 'deletedAt'
>;

export interface HighlightRepository {
  list(input: {
    userId: string;
    sort: 'RECENT' | 'CANONICAL';
    filters: HighlightFilter;
    page: PageRequest;
  }): Promise<PageResult<HighlightDto>>;

  upsertWithRevision(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number | null;
    payload: HighlightMutationInput;
    nowIso: string;
  }): Promise<{ status: 'OK'; item: HighlightDto } | { status: 'CONFLICT'; current: HighlightDto }>;

  softDelete(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number;
    deletedAt: string;
  }): Promise<{ status: 'DELETED'; revision: number } | { status: 'CONFLICT'; current: HighlightDto }>;
}

export interface DeletionJobLease {
  jobId: string;
  userId: string;
  leaseOwner: string;
  fencingToken: number;
}

export interface DeletionInventory {
  affectedUids: string[];
  subcollections: string[];
  estimatedDocs: number;
}

export interface AuditLogRepository {
  append(entry: Omit<AuditLogDto, 'id'>): Promise<AuditLogDto>;
  listRecent(limit?: number | undefined): Promise<AuditLogDto[]>;
}

export interface DeletionJobRepository {
  enqueueDeletion(
    userId: string,
    requestedAt: string,
    statusReceiptHash?: string | undefined,
  ): Promise<{ job: DeletionJobDto; affectedUids: string[]; created: boolean }>;
  getDeletionJob(userId: string): Promise<DeletionJobDto | null>;
  getDeletionJobByReceiptHash(statusReceiptHash: string): Promise<DeletionJobDto | null>;
  listDeletionJobs(statuses?: readonly DeletionStep[] | undefined): Promise<DeletionJobDto[]>;
  acquireDueLease(workerId: string, nowIso: string, leaseMs: number): Promise<DeletionJobLease | null>;
  advanceCheckpoint(
    lease: DeletionJobLease,
    nextStep: DeletionStep,
    statePatch: Record<string, unknown>,
  ): Promise<void>;
  markRetryOrAlert(
    lease: DeletionJobLease,
    errorMessage: string,
    nextAttemptAt: string,
    maxAttempts: number,
  ): Promise<DeletionJobDto>;
  resumeJob(userId: string, nowIso: string): Promise<DeletionJobDto>;
  collectDeletionInventory(userId: string): Promise<DeletionInventory>;
  purgeUserSubcollectionsAndData(userId: string): Promise<{ deletedDocs: number }>;
  purgeAuthMappingsAndUserRoot(userId: string): Promise<{ deletedMappings: number }>;
  verifyUserPurged(userId: string): Promise<{ clean: boolean; remainingPaths: string[] }>;
  recordDeletionTombstone(tombstone: DeletionTombstoneDto): Promise<void>;
  getDeletionTombstone(userId: string): Promise<DeletionTombstoneDto | null>;
  runTtlCleanup(nowIso: string): Promise<TtlCleanupReportDto>;
}

export interface BibleChapterDeliveryResult {
  document: ChapterDocumentDto;
  etag: string;
  sha256: string;
  deliveryMode: BibleDeliveryMode;
  publishAllowed: boolean;
}

export interface BibleDeliveryService {
  getCatalog(input?: { translationId?: string | undefined }): Promise<BibleCatalogResponse>;

  getChapter(input: {
    translationId: string;
    contentVersion: string;
    bookId: BookId;
    chapter: number;
    requesterUserId?: string | undefined;
  }): Promise<ChapterDocumentDto>;

  getChapterWithMeta(input: {
    translationId: string;
    contentVersion: string;
    bookId: BookId;
    chapter: number;
    requesterUserId?: string | undefined;
  }): Promise<BibleChapterDeliveryResult>;
}

export interface ChurchAndRankingRepository {
  listActiveChurches(filter?: {
    query?: string | undefined;
    regionCode?: string | undefined;
    limit?: number | undefined;
  }): Promise<ChurchDto[]>;
  getChurchById(churchId: string): Promise<ChurchDto | null>;
  upsertChurch(church: ChurchDto): Promise<ChurchDto>;
  getMembership(userId: string): Promise<ChurchMembershipDto | null>;
  saveMembership(membership: ChurchMembershipDto): Promise<ChurchMembershipDto>;
  recordContribution(
    contribution: SeasonContributionDto,
  ): Promise<{ created: boolean; contribution: SeasonContributionDto }>;
  listContributionsByUserAndDate(
    userId: string,
    seasonId: string,
    effectiveDate: string,
  ): Promise<SeasonContributionDto[]>;
  purgeUserContributions(userId: string): Promise<number>;
  recomputeSeasonRankings(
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
  ): Promise<{ publicCount: number; hiddenCount: number }>;
  listPublicRankings(input: {
    seasonId: string;
    limit: number;
    cursor?: string | undefined;
  }): Promise<PublicRankingListResponse>;
}
