import { z } from 'zod';
import { isoDateTimeSchema, schemaVersionSchema, sha256HexSchema } from './common.ts';

export const BOOK_IDS = [
  'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA',
  '1KI', '2KI', '1CH', '2CH', 'EZR', 'NEH', 'EST', 'JOB', 'PSA', 'PRO',
  'ECC', 'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO',
  'OBA', 'JON', 'MIC', 'NAM', 'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL', 'MAT',
  'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP',
  'COL', '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE',
  '2PE', '1JN', '2JN', '3JN', 'JUD', 'REV',
] as const;

export const bookIdSchema = z.enum(BOOK_IDS);

export const verseIdSchema = z.string().regex(/^[1-9]\d*(?:-[1-9]\d*)?$/, 'Invalid verseId format');

export const chapterVerseSchema = z.object({
  verseId: verseIdSchema,
  text: z.string(),
});

export const chapterDocumentSchema = z.object({
  schemaVersion: schemaVersionSchema,
  translationId: z.string().min(1),
  contentVersion: z.string().min(1),
  versificationId: z.string().min(1),
  bookId: bookIdSchema,
  chapter: z.number().int().positive(),
  verses: z.array(chapterVerseSchema).min(1),
});

export const bibleManifestFileSchema = z.object({
  path: z.string().min(1),
  sha256: sha256HexSchema,
  byteLength: z.number().int().positive(),
});

export const bibleManifestSchema = z.object({
  schemaVersion: schemaVersionSchema,
  translationId: z.string().min(1),
  contentVersion: z.string().min(1),
  versificationId: z.string().min(1),
  sourceHash: sha256HexSchema,
  pipelineHash: sha256HexSchema,
  approvalStatus: z.enum(['REVIEW_REQUIRED', 'APPROVED', 'REJECTED']),
  publishAllowed: z.boolean(),
  files: z.array(bibleManifestFileSchema).min(1),
});

export const translationStatusSchema = z.object({
  schemaVersion: schemaVersionSchema,
  translationId: z.string().min(1),
  approvalStatus: z.enum(['REVIEW_REQUIRED', 'APPROVED', 'REJECTED']),
  sourceManifestId: sha256HexSchema,
  sourceKind: z.string().min(1),
  officialCaptureHash: sha256HexSchema,
  officialSourceVerified: z.boolean(),
  officialChapterCoverage: z.number().int().positive(),
  licenseEvidenceId: z.string().min(1),
  provider: z.string().min(1),
  importStatus: z.string().min(1),
  observedCounts: z.object({
    books: z.number().int().positive(),
    chapters: z.number().int().positive(),
    verseEntries: z.number().int().positive(),
    coveredVerseNumbers: z.number().int().positive(),
    mergedEntries: z.number().int().nonnegative(),
  }),
  errorCount: z.number().int().nonnegative(),
  suspiciousOmissionCount: z.number().int().nonnegative(),
  omissionMarkerCount: z.number().int().nonnegative(),
  officialExceptionsCompared: z.boolean(),
  goldenVerified: z.boolean(),
  contentVersion: z.string().min(1),
  publishAllowed: z.boolean(),
});

export const canonMappingSchema = z.object({
  schemaVersion: schemaVersionSchema,
  id: z.string().min(1),
  version: z.string().min(1),
  approvalStatus: z.enum(['REVIEW_REQUIRED', 'APPROVED']),
  description: z.string().min(1),
  books: z.array(z.tuple([z.string().min(1), bookIdSchema, z.string().min(1)])).length(66),
});

export const bibleDeliveryModeSchema = z.enum([
  'LOCAL_REVIEW',
  'PUBLIC',
  'LICENSED',
  'RESTRICTED',
]);

export const biblePreviewPointerSchema = z.object({
  schemaVersion: schemaVersionSchema,
  sourceKind: z.string().min(1),
  contentVersion: z.string().min(1),
  manifestHash: sha256HexSchema,
  sourceHash: sha256HexSchema,
  mode: z.enum(['LOCAL_REVIEW', 'PUBLIC']),
  publishAllowed: z.boolean(),
  report: z.string().min(1),
});

export const bibleRightsSummarySchema = z.object({
  readerAllowed: z.boolean(),
  offlineAllowed: z.boolean(),
  searchAllowed: z.boolean(),
  highlightAllowed: z.boolean(),
  quoteShareAllowed: z.boolean(),
  audioAllowed: z.boolean(),
});

export const bibleBookCatalogEntrySchema = z.object({
  order: z.number().int().min(1).max(66),
  bookId: bookIdSchema,
  shortKo: z.string().min(1),
  nameKo: z.string().min(1),
  testament: z.enum(['OT', 'NT']),
  chapterCount: z.number().int().positive(),
});

export const bibleCatalogResponseSchema = z.object({
  schemaVersion: schemaVersionSchema,
  canonId: z.string().min(1),
  canonVersion: z.string().min(1),
  deliveryMode: bibleDeliveryModeSchema,
  translation: z.object({
    translationId: z.string().min(1),
    contentVersion: z.string().min(1),
    versificationId: z.string().min(1),
    approvalStatus: z.enum(['REVIEW_REQUIRED', 'APPROVED', 'REJECTED']),
    publishAllowed: z.boolean(),
    goldenVerified: z.boolean(),
    provider: z.string().min(1),
    attributionText: z.string().min(1),
    licenseEvidenceId: z.string().min(1),
    rights: bibleRightsSummarySchema,
  }),
  totalBooks: z.number().int().positive(),
  totalChapters: z.number().int().positive(),
  books: z.array(bibleBookCatalogEntrySchema).min(1),
});

export const goldenSampleCategorySchema = z.enum([
  'BOUNDARY',
  'MERGED_VERSE',
  'OMISSION_MARKER',
  'LONG_VERSE',
  'PUNCTUATION_ARCHAIC',
  'OPERATOR_RANDOM',
]);

export const goldenSampleEntrySchema = z.object({
  id: z.string().min(1),
  category: goldenSampleCategorySchema,
  bookId: bookIdSchema,
  chapter: z.number().int().positive(),
  verseId: verseIdSchema,
  expectedText: z.string().min(1).nullable(),
  status: z.enum(['PENDING_HUMAN_REVIEW', 'VERIFIED_BY_HUMAN']),
  verifiedBy: z.string().min(1).nullable(),
  verifiedAt: isoDateTimeSchema.nullable(),
  sourceNote: z.string().min(1),
});

export const goldenDatasetSchema = z.object({
  schemaVersion: schemaVersionSchema,
  translationId: z.string().min(1),
  targetContentVersion: z.string().min(1),
  approvalStatus: z.enum(['PENDING_HUMAN_REVIEW', 'VERIFIED']),
  policyNotice: z.string().min(1),
  samples: z.array(goldenSampleEntrySchema).min(1),
});
