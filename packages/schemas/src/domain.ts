import { z } from 'zod';
import { bookIdSchema, verseIdSchema } from './bible.ts';
import {
  effectiveDateSchema,
  isoDateTimeSchema,
  schemaVersionSchema,
  sha256HexSchema,
} from './common.ts';

export const userStatusSchema = z.enum(['ACTIVE', 'LOCKED', 'DELETING']);
export const ageBandSchema = z.enum(['AGE_14_PLUS', 'UNDER_14_BLOCKED']);
export const readingModeSchema = z.enum(['WORD_WAY']);
export const equipSlotSchema = z.enum(['STAFF', 'LAMP', 'BOOTS', 'CLOAK_BAG']);
export const cosmeticVariantSchema = z.enum([
  'BASE',
  'TRIMMED',
  'GLOW_ACCENT',
  'HERITAGE',
  'DAWN_CROWN',
]);
export const moodKeySchema = z.enum([
  'DAWN',
  'WARM_LANTERN',
  'VALLEY_MIST',
  'DEEP_NIGHT',
  'GOLDEN_GATE',
]);

export const pilgrimageStageConfigSchema = z.object({
  id: z.string().min(1),
  order: z.number().int().min(1).max(12),
  nameKo: z.string().min(1),
  minRatio: z.number().min(0).max(1),
  maxRatio: z.number().min(0).max(1),
  mapAnchor: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
  }),
  moodKey: moodKeySchema,
});

export const itemCatalogEntrySchema = z.object({
  id: z.string().min(1),
  sourceBookId: bookIdSchema,
  slot: equipSlotSchema,
  nameKo: z.string().min(1),
  descriptionKo: z.string().min(1),
});

export const userDtoSchema = z.object({
  id: z.string().min(1),
  schemaVersion: schemaVersionSchema,
  status: userStatusSchema,
  nickname: z.string().min(1).max(32),
  locale: z.string().min(2),
  timezone: z.string().min(1),
  ageBand: ageBandSchema,
  consentRefs: z.array(z.string().min(1)),
  churchId: z.string().min(1).optional(),
  rankingOptIn: z.boolean(),
  translationId: z.string().min(1),
  readingMode: readingModeSchema,
  currentPilgrimageId: z.string().min(1),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  revision: z.number().int().nonnegative(),
});

export const pilgrimageDtoSchema = z.object({
  id: z.string().min(1),
  number: z.number().int().positive(),
  canonId: z.string().min(1),
  canonVersion: z.string().min(1),
  progressSchemeId: z.string().min(1),
  status: z.enum(['ACTIVE', 'COMPLETED']),
  startedAt: isoDateTimeSchema,
  completedAt: isoDateTimeSchema.optional(),
});

export const completionRequestSchema = z
  .object({
    eventId: z.string().uuid(),
    pilgrimageId: z.string().min(1),
    translationId: z.string().min(1),
    contentVersion: z.string().min(1),
    bookId: bookIdSchema,
    chapter: z.number().int().positive(),
    sessionId: z.string().min(1).optional(),
    clientOccurredAt: isoDateTimeSchema,
    evidence: z.object({
      activeSeconds: z.number().nonnegative(),
      endReached: z.boolean(),
    }),
  })
  .strict();

export const progressDtoSchema = z.object({
  schemaVersion: schemaVersionSchema,
  pilgrimageId: z.string().min(1),
  projectionVersion: z.number().int().positive(),
  completedCount: z.number().int().nonnegative(),
  totalUnits: z.number().int().nonnegative(),
  perBookCounts: z.record(bookIdSchema, z.number().int().nonnegative()),
  lastProcessedEvent: z.string().min(1).optional(),
  revision: z.number().int().nonnegative(),
  updatedAt: isoDateTimeSchema,
});

export const rewardGrantSchema = z.object({
  pilgrimageId: z.string().min(1),
  bookId: bookIdSchema,
  itemId: z.string().min(1),
  triggerEventId: z.string().min(1),
  grantedAt: isoDateTimeSchema,
});

export const completionResultSchema = z.object({
  status: z.enum(['ACCEPTED', 'ALREADY_COMPLETED']),
  effectiveDate: effectiveDateSchema,
  progress: progressDtoSchema,
  newReward: rewardGrantSchema.optional(),
});

export const readingPositionSchema = z.object({
  translationId: z.string().min(1),
  contentVersion: z.string().min(1),
  versificationId: z.string().min(1),
  bookId: bookIdSchema,
  chapter: z.number().int().positive(),
  verseId: verseIdSchema.nullable(),
  offset: z.number().int().nonnegative(),
  offsetUnit: z.literal('UTF16_CODE_UNIT'),
  updatedAt: isoDateTimeSchema,
  revision: z.number().int().nonnegative(),
  deviceId: z.string().min(1),
});

export const highlightSchema = z.object({
  id: z.string().min(1),
  schemaVersion: schemaVersionSchema,
  userId: z.string().min(1),
  translationId: z.string().min(1),
  contentVersion: z.string().min(1),
  versificationId: z.string().min(1),
  bookId: bookIdSchema,
  bookOrder: z.number().int().min(1).max(66),
  chapter: z.number().int().positive(),
  verseStartId: verseIdSchema,
  verseEndId: verseIdSchema,
  verseOrder: z.number().int().positive(),
  startOffset: z.number().int().nonnegative(),
  endOffset: z.number().int().nonnegative(),
  offsetUnit: z.literal('UTF16_CODE_UNIT'),
  selectedTextHash: sha256HexSchema,
  color: z.enum(['OCHRE', 'LEAF', 'SKY', 'STONE']),
  sourcePilgrimageId: z.string().min(1).optional(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  revision: z.number().int().nonnegative(),
  deletedAt: isoDateTimeSchema.nullable().optional(),
});

export const inventoryItemSchema = z.object({
  schemaVersion: schemaVersionSchema,
  itemId: z.string().min(1),
  level: z.number().int().min(1).max(5),
  cosmeticVariant: cosmeticVariantSchema,
  equippedSlot: equipSlotSchema.nullable().optional(),
  sourceBookId: bookIdSchema,
  earnedAt: isoDateTimeSchema,
  lastUpgradedAt: isoDateTimeSchema,
  rewardConfigVersion: z.number().int().positive(),
});

export const deletionStepSchema = z.enum([
  'LOCKED_DELETING',
  'REVOKE_CREDENTIALS',
  'INVENTORY',
  'PURGE_RANKING_LINKS',
  'PURGE_DATA',
  'PURGE_EXTERNAL',
  'DELETE_AUTH_AND_MAPPING',
  'VERIFY',
  'COMPLETE',
  'RETRY_WAIT',
  'FAILED_ALERT',
]);

export const deletionJobSchema = z.object({
  userId: z.string().min(1),
  status: deletionStepSchema,
  step: deletionStepSchema,
  attempts: z.number().int().nonnegative(),
  fencingToken: z.number().int().nonnegative(),
  nextAttemptAt: isoDateTimeSchema,
  lastError: z.string().optional(),
  completedAt: isoDateTimeSchema.optional(),
  expiresAt: isoDateTimeSchema.optional(),
});

export const offlinePolicySchema = z.object({
  policyVersion: z.number().int().positive(),
  contentVersion: z.string().min(1),
  contentCacheAllowed: z.boolean(),
  offlineCompletionAllowed: z.boolean(),
});

export const onboardingPolicySchema = z.object({
  policyVersion: z.number().int().positive(),
  minimumAge: z.literal(14),
  defaultTranslationId: z.string().min(1),
  defaultReadingMode: readingModeSchema,
});

export const consentItemsSchema = z
  .object({
    serviceTerms: z.literal(true),
    privacyPolicy: z.literal(true),
    sensitiveFaithData: z.literal(true),
    churchRankingOptIn: z.boolean().default(false),
  })
  .strict();

export const createMeRequestSchema = z
  .object({
    ageBand: z.literal('AGE_14_PLUS'),
    nickname: z.string().trim().min(1).max(32),
    locale: z.string().min(2).max(16).default('ko-KR'),
    timezone: z.string().min(1).max(64).default('Asia/Seoul'),
    consent: z
      .object({
        policyVersion: z.string().min(1),
        noticeRef: z.string().min(1),
        items: consentItemsSchema,
      })
      .strict(),
  })
  .strict();

export const approvedIdentitySchema = z.object({
  providerId: z.literal('google.com'),
  providerUid: z.string().min(1),
  approvedAt: isoDateTimeSchema,
  via: z.enum(['LINK', 'SIGN_IN']),
  status: z.enum(['ACTIVE', 'REVOKED']),
});

export const securityEventTypeSchema = z.enum([
  'RECOVERED_TO_NEW_SIGN_IN',
  'RECOVERED_BY_APPROVED_GOOGLE',
  'IDENTITY_APPROVED',
  'UNAPPROVED_IDENTITY_SEEN',
  'REMOVED_OUTSIDE_APP',
  'RECOVERY_KEY_ROTATED',
  'DELETION_REQUESTED',
]);

export const securityEventSchema = z.object({
  id: z.string().min(1),
  type: securityEventTypeSchema,
  occurredAt: isoDateTimeSchema,
  expiresAt: isoDateTimeSchema,
  detail: z.string().optional(),
});

export const meSecuritySummarySchema = z.object({
  approvedIdentities: z.array(approvedIdentitySchema),
  hasActiveRecoveryKey: z.boolean(),
  activePepperKeyVersion: z.string().nullable(),
  recentSecurityEvents: z.array(securityEventSchema),
});

export const meResponseSchema = z.object({
  user: userDtoSchema,
  security: meSecuritySummarySchema,
});

export const approveIdentityRequestSchema = z
  .object({
    googleIdToken: z.string().min(1),
  })
  .strict();

export const approveIdentityResponseSchema = z.object({
  approved: z.literal(true),
  providerId: z.literal('google.com'),
  providerUid: z.string().min(1),
  approvedAt: isoDateTimeSchema,
});

export const recoveryRedeemRequestSchema = z
  .object({
    recoveryKey: z.string().min(16).max(128),
    proofChallenge: sha256HexSchema,
  })
  .strict();

export const recoveryRedeemResponseSchema = z.object({
  sessionToken: z.string().min(1),
  expiresAt: isoDateTimeSchema,
});

export const recoveryCompleteRequestSchema = z
  .object({
    sessionToken: z.string().min(1),
    proofVerifier: z.string().min(32).max(128),
  })
  .strict();

export const recoveryCompleteResponseSchema = z.object({
  recovered: z.literal(true),
  requiresRecoveryKeyRotation: z.literal(true),
});

export const rotateRecoveryKeyResponseSchema = z.object({
  recoveryKey: z.string().min(1),
  keyId: z.string().min(1),
  pepperKeyVersion: z.string().min(1),
  issuedAt: isoDateTimeSchema,
});

export const deletionRequestResponseSchema = z.object({
  job: deletionJobSchema,
  statusReceiptToken: z.string().min(1).optional(),
});

export const createReadingSessionRequestSchema = z
  .object({
    bookId: bookIdSchema,
    chapter: z.number().int().positive(),
    translationId: z.string().min(1),
  })
  .strict();

export const readingSessionResponseSchema = z.object({
  sessionId: z.string().min(1),
  expiresAt: isoDateTimeSchema,
});

export const dailyActivitySchema = z.object({
  effectiveDate: effectiveDateSchema,
  acceptedCount: z.number().int().nonnegative(),
  updatedAt: isoDateTimeSchema,
});

export const bookSealSchema = z.object({
  pilgrimageId: z.string().min(1),
  bookId: bookIdSchema,
  completedAt: isoDateTimeSchema,
  triggerEventId: z.string().min(1),
});

export const completionReceiptResponseSchema = z.object({
  status: z.enum(['ACKNOWLEDGED', 'UNKNOWN']),
  savedResponse: completionResultSchema.optional(),
});

export const upsertReadingPositionRequestSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    position: z
      .object({
        translationId: z.string().min(1),
        contentVersion: z.string().min(1),
        versificationId: z.string().min(1),
        bookId: bookIdSchema,
        chapter: z.number().int().positive(),
        verseId: verseIdSchema.nullable(),
        offset: z.number().int().nonnegative(),
        offsetUnit: z.literal('UTF16_CODE_UNIT'),
        deviceId: z.string().min(1),
      })
      .strict(),
  })
  .strict();

export const meProgressResponseSchema = z.object({
  pilgrimage: pilgrimageDtoSchema,
  progress: progressDtoSchema,
  stage: pilgrimageStageConfigSchema,
  recentActivities: z.array(dailyActivitySchema),
});

export const meInventoryResponseSchema = z.object({
  items: z.array(inventoryItemSchema),
  seals: z.array(bookSealSchema),
});

export const serverOutboxStatusSchema = z.enum(['PENDING', 'LEASED', 'DONE', 'DEAD']);

export const serverOutboxEventSchema = z.object({
  eventId: z.string().min(1),
  eventType: z.literal('COMPLETION_ACCEPTED'),
  userId: z.string().min(1),
  pilgrimageId: z.string().min(1),
  bookId: bookIdSchema,
  chapter: z.number().int().positive(),
  effectiveDate: effectiveDateSchema,
  status: serverOutboxStatusSchema,
  attempts: z.number().int().nonnegative(),
  fencingToken: z.number().int().nonnegative(),
  nextAttemptAt: isoDateTimeSchema,
  createdAt: isoDateTimeSchema,
  expiresAt: isoDateTimeSchema,
  leaseOwner: z.string().optional(),
  lastError: z.string().optional(),
});

export const highlightPayloadInputSchema = z
  .object({
    translationId: z.string().min(1),
    contentVersion: z.string().min(1),
    versificationId: z.string().min(1),
    bookId: bookIdSchema,
    chapter: z.number().int().positive(),
    verseStartId: verseIdSchema,
    verseEndId: verseIdSchema,
    startOffset: z.number().int().nonnegative(),
    endOffset: z.number().int().nonnegative(),
    offsetUnit: z.literal('UTF16_CODE_UNIT'),
    selectedTextHash: sha256HexSchema,
    color: z.enum(['OCHRE', 'LEAF', 'SKY', 'STONE']),
    sourcePilgrimageId: z.string().min(1).optional(),
  })
  .strict();

export const upsertHighlightRequestSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative().nullable(),
    payload: highlightPayloadInputSchema,
  })
  .strict();

export const deleteHighlightRequestSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();

export const highlightListResponseSchema = z.object({
  items: z.array(highlightSchema),
  nextCursor: z.string().nullable(),
});

export const equipInventoryRequestSchema = z
  .object({
    equipped: z.boolean(),
  })
  .strict();

export const pilgrimageListResponseSchema = z.object({
  pilgrimages: z.array(pilgrimageDtoSchema),
  currentPilgrimageId: z.string().min(1),
});

export const backfillResultSchema = z.object({
  granted: z.array(rewardGrantSchema),
  skippedExisting: z.number().int().nonnegative(),
});

export const deletionStatusResponseSchema = z.object({
  status: deletionStepSchema,
  step: deletionStepSchema,
  completedAt: isoDateTimeSchema.optional(),
  expiresAt: isoDateTimeSchema.optional(),
});

export const deletionTombstoneSchema = z.object({
  userId: z.string().min(1),
  jobId: z.string().min(1),
  deletedAt: isoDateTimeSchema,
  affectedUidHashes: z.array(sha256HexSchema),
  expiresAt: isoDateTimeSchema,
});

export const ttlCleanupReportSchema = z.object({
  executedAt: isoDateTimeSchema,
  deletedRecoverySessions: z.number().int().nonnegative(),
  deletedRateLimits: z.number().int().nonnegative(),
  deletedRevokedVerifiers: z.number().int().nonnegative(),
  deletedCompletedDeletionJobs: z.number().int().nonnegative(),
  deletedExpiredOutbox: z.number().int().nonnegative(),
});

export const auditActionSchema = z.enum([
  'BIBLE_PUBLISH_APPROVE',
  'BIBLE_ROLLBACK',
  'DELETION_JOB_RESUME',
  'DELETION_JOB_COMPLETE',
  'TTL_CLEANUP_RUN',
  'REWARD_BACKFILL_RUN',
  'BACKUP_RESTORE_DRILL',
  'USER_MODERATION',
  'POLICY_UPDATE',
  'CHURCH_UPDATE',
  'RANKING_RECOMPUTE',
]);

export const auditLogSchema = z.object({
  id: z.string().min(1),
  actorUid: z.string().min(1),
  actorRole: z.enum(['ADMIN', 'SYSTEM_WORKER']),
  action: auditActionSchema,
  targetType: z.string().min(1),
  targetId: z.string().min(1),
  summaryHash: sha256HexSchema,
  beforeSummary: z.string().max(500).optional(),
  afterSummary: z.string().max(500).optional(),
  reason: z.string().min(1).max(300),
  approvalId: z.string().min(1).max(120).optional(),
  requestId: z.string().min(1),
  occurredAt: isoDateTimeSchema,
});

export const adminResumeDeletionRequestSchema = z
  .object({
    reason: z.string().min(3).max(300),
    approvalId: z.string().min(1).max(120).optional(),
  })
  .strict();

export const adminPublishGateRequestSchema = z
  .object({
    translationId: z.literal('KRV1961'),
    contentVersion: z.string().min(1),
    approvalId: z.string().min(3).max(120),
    reason: z.string().min(3).max(300),
  })
  .strict();

export const userExportResponseSchema = z.object({
  exportedAt: isoDateTimeSchema,
  schemaVersion: schemaVersionSchema,
  user: z.object({
    id: z.string().min(1),
    nickname: z.string().min(1),
    locale: z.string().min(1),
    timezone: z.string().min(1),
    status: userStatusSchema,
    createdAt: isoDateTimeSchema,
  }),
  pilgrimages: z.array(pilgrimageDtoSchema),
  progress: progressDtoSchema,
  highlights: z.array(highlightSchema),
  inventory: z.array(inventoryItemSchema),
  bookSeals: z.array(bookSealSchema),
  dailyActivities: z.array(dailyActivitySchema),
});

export const betaKpiSummarySchema = z.object({
  schemaVersion: schemaVersionSchema,
  asOfEffectiveDate: effectiveDateSchema,
  cohortSize: z.number().int().nonnegative(),
  minCohortSize: z.number().int().positive(),
  suppressed: z.boolean(),
  firstPilgrimageStartRate: z.number().min(0).max(1).nullable(),
  d7RetentionRate: z.number().min(0).max(1).nullable(),
  d30RetentionRate: z.number().min(0).max(1).nullable(),
  comeback7dTo30dReturnRate: z.number().min(0).max(1).nullable(),
  comebackCohortCount: z.number().int().nonnegative(),
  comebackReturnedCount: z.number().int().nonnegative(),
  secondPilgrimageStartRate: z.number().min(0).max(1).nullable(),
  externalAnalyticsEnabled: z.literal(false),
});

export const churchStatusSchema = z.enum(['ACTIVE', 'HIDDEN', 'MERGED']);

export const churchDtoSchema = z.object({
  schemaVersion: schemaVersionSchema,
  id: z.string().min(1),
  name: z.string().min(1),
  regionCode: z.string().min(1),
  regionLabel: z.string().min(1),
  publicAddress: z.string().min(1),
  sourceReference: z.string().min(1),
  status: churchStatusSchema,
  mergedInto: z.string().min(1).optional(),
  updatedAt: isoDateTimeSchema,
});

export const churchEligibilityStatusSchema = z.enum([
  'ELIGIBLE',
  'PENDING_ACTIVE_DAYS',
  'COOLDOWN',
  'OPTED_OUT',
  'HOLD',
]);

export const churchMembershipSchema = z.object({
  userId: z.string().min(1),
  churchId: z.string().min(1),
  selectedAt: isoDateTimeSchema,
  changedAt: isoDateTimeSchema,
  rankingOptIn: z.boolean(),
  rankingOptInAt: isoDateTimeSchema.optional(),
  effectiveSeason: z.string().min(1),
  eligibilityStatus: churchEligibilityStatusSchema,
});

export const seasonContributionSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  churchId: z.string().min(1),
  seasonId: z.string().min(1),
  eventId: z.string().min(1),
  effectiveDate: effectiveDateSchema,
  eligibleUnits: z.number().int().nonnegative(),
  contributionStatus: z.enum(['ELIGIBLE', 'HELD']),
  holdRefId: z.string().min(1).optional(),
  holdReason: z.string().min(1).optional(),
  contributionVersion: z.number().int().positive(),
  createdAt: isoDateTimeSchema,
});

export const rankingVisibilityStatusSchema = z.enum(['PUBLIC', 'HIDDEN_SMALL_GROUP']);

export const publicChurchRankingEntrySchema = z.object({
  rank: z.number().int().positive(),
  churchId: z.string().min(1),
  regionLabel: z.string().min(1),
  churchName: z.string().min(1),
  score: z.number().int().min(0).max(1000),
  formulaVersion: z.string().min(1),
  asOf: isoDateTimeSchema,
  projectionVersion: z.number().int().positive(),
});

export const publicRankingListResponseSchema = z.object({
  seasonId: z.string().min(1),
  formulaVersion: z.string().min(1),
  asOf: isoDateTimeSchema,
  items: z.array(publicChurchRankingEntrySchema),
  nextCursor: z.string().nullable(),
});

export const updateMyChurchRequestSchema = z
  .object({
    churchId: z.string().min(1).max(64).optional(),
    rankingOptIn: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.churchId !== undefined || v.rankingOptIn !== undefined, {
    message: 'churchId 또는 rankingOptIn 중 하나 이상이 필요합니다.',
  });

export const adminUpsertChurchRequestSchema = z
  .object({
    id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
    name: z.string().min(2).max(80),
    regionCode: z.string().min(2).max(20),
    regionLabel: z.string().min(2).max(40),
    publicAddress: z.string().min(2).max(200),
    sourceReference: z.string().min(2).max(120),
    status: churchStatusSchema,
    mergedInto: z.string().min(1).max(64).optional(),
    reason: z.string().min(3).max(300),
  })
  .strict();

export const archiveEventRecordSchema = z.object({
  eventId: z.string().min(1),
  userId: z.string().min(1),
  pilgrimageId: z.string().min(1),
  bookId: bookIdSchema,
  chapter: z.number().int().positive(),
  effectiveDate: effectiveDateSchema,
  acceptedAt: isoDateTimeSchema,
});

export const archiveManifestSchema = z.object({
  schemaVersion: schemaVersionSchema,
  archiveId: z.string().min(1),
  userIdRange: z.object({
    fromUserId: z.string().nullable(),
    toUserId: z.string().nullable(),
  }),
  periodStartIso: isoDateTimeSchema,
  periodEndIso: isoDateTimeSchema,
  eventCount: z.number().int().nonnegative(),
  contentSha256: sha256HexSchema,
  createdAt: isoDateTimeSchema,
  restorePath: z.string().min(1),
  excludedDeletedUsersCount: z.number().int().nonnegative(),
});

export const scaleWorkloadEstimateSchema = z.object({
  dau: z.number().int().nonnegative(),
  dailyWrites: z.number().int().nonnegative(),
  dailyReads: z.number().int().nonnegative(),
  monthlyWrites: z.number().int().nonnegative(),
  monthlyReads: z.number().int().nonnegative(),
  peakRpsEstimate: z.number().nonnegative(),
  shouldEvaluateArchive: z.boolean(),
  shouldEvaluatePostgresMigration: z.boolean(),
  migrationTriggerReasons: z.array(z.string()),
  disclaimer: z.string().min(1),
});

export const scaleReadinessSummarySchema = z.object({
  schemaVersion: schemaVersionSchema,
  runtimeNode: z.string().min(1),
  fiveThousandBaseline: scaleWorkloadEstimateSchema,
  twoHundredThousandScenario: scaleWorkloadEstimateSchema,
  migrationPolicy: z.literal('EVIDENCE_BASED_ZERO_DUAL_WRITE'),
  archiveDeletionCompliance: z.literal(true),
  repositoryContractSuite: z.string().min(1),
});
