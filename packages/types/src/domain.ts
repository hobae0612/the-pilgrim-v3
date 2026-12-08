import type { z } from 'zod';
import type {
  ageBandSchema,
  apiErrorSchema,
  approveIdentityRequestSchema,
  approveIdentityResponseSchema,
  approvedIdentitySchema,
  backfillResultSchema,
  adminPublishGateRequestSchema,
  adminResumeDeletionRequestSchema,
  adminUpsertChurchRequestSchema,
  archiveEventRecordSchema,
  archiveManifestSchema,
  auditActionSchema,
  auditLogSchema,
  betaKpiSummarySchema,
  churchDtoSchema,
  churchEligibilityStatusSchema,
  churchMembershipSchema,
  churchStatusSchema,
  deletionStatusResponseSchema,
  deletionTombstoneSchema,
  publicChurchRankingEntrySchema,
  publicRankingListResponseSchema,
  rankingVisibilityStatusSchema,
  scaleReadinessSummarySchema,
  seasonContributionSchema,
  ttlCleanupReportSchema,
  updateMyChurchRequestSchema,
  userExportResponseSchema,
  bibleBookCatalogEntrySchema,
  bibleCatalogResponseSchema,
  bibleDeliveryModeSchema,
  bibleManifestFileSchema,
  bibleManifestSchema,
  biblePreviewPointerSchema,
  bibleRightsSummarySchema,
  bookIdSchema,
  bookSealSchema,
  canonMappingSchema,
  chapterDocumentSchema,
  chapterVerseSchema,
  completionReceiptResponseSchema,
  completionRequestSchema,
  completionResultSchema,
  consentItemsSchema,
  cosmeticVariantSchema,
  createMeRequestSchema,
  createReadingSessionRequestSchema,
  dailyActivitySchema,
  deleteHighlightRequestSchema,
  deletionJobSchema,
  deletionRequestResponseSchema,
  deletionStepSchema,
  equipInventoryRequestSchema,
  equipSlotSchema,
  goldenDatasetSchema,
  goldenSampleCategorySchema,
  goldenSampleEntrySchema,
  highlightListResponseSchema,
  highlightPayloadInputSchema,
  highlightSchema,
  inventoryItemSchema,
  itemCatalogEntrySchema,
  meInventoryResponseSchema,
  meProgressResponseSchema,
  meResponseSchema,
  meSecuritySummarySchema,
  moodKeySchema,
  offlinePolicySchema,
  onboardingPolicySchema,
  pageRequestSchema,
  pilgrimageDtoSchema,
  pilgrimageListResponseSchema,
  pilgrimageStageConfigSchema,
  progressDtoSchema,
  readingModeSchema,
  readingPositionSchema,
  readingSessionResponseSchema,
  recoveryCompleteRequestSchema,
  recoveryCompleteResponseSchema,
  recoveryRedeemRequestSchema,
  recoveryRedeemResponseSchema,
  rewardGrantSchema,
  rotateRecoveryKeyResponseSchema,
  securityEventSchema,
  securityEventTypeSchema,
  serverOutboxEventSchema,
  serverOutboxStatusSchema,
  translationStatusSchema,
  upsertHighlightRequestSchema,
  upsertReadingPositionRequestSchema,
  userDtoSchema,
  userStatusSchema,
} from '@pilgrim/schemas';

export type ApiErrorResponse = z.infer<typeof apiErrorSchema>;
export type PageRequest = z.infer<typeof pageRequestSchema>;
export type BookId = z.infer<typeof bookIdSchema>;
export type ChapterVerse = z.infer<typeof chapterVerseSchema>;
export type ChapterDocumentDto = z.infer<typeof chapterDocumentSchema>;
export type BibleManifestFile = z.infer<typeof bibleManifestFileSchema>;
export type BibleManifest = z.infer<typeof bibleManifestSchema>;
export type TranslationStatus = z.infer<typeof translationStatusSchema>;
export type CanonMapping = z.infer<typeof canonMappingSchema>;
export type BibleDeliveryMode = z.infer<typeof bibleDeliveryModeSchema>;
export type BiblePreviewPointer = z.infer<typeof biblePreviewPointerSchema>;
export type BibleRightsSummary = z.infer<typeof bibleRightsSummarySchema>;
export type BibleBookCatalogEntry = z.infer<typeof bibleBookCatalogEntrySchema>;
export type BibleCatalogResponse = z.infer<typeof bibleCatalogResponseSchema>;
export type GoldenSampleCategory = z.infer<typeof goldenSampleCategorySchema>;
export type GoldenSampleEntry = z.infer<typeof goldenSampleEntrySchema>;
export type GoldenDataset = z.infer<typeof goldenDatasetSchema>;

export type UserStatus = z.infer<typeof userStatusSchema>;
export type AgeBand = z.infer<typeof ageBandSchema>;
export type ReadingMode = z.infer<typeof readingModeSchema>;
export type EquipSlot = z.infer<typeof equipSlotSchema>;
export type CosmeticVariant = z.infer<typeof cosmeticVariantSchema>;
export type MoodKey = z.infer<typeof moodKeySchema>;
export type PilgrimageStageConfig = z.infer<typeof pilgrimageStageConfigSchema>;
export type ItemCatalogEntry = z.infer<typeof itemCatalogEntrySchema>;
export type UserDto = z.infer<typeof userDtoSchema>;
export type PilgrimageDto = z.infer<typeof pilgrimageDtoSchema>;
export type CompletionRequest = z.infer<typeof completionRequestSchema>;
export type CompletionResultDto = z.infer<typeof completionResultSchema>;
export type ProgressDto = z.infer<typeof progressDtoSchema>;
export type ReadingPositionDto = z.infer<typeof readingPositionSchema>;
export type HighlightDto = z.infer<typeof highlightSchema>;
export type InventoryItemDto = z.infer<typeof inventoryItemSchema>;
export type RewardGrantDto = z.infer<typeof rewardGrantSchema>;
export type DeletionStep = z.infer<typeof deletionStepSchema>;
export type DeletionJobDto = z.infer<typeof deletionJobSchema>;
export type OfflinePolicyDto = z.infer<typeof offlinePolicySchema>;
export type OnboardingPolicyDto = z.infer<typeof onboardingPolicySchema>;
export type ConsentItems = z.infer<typeof consentItemsSchema>;
export type CreateMeRequest = z.infer<typeof createMeRequestSchema>;
export type ApprovedIdentityDto = z.infer<typeof approvedIdentitySchema>;
export type SecurityEventType = z.infer<typeof securityEventTypeSchema>;
export type SecurityEventDto = z.infer<typeof securityEventSchema>;
export type MeSecuritySummaryDto = z.infer<typeof meSecuritySummarySchema>;
export type MeResponseDto = z.infer<typeof meResponseSchema>;
export type ApproveIdentityRequest = z.infer<typeof approveIdentityRequestSchema>;
export type ApproveIdentityResponse = z.infer<typeof approveIdentityResponseSchema>;
export type RecoveryRedeemRequest = z.infer<typeof recoveryRedeemRequestSchema>;
export type RecoveryRedeemResponse = z.infer<typeof recoveryRedeemResponseSchema>;
export type RecoveryCompleteRequest = z.infer<typeof recoveryCompleteRequestSchema>;
export type RecoveryCompleteResponse = z.infer<typeof recoveryCompleteResponseSchema>;
export type RotateRecoveryKeyResponse = z.infer<typeof rotateRecoveryKeyResponseSchema>;
export type DeletionRequestResponse = z.infer<typeof deletionRequestResponseSchema>;
export type CreateReadingSessionRequest = z.infer<typeof createReadingSessionRequestSchema>;
export type ReadingSessionResponse = z.infer<typeof readingSessionResponseSchema>;
export type DailyActivityDto = z.infer<typeof dailyActivitySchema>;
export type BookSealDto = z.infer<typeof bookSealSchema>;
export type CompletionReceiptResponse = z.infer<typeof completionReceiptResponseSchema>;
export type UpsertReadingPositionRequest = z.infer<typeof upsertReadingPositionRequestSchema>;
export type MeProgressResponse = z.infer<typeof meProgressResponseSchema>;
export type MeInventoryResponse = z.infer<typeof meInventoryResponseSchema>;
export type ServerOutboxStatus = z.infer<typeof serverOutboxStatusSchema>;
export type ServerOutboxEventDto = z.infer<typeof serverOutboxEventSchema>;
export type HighlightPayloadInput = z.infer<typeof highlightPayloadInputSchema>;
export type UpsertHighlightRequest = z.infer<typeof upsertHighlightRequestSchema>;
export type DeleteHighlightRequest = z.infer<typeof deleteHighlightRequestSchema>;
export type HighlightListResponse = z.infer<typeof highlightListResponseSchema>;
export type EquipInventoryRequest = z.infer<typeof equipInventoryRequestSchema>;
export type PilgrimageListResponse = z.infer<typeof pilgrimageListResponseSchema>;
export type BackfillResultDto = z.infer<typeof backfillResultSchema>;
export type DeletionStatusResponse = z.infer<typeof deletionStatusResponseSchema>;
export type DeletionTombstoneDto = z.infer<typeof deletionTombstoneSchema>;
export type TtlCleanupReportDto = z.infer<typeof ttlCleanupReportSchema>;
export type AuditAction = z.infer<typeof auditActionSchema>;
export type AuditLogDto = z.infer<typeof auditLogSchema>;
export type BetaKpiSummaryDto = z.infer<typeof betaKpiSummarySchema>;
export type AdminResumeDeletionRequest = z.infer<typeof adminResumeDeletionRequestSchema>;
export type AdminPublishGateRequest = z.infer<typeof adminPublishGateRequestSchema>;
export type UserExportResponse = z.infer<typeof userExportResponseSchema>;
export type ChurchStatus = z.infer<typeof churchStatusSchema>;
export type ChurchDto = z.infer<typeof churchDtoSchema>;
export type ChurchEligibilityStatus = z.infer<typeof churchEligibilityStatusSchema>;
export type ChurchMembershipDto = z.infer<typeof churchMembershipSchema>;
export type SeasonContributionDto = z.infer<typeof seasonContributionSchema>;
export type RankingVisibilityStatus = z.infer<typeof rankingVisibilityStatusSchema>;
export type PublicChurchRankingEntryDto = z.infer<typeof publicChurchRankingEntrySchema>;
export type PublicRankingListResponse = z.infer<typeof publicRankingListResponseSchema>;
export type UpdateMyChurchRequest = z.infer<typeof updateMyChurchRequestSchema>;
export type AdminUpsertChurchRequest = z.infer<typeof adminUpsertChurchRequestSchema>;
export type ArchiveEventRecordDto = z.infer<typeof archiveEventRecordSchema>;
export type ArchiveManifestDto = z.infer<typeof archiveManifestSchema>;
export type ScaleReadinessSummaryDto = z.infer<typeof scaleReadinessSummarySchema>;
