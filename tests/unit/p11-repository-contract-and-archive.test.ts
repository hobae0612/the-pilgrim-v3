import { estimateScaleWorkload } from '@pilgrim/game-core';
import { archiveManifestSchema, scaleReadinessSummarySchema } from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';
import {
  AppHttpError,
  ArchiveService,
  type AuthAdapter,
  InMemoryAccountAndDeletionRepository,
  InMemoryAuditLogRepository,
  InMemoryChurchAndRankingRepository,
  InMemoryHighlightRepository,
  InMemoryReadingRepository,
  createApp,
} from '../../apps/api/src/app.ts';
import type {
  AuthProviderUserRecord,
  VerifiedAuthToken,
  VerifiedGoogleOAuthToken,
} from '../../apps/api/src/security/auth-adapter.ts';
import { runRepositoryContractSuite } from '../contracts/repository-contract-harness.ts';

class P11TestAuthAdapter implements AuthAdapter {
  private readonly tokens = new Map<
    string,
    { uid: string; provider: 'anonymous' | 'google.com'; mfa?: string }
  >();

  bind(token: string, uid: string, provider: 'anonymous' | 'google.com' = 'anonymous', mfa?: string) {
    this.tokens.set(token, { uid, provider, ...(mfa ? { mfa } : {}) });
  }

  async verifyIdToken(idToken: string): Promise<VerifiedAuthToken> {
    const entry = this.tokens.get(idToken);
    if (!entry) {
      throw new AppHttpError('INVALID_AUTH_TOKEN', 401, 'Invalid token');
    }
    return {
      uid: entry.uid,
      signInProvider: entry.provider,
      authTimeSec: Math.floor(Date.now() / 1000),
      ...(entry.mfa ? { mfaSecondFactor: entry.mfa } : {}),
      firebaseIdentities: {},
    };
  }

  async verifyAppCheckToken(): Promise<void> {}
  async verifyGoogleOAuthIdToken(): Promise<VerifiedGoogleOAuthToken> {
    throw new Error('UNUSED');
  }
  async getUserRecord(uid: string): Promise<AuthProviderUserRecord> {
    return { uid, disabled: false, providerIds: [], creationTimeMs: Date.now() };
  }
  async revokeRefreshTokens(): Promise<void> {}
  async disableUser(): Promise<void> {}
  async deleteUser(): Promise<void> {}
}

runRepositoryContractSuite('P11 DB-Agnostic Contract Suite (InMemory Adapter)', async () => {
  const authAdapter = new P11TestAuthAdapter();
  authAdapter.bind('tok-contract', 'uid-contract-1');

  const accountRepo = new InMemoryAccountAndDeletionRepository();
  const readingRepo = new InMemoryReadingRepository(accountRepo);
  const highlightRepo = new InMemoryHighlightRepository();
  const churchRankingRepo = new InMemoryChurchAndRankingRepository();
  const auditLogRepo = new InMemoryAuditLogRepository();

  return {
    accountRepo,
    deletionRepo: accountRepo,
    readingRepo,
    highlightRepo,
    churchRankingRepo,
    auditLogRepo,
    authAdapter,
    userToken: 'tok-contract',
  };
});

describe('P11 Scale Workload Model, Archive Manifest Deletion Compliance & /v1/admin/scale-readiness', () => {
  it('models 5k baseline cleanly and triggers evidence-based archive/Postgres signals at 200k workload', () => {
    const baseline5k = estimateScaleWorkload({ dau: 1500, avgChaptersPerDay: 3 });
    expect(baseline5k.dailyWrites).toBe(30_750);
    expect(baseline5k.shouldEvaluateArchive).toBe(false);
    expect(baseline5k.shouldEvaluatePostgresMigration).toBe(false);
    expect(baseline5k.disclaimer).toContain('실제 청구 견적이 아닙니다');

    const scale200kLowDau = estimateScaleWorkload({ dau: 40_000, avgChaptersPerDay: 3 });
    expect(scale200kLowDau.monthlyWrites).toBe(24_600_000);
    expect(scale200kLowDau.shouldEvaluateArchive).toBe(false);
    expect(scale200kLowDau.shouldEvaluatePostgresMigration).toBe(false);

    const scale200kActiveArchive = estimateScaleWorkload({ dau: 55_000, avgChaptersPerDay: 3 });
    expect(scale200kActiveArchive.monthlyWrites).toBe(33_825_000);
    expect(scale200kActiveArchive.shouldEvaluateArchive).toBe(true);
    expect(scale200kActiveArchive.shouldEvaluatePostgresMigration).toBe(false);

    const heavyPeak = estimateScaleWorkload({
      dau: 100_000,
      avgChaptersPerDay: 5,
      peakConcurrencyFactor: 8,
    });
    expect(heavyPeak.shouldEvaluatePostgresMigration).toBe(true);
    expect(heavyPeak.migrationTriggerReasons.length).toBeGreaterThanOrEqual(2);
  });

  it('builds verifiable Archive manifests, excludes tombstoned deleted users, detects tampering, and purges users cleanly', () => {
    const archiveService = new ArchiveService();
    const bundle = archiveService.buildArchiveBundle({
      archiveId: 'arch-2026-11',
      periodStartIso: '2026-11-01T00:00:00.000Z',
      periodEndIso: '2026-11-30T23:59:59.999Z',
      restorePath: 'gs://the-pilgrim-archive/2026-11/events.json',
      deletedTombstoneUserIds: new Set(['user-deleted']),
      nowIso: '2026-12-08T12:00:00.000Z',
      events: [
        {
          eventId: 'ev-2',
          userId: 'user-b',
          pilgrimageId: 'pilg-b',
          bookId: 'GEN',
          chapter: 1,
          effectiveDate: '2026-11-02',
          acceptedAt: '2026-11-02T01:00:00.000Z',
        },
        {
          eventId: 'ev-del',
          userId: 'user-deleted',
          pilgrimageId: 'pilg-del',
          bookId: 'PSA',
          chapter: 23,
          effectiveDate: '2026-11-03',
          acceptedAt: '2026-11-03T01:00:00.000Z',
        },
        {
          eventId: 'ev-1',
          userId: 'user-a',
          pilgrimageId: 'pilg-a',
          bookId: 'GEN',
          chapter: 2,
          effectiveDate: '2026-11-01',
          acceptedAt: '2026-11-01T01:00:00.000Z',
        },
      ],
    });

    const parsedManifest = archiveManifestSchema.parse(bundle.manifest);
    expect(parsedManifest.eventCount).toBe(2);
    expect(parsedManifest.excludedDeletedUsersCount).toBe(1);
    expect(parsedManifest.userIdRange).toEqual({
      fromUserId: 'user-a',
      toUserId: 'user-b',
    });
    expect(archiveService.verifyArchiveBundleIntegrity(bundle).valid).toBe(true);

    // Tamper check
    const tampered = {
      manifest: bundle.manifest,
      events: bundle.events.slice(0, 1),
    };
    expect(archiveService.verifyArchiveBundleIntegrity(tampered).valid).toBe(false);

    // Retrospective deletion compliance on existing Archive bundle
    const purged = archiveService.purgeUserFromArchiveBundle(
      bundle,
      'user-a',
      '2026-12-08T13:00:00.000Z',
    );
    expect(purged.removedCount).toBe(1);
    expect(purged.bundle.manifest.eventCount).toBe(1);
    expect(purged.bundle.manifest.userIdRange).toEqual({
      fromUserId: 'user-b',
      toUserId: 'user-b',
    });
    expect(purged.bundle.manifest.excludedDeletedUsersCount).toBe(2);
    expect(archiveService.verifyArchiveBundleIntegrity(purged.bundle).valid).toBe(true);
  });

  it('serves GET /v1/admin/scale-readiness only to MFA-verified allowlisted admins', async () => {
    const authAdapter = new P11TestAuthAdapter();
    authAdapter.bind('tok-anon', 'uid-admin', 'anonymous', 'totp');
    authAdapter.bind('tok-admin', 'uid-admin', 'google.com', 'totp');

    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      adminAllowlistUids: new Set(['uid-admin']),
    });

    expect(
      (await app.request('/v1/admin/scale-readiness', { headers: { Authorization: 'Bearer tok-anon' } })).status,
    ).toBe(403);

    const res = await app.request('/v1/admin/scale-readiness', {
      headers: { Authorization: 'Bearer tok-admin' },
    });
    expect(res.status).toBe(200);
    const parsed = scaleReadinessSummarySchema.parse(await res.json());
    expect(parsed.migrationPolicy).toBe('EVIDENCE_BASED_ZERO_DUAL_WRITE');
    expect(parsed.archiveDeletionCompliance).toBe(true);
    expect(parsed.fiveThousandBaseline.dau).toBe(1500);
    expect(parsed.twoHundredThousandScenario.dau).toBe(40_000);
  });
});
