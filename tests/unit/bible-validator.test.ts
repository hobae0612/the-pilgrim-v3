import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import type { GoldenDataset } from '@pilgrim/types';
import { afterAll, describe, expect, it } from 'vitest';
import { validateArtifact } from '../../scripts/validate-bible/artifact.ts';
import { evaluateGoldenDataset } from '../../scripts/validate-bible/golden.ts';

const ROOT = resolve(import.meta.dirname, '..', '..');
const LOCAL_CANDIDATE_VERSION =
  'candidate-f7321332e261bb248d94341a27aa6d57fe5c08e09445a6b750dc98cdcfdb4d86';
const LOCAL_MANIFEST_PATH = resolve(
  ROOT,
  'data',
  'generated',
  'KRV1961',
  LOCAL_CANDIDATE_VERSION,
  'manifest.json',
);
const LOCAL_STATUS_PATH = resolve(ROOT, 'data', 'translations', 'KRV1961.status.json');
const LOCAL_PREVIEW_PATH = resolve(ROOT, 'data', 'translations', 'KRV1961.preview.json');
const LOCAL_GOLDEN_TEMPLATE_PATH = resolve(
  ROOT,
  'data',
  'translations',
  'KRV1961.golden.template.json',
);

const HAS_LOCAL_KRV1961 = existsSync(LOCAL_MANIFEST_PATH);

const tempDirs: string[] = [];

afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

function sha256Hex(content: string): string {
  return createHash('sha256').update(Buffer.from(content, 'utf8')).digest('hex');
}

async function createSyntheticManifestFixture(options?: {
  verses?: Array<{ verseId: string; text: string }>;
  tamperFileAfterHash?: boolean;
  entryPathOverride?: string;
}) {
  const dir = await mkdtemp(resolve(tmpdir(), 'pilgrim-validator-'));
  tempDirs.push(dir);

  const verses = options?.verses ?? [
    { verseId: '1', text: '[테스트 문장 1] 첫 번째 테스트 절입니다.' },
    { verseId: '2-3', text: '[테스트 문장 2-3] 병합 절 테스트입니다.' },
    { verseId: '4', text: '(없음)' },
  ];

  const relPath = 'GEN/1.json';
  const chapterPath = resolve(dir, relPath);
  await mkdir(dirname(chapterPath), { recursive: true });

  const chapterJson = JSON.stringify(
    {
      schemaVersion: 1,
      translationId: 'SYNTH',
      contentVersion: 'synth-v1',
      versificationId: 'synth-vers-1',
      bookId: 'GEN',
      chapter: 1,
      verses,
    },
    null,
    2,
  );
  await writeFile(chapterPath, chapterJson, 'utf8');

  const byteLength = Buffer.byteLength(chapterJson, 'utf8');
  const sha256 = sha256Hex(chapterJson);

  if (options?.tamperFileAfterHash) {
    await writeFile(chapterPath, `${chapterJson}\n`, 'utf8');
  }

  const manifestPath = resolve(dir, 'manifest.json');
  const manifestJson = JSON.stringify(
    {
      schemaVersion: 1,
      translationId: 'SYNTH',
      contentVersion: 'synth-v1',
      versificationId: 'synth-vers-1',
      sourceHash: 'a'.repeat(64),
      pipelineHash: 'b'.repeat(64),
      approvalStatus: 'REVIEW_REQUIRED',
      publishAllowed: false,
      files: [
        {
          path: options?.entryPathOverride ?? relPath,
          sha256,
          byteLength,
        },
      ],
    },
    null,
    2,
  );
  await writeFile(manifestPath, manifestJson, 'utf8');

  return { dir, manifestPath };
}

describe('bible validator synthetic contract tests', () => {
  it('verifies hashes, structure, and publish gate on a valid synthetic manifest', async () => {
    const { manifestPath } = await createSyntheticManifestFixture();
    const result = await validateArtifact(manifestPath, {
      expectedBookCount: 1,
      checkOfficialKrv1961Exceptions: false,
    });

    expect(result.status).toBe('HASHES_VERIFIED');
    expect(result.booksChecked).toBe(1);
    expect(result.chaptersChecked).toBe(1);
    expect(result.versesChecked).toBe(3);
    expect(result.coveredVerseNumbers).toBe(4);
    expect(result.mergedVerses).toEqual(['GEN.1.2-3']);
    expect(result.omissionVerses).toEqual(['GEN.1.4']);
    expect(result.structuralErrorCount).toBe(0);
    expect(result.publishAllowed).toBe(false);
    expect(result.publishGate.allowed).toBe(false);
    expect(result.publishGate.reasons).toContain('MANIFEST_PUBLISH_DISABLED');
  });

  it('rejects tampered artifact hash, path traversal, and non-contiguous verses', async () => {
    const tampered = await createSyntheticManifestFixture({ tamperFileAfterHash: true });
    await expect(
      validateArtifact(tampered.manifestPath, {
        expectedBookCount: 1,
        checkOfficialKrv1961Exceptions: false,
      }),
    ).rejects.toThrow(/ARTIFACT_HASH_MISMATCH/);

    const traversal = await createSyntheticManifestFixture({ entryPathOverride: '../GEN/1.json' });
    await expect(
      validateArtifact(traversal.manifestPath, {
        expectedBookCount: 1,
        checkOfficialKrv1961Exceptions: false,
      }),
    ).rejects.toThrow(/MANIFEST_PATH_TRAVERSAL/);

    const gapped = await createSyntheticManifestFixture({
      verses: [
        { verseId: '1', text: '[테스트 1]' },
        { verseId: '3', text: '[테스트 3 — 2절 누락]' },
      ],
    });
    await expect(
      validateArtifact(gapped.manifestPath, {
        expectedBookCount: 1,
        checkOfficialKrv1961Exceptions: false,
      }),
    ).rejects.toThrow(/IMPORT_FAILED/);
  });

  it('evaluates Golden Dataset with strict human sign-off and exact character matching', async () => {
    const { dir, manifestPath } = await createSyntheticManifestFixture();

    const pendingGolden: GoldenDataset = {
      schemaVersion: 1,
      translationId: 'SYNTH',
      targetContentVersion: 'synth-v1',
      approvalStatus: 'PENDING_HUMAN_REVIEW',
      policyNotice: 'synthetic test',
      samples: [
        {
          id: 's1',
          category: 'BOUNDARY',
          bookId: 'GEN',
          chapter: 1,
          verseId: '1',
          expectedText: null,
          status: 'PENDING_HUMAN_REVIEW',
          verifiedBy: null,
          verifiedAt: null,
          sourceNote: 'pending',
        },
      ],
    };
    const pendingPath = resolve(dir, 'golden-pending.json');
    await writeFile(pendingPath, JSON.stringify(pendingGolden, null, 2), 'utf8');

    const pendingEval = await evaluateGoldenDataset(pendingPath, manifestPath);
    expect(pendingEval.status).toBe('PENDING_HUMAN_REVIEW');
    expect(pendingEval.publishEligible).toBe(false);
    expect(pendingEval.pendingHumanCount).toBe(1);

    const passedGolden: GoldenDataset = {
      schemaVersion: 1,
      translationId: 'SYNTH',
      targetContentVersion: 'synth-v1',
      approvalStatus: 'VERIFIED',
      policyNotice: 'synthetic test',
      samples: [
        {
          id: 's1',
          category: 'BOUNDARY',
          bookId: 'GEN',
          chapter: 1,
          verseId: '1',
          expectedText: '[테스트 문장 1] 첫 번째 테스트 절입니다.',
          status: 'VERIFIED_BY_HUMAN',
          verifiedBy: 'operator-1',
          verifiedAt: '2026-12-08T05:00:00.000Z',
          sourceNote: 'verified',
        },
      ],
    };
    const passedPath = resolve(dir, 'golden-passed.json');
    await writeFile(passedPath, JSON.stringify(passedGolden, null, 2), 'utf8');

    const passedEval = await evaluateGoldenDataset(passedPath, manifestPath);
    expect(passedEval.status).toBe('GOLDEN_PASSED');
    expect(passedEval.publishEligible).toBe(true);
    expect(passedEval.matchedCount).toBe(1);

    // Must NOT auto-trim whitespace when comparing Golden truth (§8.2 & §8.4)
    const whitespaceMismatchGolden: GoldenDataset = {
      ...passedGolden,
      samples: [
        {
          id: 's1',
          category: 'BOUNDARY',
          bookId: 'GEN',
          chapter: 1,
          verseId: '1',
          expectedText: '[테스트 문장 1] 첫 번째 테스트 절입니다. ',
          status: 'VERIFIED_BY_HUMAN',
          verifiedBy: 'operator-1',
          verifiedAt: '2026-12-08T05:00:00.000Z',
          sourceNote: 'trailing space mismatch',
        },
      ],
    };
    const mismatchPath = resolve(dir, 'golden-mismatch.json');
    await writeFile(mismatchPath, JSON.stringify(whitespaceMismatchGolden, null, 2), 'utf8');

    const mismatchEval = await evaluateGoldenDataset(mismatchPath, manifestPath);
    expect(mismatchEval.status).toBe('GOLDEN_FAILED');
    expect(mismatchEval.publishEligible).toBe(false);
    expect(mismatchEval.mismatchCount).toBe(1);
  });
});

describe.runIf(HAS_LOCAL_KRV1961)('KRV1961 full artifact and Golden template check', () => {
  it('validates all 66 books, 1189 chapters, 31081 entries, 19 merged & 13 omission verses with 0 errors', async () => {
    const result = await validateArtifact(LOCAL_MANIFEST_PATH, {
      statusPath: LOCAL_STATUS_PATH,
      previewPath: LOCAL_PREVIEW_PATH,
    });

    expect(result.status).toBe('HASHES_VERIFIED');
    expect(result.booksChecked).toBe(66);
    expect(result.chaptersChecked).toBe(1189);
    expect(result.versesChecked).toBe(31081);
    expect(result.coveredVerseNumbers).toBe(31102);
    expect(result.mergedVerseCount).toBe(19);
    expect(result.omissionVerseCount).toBe(13);
    expect(result.structuralErrorCount).toBe(0);
    expect(result.publishAllowed).toBe(false);
    expect(result.publishGate.allowed).toBe(false);
    expect(result.publishGate.reasons).not.toContain('GOLDEN_NOT_VERIFIED');
    expect(result.publishGate.reasons).toContain('STATUS_PUBLISH_DISABLED');
  }, 15_000);

  it('verifies Golden template coordinates exist while staying unapproved (D-05 template)', async () => {
    const goldenRaw = JSON.parse(
      await readFile(LOCAL_GOLDEN_TEMPLATE_PATH, 'utf8'),
    ) as GoldenDataset;
    expect(goldenRaw.samples.every((sample) => sample.expectedText === null)).toBe(true);

    const evaluation = await evaluateGoldenDataset(LOCAL_GOLDEN_TEMPLATE_PATH, LOCAL_MANIFEST_PATH);
    expect(evaluation.status).toBe('PENDING_HUMAN_REVIEW');
    expect(evaluation.publishEligible).toBe(false);
    expect(evaluation.totalSamples).toBe(22);
    expect(evaluation.pendingHumanCount).toBe(22);
    expect(evaluation.mismatchCount).toBe(0);
    expect(evaluation.missingCoordinateCount).toBe(0);
  });

  it('passes --strict verification when local golden.verified.json exists', async () => {
    const verifiedPath = resolve(
      ROOT,
      'data',
      'generated',
      'KRV1961',
      LOCAL_CANDIDATE_VERSION,
      'golden.verified.json',
    );
    if (!existsSync(verifiedPath)) {
      return;
    }

    const evaluation = await evaluateGoldenDataset(verifiedPath, LOCAL_MANIFEST_PATH);
    expect(evaluation.status).toBe('GOLDEN_PASSED');
    expect(evaluation.publishEligible).toBe(true);
    expect(evaluation.matchedCount).toBe(22);
    expect(evaluation.mismatchCount).toBe(0);
  });
});
