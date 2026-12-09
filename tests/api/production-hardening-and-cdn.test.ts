import { createHash } from 'node:crypto';
import { BibleDeliveryError, CdnBibleDeliveryService, createApp } from '@pilgrim/api';
import { describe, expect, it } from 'vitest';

function sha256Hex(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('production ops middleware and CDN bible delivery', () => {
  it('enforces explicit CORS allowlist on regular and preflight requests', async () => {
    const app = createApp({
      environment: 'production',
      allowedOrigins: ['https://app.pilgrim.test'],
      pepperKeyRing: {
        activeVersion: 'v1',
        keys: { v1: 'test-production-pepper-key-at-least-16-bytes' },
      },
    });

    const sameOriginRes = await app.request('/healthz');
    expect(sameOriginRes.status).toBe(200);
    expect(sameOriginRes.headers.get('Strict-Transport-Security')).toContain('max-age=');

    const allowedPreflight = await app.request('/v1/offline-policy', {
      method: 'OPTIONS',
      headers: { Origin: 'https://app.pilgrim.test' },
    });
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://app.pilgrim.test',
    );

    const allowedGet = await app.request('/v1/offline-policy', {
      headers: { Origin: 'https://app.pilgrim.test' },
    });
    expect(allowedGet.status).toBe(200);
    expect(allowedGet.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://app.pilgrim.test',
    );

    const blockedRes = await app.request('/v1/offline-policy', {
      headers: { Origin: 'https://evil.example' },
    });
    expect(blockedRes.status).toBe(403);
    const blockedBody = (await blockedRes.json()) as { error: { code: string } };
    expect(blockedBody.error.code).toBe('CORS_ORIGIN_DENIED');
  });

  it('applies API rate limits with headers while exempting health probes', async () => {
    const app = createApp({
      environment: 'test',
      rateLimit: {
        windowMs: 60_000,
        maxRequests: 2,
        adminMaxRequests: 1,
      },
    });

    for (let i = 0; i < 4; i++) {
      const h = await app.request('/healthz');
      const r = await app.request('/readyz');
      expect(h.status).toBe(200);
      expect(r.status).toBe(200);
    }

    const r1 = await app.request('/v1/offline-policy');
    const r2 = await app.request('/v1/offline-policy');
    const r3 = await app.request('/v1/offline-policy');

    expect(r1.status).toBe(200);
    expect(r1.headers.get('X-RateLimit-Limit')).toBe('2');
    expect(r1.headers.get('X-RateLimit-Remaining')).toBe('1');
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(r3.headers.get('Retry-After')).toBeTruthy();
    const r3Body = (await r3.json()) as { error: { code: string; retryable: boolean } };
    expect(r3Body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(r3Body.error.retryable).toBe(true);
  });

  it('logs sanitized request telemetry without exposing authorization headers', async () => {
    const loggedEntries: Array<Record<string, unknown>> = [];
    const app = createApp({
      environment: 'test',
      logSink: (entry) => {
        loggedEntries.push(entry);
      },
    });

    const res = await app.request('/v1/offline-policy', {
      headers: {
        Authorization: 'Bearer super-secret-id-token',
      },
    });
    expect(res.status).toBe(200);
    expect(loggedEntries).toHaveLength(1);
    const serialized = JSON.stringify(loggedEntries[0]);
    expect(serialized).toContain('http_request');
    expect(serialized).toContain('/v1/offline-policy');
    expect(serialized).not.toContain('super-secret-id-token');
  });

  it('hard-blocks CdnBibleDeliveryService when publishAllowed is false with zero network fetches', async () => {
    let fetchCalls = 0;
    const cdnService = new CdnBibleDeliveryService({
      baseUrl: 'https://cdn.pilgrim.test/bible',
      publishAllowed: false,
      fetchImpl: async () => {
        fetchCalls += 1;
        return new Response('unexpected', { status: 500 });
      },
    });

    await expect(cdnService.getCatalog()).rejects.toMatchObject({
      code: 'BIBLE_NOT_PUBLISHED',
      status: 403,
    });
    await expect(
      cdnService.getChapterWithMeta({
        translationId: 'KRV1961',
        contentVersion: 'candidate-v1',
        bookId: 'GEN',
        chapter: 1,
      }),
    ).rejects.toBeInstanceOf(BibleDeliveryError);
    expect(fetchCalls).toBe(0);
  });

  it('rejects unapproved manifests and SHA-256 tampered chapters while serving valid CDN chapters with ETag', async () => {
    const validChapterBytes = Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        translationId: 'KRV1961',
        contentVersion: 'cdn-v1',
        versificationId: 'KRV1961-v1',
        bookId: 'GEN',
        chapter: 1,
        verses: [{ verseId: '1', text: '태초에 하나님이 천지를 창조하시니라' }],
      }),
      'utf8',
    );
    const chapterSha = sha256Hex(validChapterBytes);

    const unapprovedManifest = Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        translationId: 'KRV1961',
        contentVersion: 'cdn-v1',
        versificationId: 'KRV1961-v1',
        sourceHash: 'a'.repeat(64),
        pipelineHash: 'b'.repeat(64),
        approvalStatus: 'REVIEW_REQUIRED',
        publishAllowed: false,
        files: [{ path: 'GEN/1.json', sha256: chapterSha, byteLength: validChapterBytes.length }],
      }),
      'utf8',
    );

    const blockedManifestService = new CdnBibleDeliveryService({
      baseUrl: 'https://cdn.pilgrim.test/bible',
      contentVersion: 'cdn-v1',
      publishAllowed: true,
      fetchImpl: async () => new Response(unapprovedManifest, { status: 200 }),
    });

    await expect(blockedManifestService.getCatalog()).rejects.toMatchObject({
      code: 'BIBLE_NOT_PUBLISHED',
      status: 403,
    });

    const approvedManifest = Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        translationId: 'KRV1961',
        contentVersion: 'cdn-v1',
        versificationId: 'KRV1961-v1',
        sourceHash: 'a'.repeat(64),
        pipelineHash: 'b'.repeat(64),
        approvalStatus: 'APPROVED',
        publishAllowed: true,
        files: [{ path: 'GEN/1.json', sha256: chapterSha, byteLength: validChapterBytes.length }],
      }),
      'utf8',
    );

    const tamperedService = new CdnBibleDeliveryService({
      baseUrl: 'https://cdn.pilgrim.test/bible',
      contentVersion: 'cdn-v1',
      publishAllowed: true,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/manifest.json')) {
          return new Response(approvedManifest, { status: 200 });
        }
        return new Response('{"tampered":true}', { status: 200 });
      },
    });

    await expect(
      tamperedService.getChapterWithMeta({
        translationId: 'KRV1961',
        contentVersion: 'cdn-v1',
        bookId: 'GEN',
        chapter: 1,
      }),
    ).rejects.toMatchObject({
      code: 'ARTIFACT_INTEGRITY_ERROR',
      status: 500,
    });

    const validService = new CdnBibleDeliveryService({
      baseUrl: 'https://cdn.pilgrim.test/bible',
      contentVersion: 'cdn-v1',
      publishAllowed: true,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/manifest.json')) {
          return new Response(approvedManifest, { status: 200 });
        }
        if (url.endsWith('/GEN/1.json')) {
          return new Response(validChapterBytes, { status: 200 });
        }
        return new Response('Not Found', { status: 404 });
      },
    });

    const catalog = await validService.getCatalog();
    expect(catalog.deliveryMode).toBe('PUBLIC');
    expect(catalog.translation.publishAllowed).toBe(true);
    expect(catalog.totalChapters).toBe(1);

    const chapter = await validService.getChapterWithMeta({
      translationId: 'KRV1961',
      contentVersion: 'cdn-v1',
      bookId: 'GEN',
      chapter: 1,
    });
    expect(chapter.deliveryMode).toBe('PUBLIC');
    expect(chapter.publishAllowed).toBe(true);
    expect(chapter.sha256).toBe(chapterSha);
    expect(chapter.etag).toBe(`"sha256-${chapterSha}"`);
    expect(chapter.document.verses[0]?.text).toContain('태초에');
  });

  it('serves /v1/healthz and returns 403 BIBLE_NOT_PUBLISHED in production even without local data directory', async () => {
    const app = createApp({
      environment: 'production',
      dataDir: '/non-existent-data-dir-in-container',
      allowedOrigins: ['https://the-pilgrim-prod.web.app'],
      pepperKeyRing: {
        activeVersion: 'v1',
        keys: { v1: 'test-production-pepper-key-at-least-16-bytes' },
      },
    });

    const healthRes = await app.request('/v1/healthz');
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toMatchObject({
      ok: true,
      service: 'pilgrim-api',
      env: 'production',
    });

    const bibleRes = await app.request('/v1/bible/catalog');
    expect(bibleRes.status).toBe(403);
    const errBody = (await bibleRes.json()) as { error: { code: string } };
    expect(errBody.error.code).toBe('BIBLE_NOT_PUBLISHED');
  });

  it('forwards private CDN auth headers without leaking them and reflects runtime publishAllowed=true', async () => {
    const capturedHeaders: Array<HeadersInit | undefined> = [];
    const validChapterBytes = Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        translationId: 'KRV1961',
        contentVersion: 'krv1961-pub-test',
        versificationId: 'KRV1961-v1',
        bookId: 'GEN',
        chapter: 1,
        verses: [{ verseId: '1', text: '태초에 하나님이 천지를 창조하시니라' }],
      }),
      'utf8',
    );
    const approvedManifest = Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        translationId: 'KRV1961',
        contentVersion: 'krv1961-pub-test',
        versificationId: 'KRV1961-v1',
        sourceHash: 'a'.repeat(64),
        pipelineHash: 'b'.repeat(64),
        approvalStatus: 'APPROVED',
        publishAllowed: true,
        files: [
          {
            path: 'GEN/1.json',
            sha256: sha256Hex(validChapterBytes),
            byteLength: validChapterBytes.length,
          },
        ],
      }),
      'utf8',
    );

    const cdnService = new CdnBibleDeliveryService({
      baseUrl: 'https://storage.googleapis.com/the-pilgrim-prod-bible-cdn',
      contentVersion: 'krv1961-pub-test',
      publishAllowed: true,
      getAuthHeaders: async () => ({ Authorization: 'Bearer gcs-sa-token' }),
      fetchImpl: async (input, init) => {
        capturedHeaders.push(init?.headers);
        const url = String(input);
        if (url.endsWith('/manifest.json')) {
          return new Response(approvedManifest, { status: 200 });
        }
        return new Response(validChapterBytes, { status: 200 });
      },
    });

    const app = createApp({
      environment: 'production',
      bibleCdnBaseUrl: 'https://storage.googleapis.com/the-pilgrim-prod-bible-cdn',
      biblePublishAllowed: true,
      bibleDeliveryService: cdnService,
      allowedOrigins: ['https://the-pilgrim-prod.web.app'],
      pepperKeyRing: {
        activeVersion: 'v1',
        keys: { v1: 'test-production-pepper-key-at-least-16-bytes' },
      },
    });

    const catalogRes = await app.request('/v1/bible/catalog');
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.headers.get('X-Pilgrim-Publish-Allowed')).toBe('true');
    expect(capturedHeaders.length).toBeGreaterThan(0);
    expect((capturedHeaders[0] as Record<string, string>)['Authorization']).toBe(
      'Bearer gcs-sa-token',
    );

    const readyRes = await app.request('/readyz');
    expect(readyRes.status).toBe(200);
    expect(await readyRes.json()).toMatchObject({ ready: true, publishAllowed: true });

    const releaseRes = await app.request('/v1/release-status');
    expect(releaseRes.status).toBe(200);
    expect(await releaseRes.json()).toMatchObject({
      krv1961: { publishAllowed: true },
      decisions: { d05: 'immutable-gcs-cdn-published' },
    });
  });
});
