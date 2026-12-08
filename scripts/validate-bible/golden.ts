import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import {
  bibleManifestSchema,
  chapterDocumentSchema,
  goldenDatasetSchema,
} from '@pilgrim/schemas';
import type { BibleManifestFile, ChapterDocumentDto, GoldenSampleCategory } from '@pilgrim/types';

export type GoldenSampleMatchStatus =
  | 'MATCH'
  | 'MISMATCH'
  | 'PENDING_HUMAN_REVIEW'
  | 'MISSING_COORDINATE';

export interface GoldenSampleCheckEntry {
  id: string;
  category: GoldenSampleCategory;
  coordinate: string;
  status: GoldenSampleMatchStatus;
  verifiedBy: string | null;
  expectedSha256: string | null;
  actualSha256: string | null;
}

export interface GoldenEvaluationResult {
  status: 'PENDING_HUMAN_REVIEW' | 'GOLDEN_PASSED' | 'GOLDEN_FAILED';
  translationId: string;
  contentVersion: string;
  approvalStatus: 'PENDING_HUMAN_REVIEW' | 'VERIFIED';
  publishEligible: boolean;
  totalSamples: number;
  matchedCount: number;
  pendingHumanCount: number;
  mismatchCount: number;
  missingCoordinateCount: number;
  results: GoldenSampleCheckEntry[];
}

function sha256Bytes(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function sha256Text(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

function resolveSafeManifestChild(baseDir: string, entryPath: string): string {
  const fullPath = resolve(baseDir, entryPath);
  const rel = relative(baseDir, fullPath);
  if (rel.startsWith('..') || rel.includes(':')) {
    throw new Error(`MANIFEST_PATH_TRAVERSAL: ${entryPath}`);
  }
  return fullPath;
}

export async function evaluateGoldenDataset(
  goldenPath: string,
  manifestPath: string,
): Promise<GoldenEvaluationResult> {
  const rawGolden = JSON.parse(await readFile(resolve(goldenPath), 'utf8')) as unknown;
  const golden = goldenDatasetSchema.parse(rawGolden);

  const resolvedManifest = resolve(manifestPath);
  const rawManifest = JSON.parse(await readFile(resolvedManifest, 'utf8')) as unknown;
  const manifest = bibleManifestSchema.parse(rawManifest);

  if (
    manifest.translationId !== golden.translationId ||
    manifest.contentVersion !== golden.targetContentVersion
  ) {
    throw new Error(
      `GOLDEN_VERSION_MISMATCH: expected=${golden.translationId}@${golden.targetContentVersion}, actual=${manifest.translationId}@${manifest.contentVersion}`,
    );
  }

  const baseDir = dirname(resolvedManifest);
  const fileIndex = new Map<string, BibleManifestFile>();
  for (const file of manifest.files) {
    fileIndex.set(file.path.replaceAll('\\', '/'), file);
  }

  const chapterCache = new Map<string, ChapterDocumentDto>();

  async function loadVerifiedChapter(chapterRelPath: string): Promise<ChapterDocumentDto | null> {
    const cached = chapterCache.get(chapterRelPath);
    if (cached) {
      return cached;
    }

    const entry = fileIndex.get(chapterRelPath);
    if (!entry) {
      return null;
    }

    const fullPath = resolveSafeManifestChild(baseDir, entry.path);
    const bytes = await readFile(fullPath);
    if (bytes.length !== entry.byteLength || sha256Bytes(bytes) !== entry.sha256) {
      throw new Error(`ARTIFACT_HASH_MISMATCH: ${entry.path}`);
    }

    const parsed = chapterDocumentSchema.parse(JSON.parse(bytes.toString('utf8')) as unknown);
    chapterCache.set(chapterRelPath, parsed);
    return parsed;
  }

  let matchedCount = 0;
  let pendingHumanCount = 0;
  let mismatchCount = 0;
  let missingCoordinateCount = 0;
  const results: GoldenSampleCheckEntry[] = [];

  for (const sample of golden.samples) {
    const coordinate = `${sample.bookId}.${sample.chapter}.${sample.verseId}`;
    const chapterRelPath = `${sample.bookId}/${sample.chapter}.json`;
    const chapterDoc = await loadVerifiedChapter(chapterRelPath);
    const actualVerse = chapterDoc?.verses.find((v) => v.verseId === sample.verseId) ?? null;

    if (!chapterDoc || !actualVerse) {
      missingCoordinateCount += 1;
      results.push({
        id: sample.id,
        category: sample.category,
        coordinate,
        status: 'MISSING_COORDINATE',
        verifiedBy: sample.verifiedBy,
        expectedSha256: sample.expectedText !== null ? sha256Text(sample.expectedText) : null,
        actualSha256: null,
      });
      continue;
    }

    if (
      sample.status === 'PENDING_HUMAN_REVIEW' ||
      sample.expectedText === null ||
      sample.verifiedBy === null ||
      sample.verifiedAt === null
    ) {
      pendingHumanCount += 1;
      results.push({
        id: sample.id,
        category: sample.category,
        coordinate,
        status: 'PENDING_HUMAN_REVIEW',
        verifiedBy: sample.verifiedBy,
        expectedSha256: null,
        actualSha256: sha256Text(actualVerse.text),
      });
      continue;
    }

    const expectedSha = sha256Text(sample.expectedText);
    const actualSha = sha256Text(actualVerse.text);

    if (actualVerse.text === sample.expectedText) {
      matchedCount += 1;
      results.push({
        id: sample.id,
        category: sample.category,
        coordinate,
        status: 'MATCH',
        verifiedBy: sample.verifiedBy,
        expectedSha256: expectedSha,
        actualSha256: actualSha,
      });
    } else {
      mismatchCount += 1;
      results.push({
        id: sample.id,
        category: sample.category,
        coordinate,
        status: 'MISMATCH',
        verifiedBy: sample.verifiedBy,
        expectedSha256: expectedSha,
        actualSha256: actualSha,
      });
    }
  }

  let status: GoldenEvaluationResult['status'];
  let publishEligible = false;
  if (mismatchCount > 0 || missingCoordinateCount > 0) {
    status = 'GOLDEN_FAILED';
  } else if (pendingHumanCount > 0 || golden.approvalStatus !== 'VERIFIED') {
    status = 'PENDING_HUMAN_REVIEW';
  } else {
    status = 'GOLDEN_PASSED';
    publishEligible = true;
  }

  return {
    status,
    translationId: golden.translationId,
    contentVersion: golden.targetContentVersion,
    approvalStatus: golden.approvalStatus,
    publishEligible,
    totalSamples: golden.samples.length,
    matchedCount,
    pendingHumanCount,
    mismatchCount,
    missingCoordinateCount,
    results,
  };
}
