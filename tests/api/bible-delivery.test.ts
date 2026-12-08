import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createApp } from '@pilgrim/api';
import { apiErrorSchema, bibleCatalogResponseSchema, chapterDocumentSchema } from '@pilgrim/schemas';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..');
const LOCAL_DATA_DIR = resolve(ROOT, 'data');
const LOCAL_CANDIDATE_VERSION =
  'candidate-f7321332e261bb248d94341a27aa6d57fe5c08e09445a6b750dc98cdcfdb4d86';
const HAS_LOCAL_KRV1961 = existsSync(
  resolve(LOCAL_DATA_DIR, 'generated', 'KRV1961', LOCAL_CANDIDATE_VERSION, 'manifest.json'),
);

const tempDirs: string[] = [];

afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

function sha256Hex(content: string): string {
  return createHash('sha256').update(Buffer.from(content, 'utf8')).digest('hex');
}

async function createSyntheticApiDataDir() {
  const dataDir = await mkdtemp(resolve(tmpdir(), 'pilgrim-bible-api-'));
  tempDirs.push(dataDir);

  const translationsDir = resolve(dataDir, 'translations');
  const canonsDir = resolve(dataDir, 'canons');
  const contentVersion = 'candidate-synth-1';
  const manifestDir = resolve(dataDir, 'generated', 'KRV1961', contentVersion);

  await mkdir(translationsDir, { recursive: true });
  await mkdir(canonsDir, { recursive: true });
  await mkdir(resolve(manifestDir, 'DEU'), { recursive: true });
  await mkdir(resolve(manifestDir, 'MAT'), { recursive: true });

  await copyFile(
    resolve(LOCAL_DATA_DIR, 'canons', 'PROTESTANT_66.mapping.json'),
    resolve(canonsDir, 'PROTESTANT_66.mapping.json'),
  );

  const deu6Json = JSON.stringify(
    {
      schemaVersion: 1,
      translationId: 'KRV1961',
      contentVersion,
      versificationId: 'synth-vers-1',
      bookId: 'DEU',
      chapter: 6,
      verses: [
        { verseId: '1', text: '[테스트 문장 — 신명기 6장 1절]' },
        { verseId: '18-19', text: '[테스트 문장 — 신명기 6장 18-19 병합 절]' },
      ],
    },
    null,
    2,
  );
  const deu6Path = resolve(manifestDir, 'DEU', '6.json');
  await writeFile(deu6Path, deu6Json, 'utf8');

  const mat17Json = JSON.stringify(
    {
      schemaVersion: 1,
      translationId: 'KRV1961',
      contentVersion,
      versificationId: 'synth-vers-1',
      bookId: 'MAT',
      chapter: 17,
      verses: [
        { verseId: '20', text: '[테스트 문장 — 마태복음 17장 20절]' },
        { verseId: '21', text: '(없음)' },
      ],
    },
    null,
    2,
  );
  const mat17Path = resolve(manifestDir, 'MAT', '17.json');
  await writeFile(mat17Path, mat17Json, 'utf8');

  const manifestJson = JSON.stringify(
    {
      schemaVersion: 1,
      translationId: 'KRV1961',
      contentVersion,
      versificationId: 'synth-vers-1',
      sourceHash: 'a'.repeat(64),
      pipelineHash: 'b'.repeat(64),
      approvalStatus: 'REVIEW_REQUIRED',
      publishAllowed: false,
      files: [
        {
          path: 'DEU/6.json',
          sha256: sha256Hex(deu6Json),
          byteLength: Buffer.byteLength(deu6Json, 'utf8'),
        },
        {
          path: 'MAT/17.json',
          sha256: sha256Hex(mat17Json),
          byteLength: Buffer.byteLength(mat17Json, 'utf8'),
        },
      ],
    },
    null,
    2,
  );
  await writeFile(resolve(manifestDir, 'manifest.json'), manifestJson, 'utf8');

  const statusJson = {
    schemaVersion: 1,
    translationId: 'KRV1961',
    approvalStatus: 'REVIEW_REQUIRED',
    sourceManifestId: 'c'.repeat(64),
    sourceKind: 'SYNTHETIC_TEST',
    officialCaptureHash: 'd'.repeat(64),
    officialSourceVerified: true,
    officialChapterCoverage: 2,
    licenseEvidenceId: 'KBS-FAQ-2017-10-27',
    provider: '대한성서공회(Korean Bible Society)',
    importStatus: 'REVIEW_REQUIRED',
    observedCounts: {
      books: 2,
      chapters: 2,
      verseEntries: 4,
      coveredVerseNumbers: 5,
      mergedEntries: 1,
    },
    errorCount: 0,
    suspiciousOmissionCount: 0,
    omissionMarkerCount: 1,
    officialExceptionsCompared: true,
    goldenVerified: false,
    contentVersion,
    publishAllowed: false,
  };
  await writeFile(resolve(translationsDir, 'KRV1961.status.json'), JSON.stringify(statusJson), 'utf8');

  const previewJson = {
    schemaVersion: 1,
    sourceKind: 'SYNTHETIC_TEST',
    contentVersion,
    manifestHash: sha256Hex(manifestJson),
    sourceHash: 'c'.repeat(64),
    mode: 'LOCAL_REVIEW',
    publishAllowed: false,
    report: 'data/seed/.gitkeep',
  };
  await writeFile(resolve(translationsDir, 'KRV1961.preview.json'), JSON.stringify(previewJson), 'utf8');

  return { dataDir, contentVersion, deu6Path };
}

describe('/v1/bible delivery API synthetic contract tests', () => {
  it('serves catalog and chapter with ETag / 304 and LOCAL_REVIEW headers', async () => {
    const { dataDir, contentVersion } = await createSyntheticApiDataDir();
    const app = createApp({ environment: 'development', dataDir });

    const catalogRes = await app.request('/v1/bible/catalog');
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.headers.get('Cache-Control')).toBe('private, no-store');
    expect(catalogRes.headers.get('X-Pilgrim-Delivery-Mode')).toBe('LOCAL_REVIEW');
    expect(catalogRes.headers.get('X-Pilgrim-Publish-Allowed')).toBe('false');

    const catalog = bibleCatalogResponseSchema.parse(await catalogRes.json());
    expect(catalog.totalBooks).toBe(2);
    expect(catalog.totalChapters).toBe(2);
    expect(catalog.translation.publishAllowed).toBe(false);

    const chapterRes = await app.request(`/v1/bible/KRV1961/${contentVersion}/DEU/6`);
    expect(chapterRes.status).toBe(200);
    const etag = chapterRes.headers.get('ETag');
    expect(etag).toBeTruthy();

    const doc = chapterDocumentSchema.parse(await chapterRes.json());
    expect(doc.verses.map((v) => v.verseId)).toEqual(['1', '18-19']);

    const cachedRes = await app.request(`/v1/bible/KRV1961/${contentVersion}/DEU/6`, {
      headers: { 'If-None-Match': etag ?? '' },
    });
    expect(cachedRes.status).toBe(304);
  });

  it('rejects invalid parameters (400), unknown resources (404), and unapproved prod requests (403)', async () => {
    const { dataDir, contentVersion } = await createSyntheticApiDataDir();
    const devApp = createApp({ environment: 'development', dataDir });

    const badBook = await devApp.request(`/v1/bible/KRV1961/${contentVersion}/INVALID/1`);
    expect(badBook.status).toBe(400);
    expect(apiErrorSchema.parse(await badBook.json()).error.code).toBe('INVALID_BIBLE_PARAMETER');

    const badChapter = await devApp.request(`/v1/bible/KRV1961/${contentVersion}/DEU/0`);
    expect(badChapter.status).toBe(400);

    const missingChapter = await devApp.request(`/v1/bible/KRV1961/${contentVersion}/DEU/99`);
    expect(missingChapter.status).toBe(404);

    const missingVersion = await devApp.request('/v1/bible/KRV1961/wrong-version/DEU/6');
    expect(missingVersion.status).toBe(404);

    const missingTranslation = await devApp.request(`/v1/bible/OTHER/${contentVersion}/DEU/6`);
    expect(missingTranslation.status).toBe(404);

    const prodApp = createApp({
      environment: 'production',
      dataDir,
      pepperKeyRing: { activeVersion: 'v1', keys: { v1: 'test-prod-pepper-key-16-chars' } },
    });
    const prodCatalog = await prodApp.request('/v1/bible/catalog');
    expect(prodCatalog.status).toBe(403);
    expect(apiErrorSchema.parse(await prodCatalog.json()).error.code).toBe('BIBLE_NOT_PUBLISHED');

    const prodChapter = await prodApp.request(`/v1/bible/KRV1961/${contentVersion}/DEU/6`);
    expect(prodChapter.status).toBe(403);
    expect(apiErrorSchema.parse(await prodChapter.json()).error.code).toBe('BIBLE_NOT_PUBLISHED');
  });

  it('detects tampered chapter integrity (500) and missing data directory (503)', async () => {
    const { dataDir, contentVersion, deu6Path } = await createSyntheticApiDataDir();
    await writeFile(deu6Path, '{"corrupted":true}', 'utf8');

    const devApp = createApp({ environment: 'development', dataDir });
    const integrityRes = await devApp.request(`/v1/bible/KRV1961/${contentVersion}/DEU/6`);
    expect(integrityRes.status).toBe(500);
    expect(apiErrorSchema.parse(await integrityRes.json()).error.code).toBe(
      'ARTIFACT_INTEGRITY_ERROR',
    );

    const emptyDir = await mkdtemp(resolve(tmpdir(), 'pilgrim-empty-data-'));
    tempDirs.push(emptyDir);
    const unavailableApp = createApp({ environment: 'development', dataDir: emptyDir });
    const unavailableRes = await unavailableApp.request('/v1/bible/catalog');
    expect(unavailableRes.status).toBe(503);
    expect(apiErrorSchema.parse(await unavailableRes.json()).error.code).toBe(
      'BIBLE_DATA_UNAVAILABLE',
    );
  });
});

describe.runIf(HAS_LOCAL_KRV1961)('/v1/bible delivery API against local KRV1961 artifacts', () => {
  const devApp = createApp({ environment: 'development', dataDir: LOCAL_DATA_DIR });
  const prodApp = createApp({
    environment: 'production',
    dataDir: LOCAL_DATA_DIR,
    pepperKeyRing: { activeVersion: 'v1', keys: { v1: 'test-prod-pepper-key-16-chars' } },
  });

  it('serves 66-book catalog, merged DEU 6:18-19, omission MAT 17:21, 304 ETag, and blocks prod', async () => {
    const catalogRes = await devApp.request('/v1/bible/catalog');
    expect(catalogRes.status).toBe(200);
    const catalog = bibleCatalogResponseSchema.parse(await catalogRes.json());
    expect(catalog.totalBooks).toBe(66);
    expect(catalog.totalChapters).toBe(1189);
    expect(catalog.deliveryMode).toBe('LOCAL_REVIEW');
    expect(catalog.translation.publishAllowed).toBe(false);

    const deu6Res = await devApp.request(
      `/v1/bible/KRV1961/${LOCAL_CANDIDATE_VERSION}/DEU/6`,
    );
    expect(deu6Res.status).toBe(200);
    const etag = deu6Res.headers.get('ETag');
    const deu6 = chapterDocumentSchema.parse(await deu6Res.json());
    expect(deu6.verses.some((v) => v.verseId === '18-19')).toBe(true);

    const deu6Cached = await devApp.request(
      `/v1/bible/KRV1961/${LOCAL_CANDIDATE_VERSION}/DEU/6`,
      { headers: { 'If-None-Match': etag ?? '' } },
    );
    expect(deu6Cached.status).toBe(304);

    const mat17Res = await devApp.request(
      `/v1/bible/KRV1961/${LOCAL_CANDIDATE_VERSION}/MAT/17`,
    );
    expect(mat17Res.status).toBe(200);
    const mat17 = chapterDocumentSchema.parse(await mat17Res.json());
    expect(mat17.verses.find((v) => v.verseId === '21')?.text).toBe('(없음)');

    const prodRes = await prodApp.request(
      `/v1/bible/KRV1961/${LOCAL_CANDIDATE_VERSION}/DEU/6`,
    );
    expect(prodRes.status).toBe(403);
  });
});
