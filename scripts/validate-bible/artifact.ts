import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import {
  KRV1961_OFFICIAL_MERGED_VERSES,
  KRV1961_OFFICIAL_OMISSION_VERSES,
  PROTESTANT_66_BOOKS,
  auditChapterVersification,
} from '@pilgrim/bible-core';
import {
  bibleManifestSchema,
  biblePreviewPointerSchema,
  chapterDocumentSchema,
  translationStatusSchema,
} from '@pilgrim/schemas';
import type { BiblePreviewPointer, BookId, TranslationStatus } from '@pilgrim/types';

export interface ValidateArtifactOptions {
  checkOfficialKrv1961Exceptions?: boolean | undefined;
  expectedBookCount?: number | undefined;
  statusPath?: string | undefined;
  previewPath?: string | undefined;
}

export interface PublishGateResult {
  allowed: boolean;
  reasons: string[];
}

export interface BibleArtifactValidationResult {
  status: 'HASHES_VERIFIED';
  translationId: string;
  contentVersion: string;
  versificationId: string;
  manifestSha256: string;
  approvalStatus: 'REVIEW_REQUIRED' | 'APPROVED' | 'REJECTED';
  files: number;
  booksChecked: number;
  chaptersChecked: number;
  versesChecked: number;
  coveredVerseNumbers: number;
  mergedVerseCount: number;
  mergedVerses: string[];
  omissionVerseCount: number;
  omissionVerses: string[];
  structuralErrorCount: number;
  publishAllowed: boolean;
  publishGate: PublishGateResult;
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function resolveSafeManifestChild(baseDir: string, entryPath: string): string {
  const fullPath = resolve(baseDir, entryPath);
  const rel = relative(baseDir, fullPath);
  if (rel.startsWith('..') || rel.includes(':')) {
    throw new Error(`MANIFEST_PATH_TRAVERSAL: ${entryPath}`);
  }
  return fullPath;
}

function setsEqual(actual: readonly string[], expected: readonly string[]): {
  matches: boolean;
  missing: string[];
  extra: string[];
} {
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  const missing = expected.filter((item) => !actualSet.has(item));
  const extra = actual.filter((item) => !expectedSet.has(item));
  return {
    matches: missing.length === 0 && extra.length === 0,
    missing,
    extra,
  };
}

export async function validateArtifact(
  manifestPath: string,
  options: ValidateArtifactOptions = {},
): Promise<BibleArtifactValidationResult> {
  const resolvedManifest = resolve(manifestPath);
  const manifestBytes = await readFile(resolvedManifest);
  const manifestSha256 = sha256Hex(manifestBytes);
  const manifest = bibleManifestSchema.parse(JSON.parse(manifestBytes.toString('utf8')) as unknown);
  const baseDir = dirname(resolvedManifest);

  let preview: BiblePreviewPointer | null = null;
  if (options.previewPath) {
    const rawPreview = JSON.parse(await readFile(resolve(options.previewPath), 'utf8')) as unknown;
    preview = biblePreviewPointerSchema.parse(rawPreview);
    if (
      preview.manifestHash !== manifestSha256 ||
      preview.contentVersion !== manifest.contentVersion
    ) {
      throw new Error(
        `PREVIEW_POINTER_MISMATCH: expected=${manifest.contentVersion}@${manifestSha256}, actual=${preview.contentVersion}@${preview.manifestHash}`,
      );
    }
  }

  let statusDoc: TranslationStatus | null = null;
  if (options.statusPath) {
    const rawStatus = JSON.parse(await readFile(resolve(options.statusPath), 'utf8')) as unknown;
    statusDoc = translationStatusSchema.parse(rawStatus);
    if (
      statusDoc.translationId !== manifest.translationId ||
      statusDoc.contentVersion !== manifest.contentVersion
    ) {
      throw new Error(
        `STATUS_POINTER_MISMATCH: ${statusDoc.translationId}@${statusDoc.contentVersion}`,
      );
    }
  }

  let versesChecked = 0;
  let coveredVerseNumbers = 0;
  const mergedVerses: string[] = [];
  const omissionVerses: string[] = [];
  const chaptersByBook = new Map<BookId, Set<number>>();
  const seenChapters = new Set<string>();

  for (const file of manifest.files) {
    const filePath = resolveSafeManifestChild(baseDir, file.path);
    const bytes = await readFile(filePath);
    if (bytes.length !== file.byteLength || sha256Hex(bytes) !== file.sha256) {
      throw new Error(`ARTIFACT_HASH_MISMATCH: ${file.path}`);
    }

    const chapterDoc = chapterDocumentSchema.parse(JSON.parse(bytes.toString('utf8')) as unknown);
    if (
      chapterDoc.translationId !== manifest.translationId ||
      chapterDoc.contentVersion !== manifest.contentVersion ||
      chapterDoc.versificationId !== manifest.versificationId
    ) {
      throw new Error(`CHAPTER_METADATA_MISMATCH: ${file.path}`);
    }

    const expectedRelPath = `${chapterDoc.bookId}/${chapterDoc.chapter}.json`;
    if (file.path.replaceAll('\\', '/') !== expectedRelPath) {
      throw new Error(`CHAPTER_PATH_MISMATCH: expected=${expectedRelPath}, actual=${file.path}`);
    }

    const chapterKey = `${chapterDoc.bookId}.${chapterDoc.chapter}`;
    if (seenChapters.has(chapterKey)) {
      throw new Error(`DUPLICATE_CHAPTER: ${chapterKey}`);
    }
    seenChapters.add(chapterKey);

    let bookChapters = chaptersByBook.get(chapterDoc.bookId);
    if (!bookChapters) {
      bookChapters = new Set<number>();
      chaptersByBook.set(chapterDoc.bookId, bookChapters);
    }
    bookChapters.add(chapterDoc.chapter);

    const audit = auditChapterVersification(chapterDoc.bookId, chapterDoc.chapter, chapterDoc.verses);
    if (audit.issues.length > 0) {
      const firstIssue = audit.issues[0];
      throw new Error(
        `IMPORT_FAILED | ${manifest.translationId} | ${firstIssue?.coordinate ?? chapterKey} | ${firstIssue?.code ?? 'STRUCTURAL_ERROR'}`,
      );
    }

    versesChecked += audit.verseEntries;
    coveredVerseNumbers += audit.coveredVerseNumbers;
    mergedVerses.push(...audit.mergedVerses);
    omissionVerses.push(...audit.omissionVerses);
  }

  for (const [bookId, chapterNumbers] of chaptersByBook.entries()) {
    const maxChapter = Math.max(...chapterNumbers);
    for (let ch = 1; ch <= maxChapter; ch += 1) {
      if (!chapterNumbers.has(ch)) {
        throw new Error(`MISSING_CHAPTER | ${manifest.translationId} | ${bookId}.${ch}`);
      }
    }
  }

  const expectedBookCount = options.expectedBookCount ?? 66;
  if (chaptersByBook.size !== expectedBookCount) {
    throw new Error(
      `BOOK_COUNT_MISMATCH: expected=${expectedBookCount}, actual=${chaptersByBook.size}`,
    );
  }

  if (expectedBookCount === 66) {
    for (const meta of PROTESTANT_66_BOOKS) {
      if (!chaptersByBook.has(meta.bookId)) {
        throw new Error(`MISSING_CANON_BOOK: ${meta.bookId}`);
      }
    }
  }

  const checkKrvExceptions =
    options.checkOfficialKrv1961Exceptions ?? manifest.translationId === 'KRV1961';
  if (checkKrvExceptions) {
    const mergedDiff = setsEqual(mergedVerses, KRV1961_OFFICIAL_MERGED_VERSES);
    if (!mergedDiff.matches) {
      throw new Error(
        `UNEXPECTED_MERGED_VERSES: missing=[${mergedDiff.missing.join(',')}], extra=[${mergedDiff.extra.join(',')}]`,
      );
    }

    const omissionDiff = setsEqual(omissionVerses, KRV1961_OFFICIAL_OMISSION_VERSES);
    if (!omissionDiff.matches) {
      throw new Error(
        `UNEXPECTED_OMISSION_VERSES: missing=[${omissionDiff.missing.join(',')}], extra=[${omissionDiff.extra.join(',')}]`,
      );
    }
  }

  const reasons: string[] = [];
  if (manifest.publishAllowed !== true) {
    reasons.push('MANIFEST_PUBLISH_DISABLED');
  }
  if (manifest.approvalStatus !== 'APPROVED') {
    reasons.push(`MANIFEST_APPROVAL_${manifest.approvalStatus}`);
  }
  if (statusDoc) {
    if (!statusDoc.goldenVerified) {
      reasons.push('GOLDEN_NOT_VERIFIED');
    }
    if (!statusDoc.publishAllowed) {
      reasons.push('STATUS_PUBLISH_DISABLED');
    }
    if (statusDoc.errorCount > 0) {
      reasons.push(`STATUS_ERROR_COUNT_${statusDoc.errorCount}`);
    }
  }
  if (preview && !preview.publishAllowed) {
    reasons.push('PREVIEW_POINTER_NOT_PUBLISHED');
  }

  return {
    status: 'HASHES_VERIFIED',
    translationId: manifest.translationId,
    contentVersion: manifest.contentVersion,
    versificationId: manifest.versificationId,
    manifestSha256,
    approvalStatus: manifest.approvalStatus,
    files: manifest.files.length,
    booksChecked: chaptersByBook.size,
    chaptersChecked: seenChapters.size,
    versesChecked,
    coveredVerseNumbers,
    mergedVerseCount: mergedVerses.length,
    mergedVerses,
    omissionVerseCount: omissionVerses.length,
    omissionVerses,
    structuralErrorCount: 0,
    publishAllowed: manifest.publishAllowed,
    publishGate: {
      allowed: reasons.length === 0,
      reasons,
    },
  };
}
