import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  canonMappingSchema,
  completionRequestSchema,
  translationStatusSchema,
} from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..');

describe('v3 infra, KRV1961 status, and schema invariants', () => {
  it('never executes tests against the production Firebase project', () => {
    expect(process.env['FIREBASE_PROJECT_ID']).not.toBe('the-pilgrim-prod');
  });

  it('enforces deny-all Firestore and Storage security rules', async () => {
    const fsRules = await readFile(resolve(ROOT, 'infra/firestore.rules'), 'utf8');
    const stRules = await readFile(resolve(ROOT, 'infra/storage.rules'), 'utf8');
    expect(fsRules).toContain('allow read, write: if false;');
    expect(stRules).toContain('allow read, write: if false;');
  });

  it('defines all 9 composite Firestore indexes required by architecture spec §2.3', async () => {
    const raw = JSON.parse(
      await readFile(resolve(ROOT, 'infra/firestore.indexes.json'), 'utf8'),
    ) as { indexes: Array<{ collectionGroup: string }> };

    expect(raw.indexes).toHaveLength(9);
    const groups = raw.indexes.map((idx) => idx.collectionGroup);
    expect(groups.filter((g) => g === 'highlights')).toHaveLength(6);
    expect(groups).toContain('authIdentities');
    expect(groups).toContain('deletionJobs');
    expect(groups).toContain('serverOutbox');
  });

  it('validates PROTESTANT_66 mapping and KRV1961 unapproved status gate', async () => {
    const mapping = canonMappingSchema.parse(
      JSON.parse(await readFile(resolve(ROOT, 'data/canons/PROTESTANT_66.mapping.json'), 'utf8')),
    );
    expect(mapping.books).toHaveLength(66);

    const status = translationStatusSchema.parse(
      JSON.parse(await readFile(resolve(ROOT, 'data/translations/KRV1961.status.json'), 'utf8')),
    );
    expect(status.observedCounts.books).toBe(66);
    expect(status.observedCounts.chapters).toBe(1189);
    expect(status.observedCounts.verseEntries).toBe(31081);
    expect(status.publishAllowed).toBe(false);
    expect(status.approvalStatus).toBe('REVIEW_REQUIRED');
  });

  it('rejects client-forged reward or userId fields in CompletionRequest', () => {
    const valid = completionRequestSchema.safeParse({
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      pilgrimageId: 'pilg-1',
      translationId: 'KRV1961',
      contentVersion: 'candidate-1',
      bookId: 'GEN',
      chapter: 1,
      clientOccurredAt: '2026-12-08T04:00:00.000Z',
      evidence: { activeSeconds: 12, endReached: true },
    });
    expect(valid.success).toBe(true);

    const forged = completionRequestSchema.safeParse({
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      pilgrimageId: 'pilg-1',
      translationId: 'KRV1961',
      contentVersion: 'candidate-1',
      bookId: 'GEN',
      chapter: 1,
      clientOccurredAt: '2026-12-08T04:00:00.000Z',
      evidence: { activeSeconds: 12, endReached: true },
      userId: 'forged-user',
      reward: 'MOSES_STAFF',
    });
    expect(forged.success).toBe(false);
  });

  it('configures multi-site Firebase hosting, Cloud Run probes/IAM, and CI beta:gate check', async () => {
    const firebaseJson = JSON.parse(
      await readFile(resolve(ROOT, 'firebase.json'), 'utf8'),
    ) as {
      hosting: Array<{
        target: string;
        public: string;
        rewrites?: Array<{ source: string; run?: { serviceId: string; region: string } }>;
        headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
      }>;
    };

    const webHost = firebaseJson.hosting.find((h) => h.target === 'web');
    const adminHost = firebaseJson.hosting.find((h) => h.target === 'admin');
    expect(webHost?.public).toBe('apps/web/dist');
    expect(adminHost?.public).toBe('apps/admin/dist');
    expect(webHost?.rewrites?.some((r) => r.source === '/v1/**' && r.run?.region === 'asia-northeast3')).toBe(
      true,
    );
    expect(
      adminHost?.headers?.some((h) =>
        h.headers.some((kv) => kv.key === 'X-Robots-Tag' && kv.value.includes('noindex')),
      ),
    ).toBe(true);

    const mainTf = await readFile(resolve(ROOT, 'infra/iac/main.tf'), 'utf8');
    expect(mainTf).toContain('startup_probe');
    expect(mainTf).toContain('liveness_probe');
    expect(mainTf).toContain('CORS_ALLOWED_ORIGINS');
    expect(mainTf).toContain('PILGRIM_BIBLE_CDN_BASE_URL');
    expect(mainTf).toContain('roles/run.invoker');

    const ciYml = await readFile(resolve(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(ciYml).toContain('pnpm beta:gate');
  });

  it('provides square PNG PWA icons with valid IHDR dimensions and a multi-stage non-root Node 24 Dockerfile', async () => {
    const manifest = JSON.parse(
      await readFile(resolve(ROOT, 'apps/web/public/manifest.webmanifest'), 'utf8'),
    ) as {
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };

    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: '/icons/icon-192.png', sizes: '192x192', purpose: 'any' }),
        expect.objectContaining({ src: '/icons/icon-512.png', sizes: '512x512', purpose: 'any' }),
        expect.objectContaining({
          src: '/icons/icon-512-maskable.png',
          sizes: '512x512',
          purpose: 'maskable',
        }),
      ]),
    );

    const expectedSizes: Record<string, number> = {
      'apps/web/public/icons/icon-192.png': 192,
      'apps/web/public/icons/icon-512.png': 512,
      'apps/web/public/icons/icon-512-maskable.png': 512,
      'apps/web/public/icons/apple-touch-icon.png': 180,
    };

    for (const [relPath, expectedDim] of Object.entries(expectedSizes)) {
      const bytes = await readFile(resolve(ROOT, relPath));
      expect(bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(
        true,
      );
      expect(bytes.subarray(12, 16).toString('ascii')).toBe('IHDR');
      expect(bytes.readUInt32BE(16)).toBe(expectedDim);
      expect(bytes.readUInt32BE(20)).toBe(expectedDim);
    }

    const indexHtml = await readFile(resolve(ROOT, 'apps/web/index.html'), 'utf8');
    expect(indexHtml).toContain('apple-touch-icon');
    expect(indexHtml).toContain('/icons/apple-touch-icon.png');

    const dockerfile = await readFile(resolve(ROOT, 'apps/api/Dockerfile'), 'utf8');
    expect(dockerfile).toContain('FROM node:24-slim AS builder');
    expect(dockerfile).toContain('FROM node:24-slim AS runner');
    expect(dockerfile).toContain('USER node');
    expect(dockerfile).toContain('EXPOSE 8080');
    expect(dockerfile).toContain('CMD ["node", "apps/api/dist/server.mjs"]');
  });
});
