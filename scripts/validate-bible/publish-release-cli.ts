import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  bibleManifestSchema,
  biblePreviewPointerSchema,
  chapterDocumentSchema,
  translationStatusSchema,
} from '@pilgrim/schemas';
import { validateArtifact } from './artifact.ts';
import { evaluateGoldenDataset } from './golden.ts';

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function prepareReleaseBundle(): Promise<void> {
  const { values } = parseArgs({
    options: {
      'candidate-manifest': { type: 'string' },
      status: { type: 'string' },
      golden: { type: 'string' },
      out: { type: 'string' },
      'content-version': { type: 'string' },
    },
    strict: true,
  });

  if (!values['candidate-manifest'] || !values.status || !values.golden || !values.out) {
    console.error(
      'Usage: node --experimental-strip-types scripts/validate-bible/publish-release-cli.ts --candidate-manifest <path> --status <path> --golden <path> --out <dir> [--content-version <ver>]',
    );
    process.exit(1);
  }

  const candidateManifestPath = resolve(values['candidate-manifest']);
  const candidateBaseDir = dirname(candidateManifestPath);
  const candidateValidation = await validateArtifact(candidateManifestPath);
  if (candidateValidation.structuralErrorCount > 0) {
    throw new Error(`CANDIDATE_STRUCTURAL_ERRORS=${candidateValidation.structuralErrorCount}`);
  }

  const goldenEvaluation = await evaluateGoldenDataset(resolve(values.golden), candidateManifestPath);
  if (!goldenEvaluation.publishEligible) {
    throw new Error(
      `GOLDEN_NOT_ELIGIBLE: status=${goldenEvaluation.status}, mismatch=${goldenEvaluation.mismatchCount}, pending=${goldenEvaluation.pendingHumanCount}`,
    );
  }

  const candidateManifest = bibleManifestSchema.parse(
    JSON.parse(await readFile(candidateManifestPath, 'utf8')) as unknown,
  );
  const candidateStatus = translationStatusSchema.parse(
    JSON.parse(await readFile(resolve(values.status), 'utf8')) as unknown,
  );

  const publishedVersion =
    values['content-version']?.trim() ||
    `krv1961-pub-${candidateManifest.sourceHash.slice(0, 12)}`;

  const outDir = resolve(values.out);
  const translationDir = resolve(outDir, 'translations');
  const releaseVersionDir = resolve(outDir, candidateManifest.translationId, publishedVersion);

  await rm(releaseVersionDir, { recursive: true, force: true });
  await mkdir(translationDir, { recursive: true });
  await mkdir(releaseVersionDir, { recursive: true });

  const publishedFiles: Array<{ path: string; sha256: string; byteLength: number }> = [];

  for (const fileEntry of candidateManifest.files) {
    const srcChapterPath = resolve(candidateBaseDir, fileEntry.path);
    const srcBytes = await readFile(srcChapterPath);
    if (srcBytes.length !== fileEntry.byteLength || sha256Hex(srcBytes) !== fileEntry.sha256) {
      throw new Error(`CANDIDATE_CHAPTER_HASH_MISMATCH: ${fileEntry.path}`);
    }

    const parsedChapter = chapterDocumentSchema.parse(JSON.parse(srcBytes.toString('utf8')) as unknown);
    const updatedChapter = {
      ...parsedChapter,
      contentVersion: publishedVersion,
    };
    const outBytes = Buffer.from(`${JSON.stringify(updatedChapter, null, 2)}\n`, 'utf8');
    const safeRel = fileEntry.path.replaceAll('\\', '/');
    const destChapterPath = resolve(releaseVersionDir, safeRel);
    await mkdir(dirname(destChapterPath), { recursive: true });
    await writeFile(destChapterPath, outBytes);

    publishedFiles.push({
      path: safeRel,
      sha256: sha256Hex(outBytes),
      byteLength: outBytes.length,
    });
  }

  const publishedManifest = bibleManifestSchema.parse({
    schemaVersion: candidateManifest.schemaVersion,
    translationId: candidateManifest.translationId,
    contentVersion: publishedVersion,
    versificationId: candidateManifest.versificationId,
    sourceHash: candidateManifest.sourceHash,
    pipelineHash: candidateManifest.pipelineHash,
    approvalStatus: 'APPROVED',
    publishAllowed: true,
    files: publishedFiles,
  });
  const manifestBytes = Buffer.from(`${JSON.stringify(publishedManifest, null, 2)}\n`, 'utf8');
  const publishedManifestPath = resolve(releaseVersionDir, 'manifest.json');
  await writeFile(publishedManifestPath, manifestBytes);
  const manifestHash = sha256Hex(manifestBytes);

  const publishedStatus = translationStatusSchema.parse({
    ...candidateStatus,
    approvalStatus: 'APPROVED',
    importStatus: 'APPROVED',
    goldenVerified: true,
    contentVersion: publishedVersion,
    publishAllowed: true,
  });
  const statusPath = resolve(translationDir, `${candidateManifest.translationId}.status.json`);
  await writeFile(statusPath, `${JSON.stringify(publishedStatus, null, 2)}\n`, 'utf8');

  const publishedPreview = biblePreviewPointerSchema.parse({
    schemaVersion: 1,
    sourceKind: candidateStatus.sourceKind,
    contentVersion: publishedVersion,
    manifestHash,
    sourceHash: candidateManifest.sourceHash,
    mode: 'PUBLIC',
    publishAllowed: true,
    report: `data/normalized/KBS-HAN/${candidateManifest.sourceHash}/report.json`,
  });
  const previewPath = resolve(translationDir, `${candidateManifest.translationId}.preview.json`);
  await writeFile(previewPath, `${JSON.stringify(publishedPreview, null, 2)}\n`, 'utf8');

  const verifiedRelease = await validateArtifact(publishedManifestPath, {
    statusPath,
    previewPath,
  });
  if (!verifiedRelease.publishGate.allowed) {
    throw new Error(
      `RELEASE_PUBLISH_GATE_FAILED: ${verifiedRelease.publishGate.reasons.join(', ')}`,
    );
  }

  console.log(
    JSON.stringify(
      {
        status: 'RELEASE_BUNDLE_READY',
        translationId: publishedManifest.translationId,
        contentVersion: publishedVersion,
        manifestSha256: manifestHash,
        files: verifiedRelease.files,
        booksChecked: verifiedRelease.booksChecked,
        chaptersChecked: verifiedRelease.chaptersChecked,
        versesChecked: verifiedRelease.versesChecked,
        publishAllowed: verifiedRelease.publishAllowed,
        publishGate: verifiedRelease.publishGate,
      },
      null,
      2,
    ),
  );
}

prepareReleaseBundle().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'RELEASE_PREPARE_FAILED');
  process.exitCode = 1;
});
