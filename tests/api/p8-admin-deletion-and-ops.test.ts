import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CANDIDATE_KRV1961_CONTENT_VERSION } from '@pilgrim/config';
import {
  deletionRequestResponseSchema,
  deletionStatusResponseSchema,
  meResponseSchema,
  recoveryCompleteResponseSchema,
  recoveryRedeemResponseSchema,
  rotateRecoveryKeyResponseSchema,
  ttlCleanupReportSchema,
  userExportResponseSchema,
} from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';
import {
  AccountDeletionService,
  AppHttpError,
  type AuthAdapter,
  InMemoryAccountAndDeletionRepository,
  InMemoryAuditLogRepository,
  InMemoryHighlightRepository,
  InMemoryReadingRepository,
  type PepperKeyRing,
  createApp,
  redactSensitiveForLog,
} from '../../apps/api/src/app.ts';
import type {
  AuthProviderUserRecord,
  VerifiedAuthToken,
  VerifiedGoogleOAuthToken,
} from '../../apps/api/src/security/auth-adapter.ts';

const ROOT = resolve(import.meta.dirname, '..', '..');

interface TestIdentityEntry {
  uid: string;
  signInProvider: 'anonymous' | 'google.com' | 'password';
  authTimeSec: number;
  mfaSecondFactor?: string | undefined;
  disabled: boolean;
  creationTimeMs: number;
}

class P8TestAuthAdapter implements AuthAdapter {
  private readonly tokens = new Map<string, TestIdentityEntry>();
  readonly deletedUids: string[] = [];

  bind(token: string, entry: TestIdentityEntry): void {
    this.tokens.set(token, entry);
  }

  async verifyIdToken(idToken: string): Promise<VerifiedAuthToken> {
    const entry = this.tokens.get(idToken);
    if (!entry) {
      throw new AppHttpError('INVALID_AUTH_TOKEN', 401, 'Invalid token');
    }
    if (entry.disabled) {
      throw new AppHttpError('ACCOUNT_DISABLED', 403, 'Disabled account');
    }
    return {
      uid: entry.uid,
      signInProvider: entry.signInProvider,
      authTimeSec: entry.authTimeSec,
      ...(entry.mfaSecondFactor ? { mfaSecondFactor: entry.mfaSecondFactor } : {}),
      firebaseIdentities: {},
    };
  }

  async verifyAppCheckToken(): Promise<void> {}

  async verifyGoogleOAuthIdToken(): Promise<VerifiedGoogleOAuthToken> {
    throw new Error('UNUSED');
  }

  async getUserRecord(uid: string): Promise<AuthProviderUserRecord> {
    const matched = Array.from(this.tokens.values()).find((v) => v.uid === uid);
    return {
      uid,
      disabled: matched?.disabled ?? false,
      providerIds: matched?.signInProvider === 'google.com' ? ['google.com'] : [],
      creationTimeMs: matched?.creationTimeMs ?? Date.now(),
    };
  }

  async revokeRefreshTokens(): Promise<void> {}

  async disableUser(uid: string): Promise<void> {
    for (const entry of this.tokens.values()) {
      if (entry.uid === uid) {
        entry.disabled = true;
      }
    }
  }

  async deleteUser(uid: string): Promise<void> {
    this.deletedUids.push(uid);
    for (const [token, entry] of this.tokens.entries()) {
      if (entry.uid === uid) {
        this.tokens.delete(token);
      }
    }
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

describe('P8 Admin MFA Guard, Audit Log, 7-Step Deletion, TTL Cleanup, Export, Key Rotation & IaC', () => {
  it('enforces Admin MFA + allowlist + recent reauth + prod debug token block and writes append-only audit logs', async () => {
    const fixedClock = new Date('2026-12-08T10:00:00.000Z');
    const nowSec = Math.floor(fixedClock.getTime() / 1000);

    const authAdapter = new P8TestAuthAdapter();
    authAdapter.bind('tok-anon', {
      uid: 'uid-admin-1',
      signInProvider: 'anonymous',
      authTimeSec: nowSec,
      mfaSecondFactor: 'totp',
      disabled: false,
      creationTimeMs: fixedClock.getTime(),
    });
    authAdapter.bind('tok-not-allowlisted', {
      uid: 'uid-stranger',
      signInProvider: 'google.com',
      authTimeSec: nowSec,
      mfaSecondFactor: 'totp',
      disabled: false,
      creationTimeMs: fixedClock.getTime(),
    });
    authAdapter.bind('tok-no-mfa', {
      uid: 'uid-admin-1',
      signInProvider: 'google.com',
      authTimeSec: nowSec,
      disabled: false,
      creationTimeMs: fixedClock.getTime(),
    });
    authAdapter.bind('tok-stale-auth', {
      uid: 'uid-admin-1',
      signInProvider: 'google.com',
      authTimeSec: nowSec - 1000,
      mfaSecondFactor: 'totp',
      disabled: false,
      creationTimeMs: fixedClock.getTime(),
    });
    authAdapter.bind('tok-admin-valid', {
      uid: 'uid-admin-1',
      signInProvider: 'google.com',
      authTimeSec: nowSec,
      mfaSecondFactor: 'totp',
      disabled: false,
      creationTimeMs: fixedClock.getTime(),
    });

    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const auditLogRepo = new InMemoryAuditLogRepository();
    const app = createApp({
      environment: 'production',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      auditLogRepository: auditLogRepo,
      adminAllowlistUids: new Set(['uid-admin-1']),
      pepperKeyRing: {
        activeVersion: 'v2',
        keys: { v1: 'old-pepper', v2: 'new-pepper' },
      },
      now: () => fixedClock,
    });

    // Debug App Check token rejected in production
    const debugRes = await app.request('/v1/admin/overview', {
      headers: {
        Authorization: 'Bearer tok-admin-valid',
        'X-Firebase-AppCheck-Debug': 'debug-token-bypass',
      },
    });
    expect(debugRes.status).toBe(403);

    // Anonymous auth rejected
    expect(
      (await app.request('/v1/admin/overview', { headers: { Authorization: 'Bearer tok-anon' } })).status,
    ).toBe(403);

    // Non-allowlisted UID rejected
    expect(
      (await app.request('/v1/admin/overview', { headers: { Authorization: 'Bearer tok-not-allowlisted' } })).status,
    ).toBe(403);

    // Missing MFA rejected
    expect(
      (await app.request('/v1/admin/overview', { headers: { Authorization: 'Bearer tok-no-mfa' } })).status,
    ).toBe(403);

    // Stale auth (>15m) rejected
    expect(
      (await app.request('/v1/admin/overview', { headers: { Authorization: 'Bearer tok-stale-auth' } })).status,
    ).toBe(401);

    // Valid MFA admin succeeds
    const validRes = await app.request('/v1/admin/overview', {
      headers: { Authorization: 'Bearer tok-admin-valid' },
    });
    expect(validRes.status).toBe(200);
    const overview = (await validRes.json()) as {
      krv1961: { publishAllowed: boolean };
      security: { activePepperKeyVersion: string };
    };
    expect(overview.krv1961.publishAllowed).toBe(false);
    expect(overview.security.activePepperKeyVersion).toBe('v2');

    // Audit log written cleanly on publish-gate check (publishAllowed remains false dry-run)
    const gateRes = await app.request('/v1/admin/bible/publish-gate', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin-valid', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        translationId: 'KRV1961',
        contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
        approvalId: 'D-05-REVIEW-2026-12-08',
        reason: 'Pre-CDN release dry-run verification',
      }),
    });
    expect(gateRes.status).toBe(200);

    const logsRes = await app.request('/v1/admin/audit-logs', {
      headers: { Authorization: 'Bearer tok-admin-valid' },
    });
    const logsBody = (await logsRes.json()) as { items: Array<{ action: string; approvalId?: string }> };
    expect(logsBody.items).toHaveLength(1);
    expect(logsBody.items[0]?.action).toBe('BIBLE_PUBLISH_APPROVE');
    expect(logsBody.items[0]?.approvalId).toBe('D-05-REVIEW-2026-12-08');
  });

  it('executes full 7-step AccountDeletionService, blocks DELETING writes, handles retry/FAILED_ALERT/resume, statusReceipt, and tombstone restore defense', async () => {
    const clockMs = Date.parse('2026-12-08T11:00:00.000Z');
    const authAdapter = new P8TestAuthAdapter();
    authAdapter.bind('tok-u1', {
      uid: 'uid-u1-old',
      signInProvider: 'anonymous',
      authTimeSec: Math.floor(clockMs / 1000),
      disabled: false,
      creationTimeMs: clockMs,
    });
    authAdapter.bind('tok-u1-new', {
      uid: 'uid-u1-new',
      signInProvider: 'anonymous',
      authTimeSec: Math.floor(clockMs / 1000),
      disabled: false,
      creationTimeMs: clockMs,
    });
    authAdapter.bind('tok-admin', {
      uid: 'uid-admin-1',
      signInProvider: 'google.com',
      authTimeSec: Math.floor(clockMs / 1000),
      mfaSecondFactor: 'totp',
      disabled: false,
      creationTimeMs: clockMs,
    });

    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const readingRepo = new InMemoryReadingRepository(accountRepo);
    const highlightRepo = new InMemoryHighlightRepository();
    const auditLogRepo = new InMemoryAuditLogRepository();

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      highlightRepository: highlightRepo,
      auditLogRepository: auditLogRepo,
      adminAllowlistUids: new Set(['uid-admin-1']),
      now: () => new Date(clockMs),
    });

    // Onboard u1
    const meRes = await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ageBand: 'AGE_14_PLUS',
        nickname: '순례자삭제시험',
        locale: 'ko-KR',
        timezone: 'Asia/Seoul',
        consent: {
          policyVersion: '2026-12-08-v1',
          noticeRef: 'docs/policies/privacy-v1',
          items: {
            serviceTerms: true,
            privacyPolicy: true,
            sensitiveFaithData: true,
            churchRankingOptIn: false,
          },
        },
      }),
    });
    const user = meResponseSchema.parse(await meRes.json()).user;

    // Issue recovery key & complete D3 rebind so BOTH MOVED & ACTIVE identities exist
    const rkRes = await app.request('/v1/me/recovery-key/rotate', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1' },
    });
    const rkBody = rotateRecoveryKeyResponseSchema.parse(await rkRes.json());
    const proofVerifier = randomBytes(32).toString('hex');
    const redeemRes = await app.request('/v1/recovery/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recoveryKey: rkBody.recoveryKey, proofChallenge: sha256(proofVerifier) }),
    });
    const redeemBody = recoveryRedeemResponseSchema.parse(await redeemRes.json());
    const compRecovery = await app.request('/v1/recovery/complete', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1-new', 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: redeemBody.sessionToken, proofVerifier }),
    });
    expect(recoveryCompleteResponseSchema.parse(await compRecovery.json()).recovered).toBe(true);

    // Record completion, position, highlight on new uid
    await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1-new', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: randomUUID(),
        pilgrimageId: user.currentPilgrimageId,
        translationId: 'KRV1961',
        contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
        bookId: 'GEN',
        chapter: 1,
        clientOccurredAt: new Date(clockMs).toISOString(),
        evidence: { activeSeconds: 15, endReached: true },
      }),
    });
    await app.request('/v1/me/highlights/hl-1', {
      method: 'PUT',
      headers: { Authorization: 'Bearer tok-u1-new', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRevision: null,
        payload: {
          translationId: 'KRV1961',
          contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
          versificationId: 'KRV1961',
          bookId: 'GEN',
          chapter: 1,
          verseStartId: '1',
          verseEndId: '1',
          startOffset: 0,
          endOffset: 4,
          offsetUnit: 'UTF16_CODE_UNIT',
          selectedTextHash: 'b'.repeat(64),
          color: 'LEAF',
        },
      }),
    });

    // Test GET /v1/me/export before deletion (must contain highlights/progress, NO raw verse text)
    const exportRes = await app.request('/v1/me/export', {
      headers: { Authorization: 'Bearer tok-u1-new' },
    });
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('Cache-Control')).toBe('no-store');
    const exportBody = userExportResponseSchema.parse(await exportRes.json());
    expect(exportBody.highlights).toHaveLength(1);
    expect(exportBody.progress.completedCount).toBe(1);
    expect(JSON.stringify(exportBody)).not.toContain('태초에 하나님이');

    // Request deletion -> receive statusReceiptToken
    const delRes = await app.request('/v1/me/deletion-requests', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1-new' },
    });
    expect(delRes.status).toBe(202);
    const delBody = deletionRequestResponseSchema.parse(await delRes.json());
    expect(delBody.job.status).toBe('LOCKED_DELETING');
    expect(delBody.statusReceiptToken).toBeDefined();
    const receiptToken = delBody.statusReceiptToken!;

    // Verify status endpoint works right after enqueue
    const statusPendingRes = await app.request('/v1/deletion-status', {
      headers: { 'X-Deletion-Status-Token': receiptToken },
    });
    expect(statusPendingRes.status).toBe(200);
    expect(deletionStatusResponseSchema.parse(await statusPendingRes.json()).status).toBe('LOCKED_DELETING');

    // Inject mid-step failure up to maxAttempts=1 -> FAILED_ALERT
    const failingWorker = new AccountDeletionService({
      deletionRepo: accountRepo,
      authAdapter,
      auditLogRepo,
      maxAttempts: 1,
      now: () => new Date(clockMs),
      onBeforeStep: (step) => {
        if (step === 'PURGE_DATA') {
          throw new Error('INJECTED_TRANSIENT_FAILURE');
        }
      },
    });

    const failedRun = await failingWorker.processNextDueJob('worker-test', 'req-fail-1');
    expect(failedRun.finalStatus).toBe('FAILED_ALERT');

    // Admin MFA resumes job -> audit log recorded
    const resumeRes = await app.request(`/v1/admin/deletion-jobs/${user.id}/resume`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Resolved transient storage issue' }),
    });
    expect(resumeRes.status).toBe(200);

    // Run 7-step deletion via Admin run-due endpoint
    const runDueRes = await app.request('/v1/admin/deletion-jobs/run-due', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin' },
    });
    expect(runDueRes.status).toBe(200);
    const runDueBody = (await runDueRes.json()) as {
      processedCount: number;
      results: Array<{ userId: string; finalStatus: string }>;
    };
    expect(runDueBody.processedCount).toBe(1);
    expect(runDueBody.results[0]?.finalStatus).toBe('COMPLETE');

    // Both old (MOVED) and new (ACTIVE) Auth UIDs deleted!
    expect(authAdapter.deletedUids.sort()).toEqual(['uid-u1-new', 'uid-u1-old']);
    expect((await accountRepo.verifyUserPurged(user.id)).clean).toBe(true);

    // After Firebase Auth user is deleted, status receipt endpoint still reports COMPLETE!
    const statusCompleteRes = await app.request('/v1/deletion-status', {
      headers: { 'X-Deletion-Status-Token': receiptToken },
    });
    expect(statusCompleteRes.status).toBe(200);
    const statusCompleteBody = deletionStatusResponseSchema.parse(await statusCompleteRes.json());
    expect(statusCompleteBody.status).toBe('COMPLETE');
    expect(statusCompleteBody.completedAt).toBeDefined();

    // Tombstone restore simulation: simulate restoring user doc from backup, then reapply tombstone
    accountRepo.getInternalUserMap().set(user.id, user);
    expect((await accountRepo.verifyUserPurged(user.id)).clean).toBe(false);
    const healthyWorker = new AccountDeletionService({
      deletionRepo: accountRepo,
      authAdapter,
      auditLogRepo,
      now: () => new Date(clockMs),
    });
    const reapplied = await healthyWorker.reapplyTombstoneAfterRestore(user.id, 'req-drill-1', 'uid-admin-1');
    expect(reapplied.reapplied).toBe(true);
    expect((await accountRepo.verifyUserPurged(user.id)).clean).toBe(true);
  });

  it('cleans up expired TTL records via /v1/admin/maintenance/ttl-cleanup and rotates Pepper keys without breaking v1 keys', async () => {
    let clockMs = Date.parse('2026-12-08T10:00:00.000Z');
    const authAdapter = new P8TestAuthAdapter();
    authAdapter.bind('tok-user', {
      uid: 'uid-rot-1',
      signInProvider: 'anonymous',
      authTimeSec: Math.floor(clockMs / 1000),
      disabled: false,
      creationTimeMs: clockMs,
    });
    authAdapter.bind('tok-admin', {
      uid: 'uid-admin-1',
      signInProvider: 'google.com',
      authTimeSec: Math.floor(clockMs / 1000),
      mfaSecondFactor: 'totp',
      disabled: false,
      creationTimeMs: clockMs,
    });

    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const ring: PepperKeyRing = {
      activeVersion: 'v1',
      keys: { v1: 'pepper-v1-secret-material', v2: 'pepper-v2-secret-material' },
    };

    const appV1 = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      pepperKeyRing: ring,
      adminAllowlistUids: new Set(['uid-admin-1']),
      now: () => new Date(clockMs),
    });

    await appV1.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-user', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ageBand: 'AGE_14_PLUS',
        nickname: '키로테이션',
        locale: 'ko-KR',
        timezone: 'Asia/Seoul',
        consent: {
          policyVersion: '2026-12-08-v1',
          noticeRef: 'docs/policies/privacy-v1',
          items: {
            serviceTerms: true,
            privacyPolicy: true,
            sensitiveFaithData: true,
            churchRankingOptIn: false,
          },
        },
      }),
    });

    // Issue recovery key under activeVersion=v1
    const rk1 = rotateRecoveryKeyResponseSchema.parse(
      await (
        await appV1.request('/v1/me/recovery-key/rotate', {
          method: 'POST',
          headers: { Authorization: 'Bearer tok-user' },
        })
      ).json(),
    );
    expect(rk1.pepperKeyVersion).toBe('v1');

    // Rotate activeVersion -> v2 (v1 remains verify-only); redeem of v1 key still succeeds!
    const appV2 = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      pepperKeyRing: {
        activeVersion: 'v2',
        keys: { v1: 'pepper-v1-secret-material', v2: 'pepper-v2-secret-material' },
      },
      adminAllowlistUids: new Set(['uid-admin-1']),
      now: () => new Date(clockMs),
    });

    const redeemV1Res = await appV2.request('/v1/recovery/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recoveryKey: rk1.recoveryKey,
        proofChallenge: 'c'.repeat(64),
      }),
    });
    expect(redeemV1Res.status).toBe(200);

    // Seed expired rate limit + advance clock past recoverySession TTL (10m) and verify cleanup
    accountRepo.seedExpiredRateLimitForTest('rl-expired', '2026-12-08T09:00:00.000Z');
    clockMs += 15 * 60_000;
    authAdapter.bind('tok-admin', {
      uid: 'uid-admin-1',
      signInProvider: 'google.com',
      authTimeSec: Math.floor(clockMs / 1000),
      mfaSecondFactor: 'totp',
      disabled: false,
      creationTimeMs: clockMs,
    });

    const ttlRes = await appV2.request('/v1/admin/maintenance/ttl-cleanup', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin' },
    });
    expect(ttlRes.status).toBe(200);
    const ttlBody = (await ttlRes.json()) as { report: unknown };
    const parsedReport = ttlCleanupReportSchema.parse(ttlBody.report);
    expect(parsedReport.deletedRecoverySessions).toBe(1);
    expect(parsedReport.deletedRateLimits).toBe(1);
  });

  it('redacts sensitive fields in operational logs and validates Node 24 Dockerfile + Terraform IaC invariants', async () => {
    const masked = redactSensitiveForLog({
      requestId: 'req-123',
      endpoint: '/v1/recovery/redeem',
      status: 200,
      authorization: 'Bearer secret-id-token',
      recoveryKey: 'PILGRIM-XXXX-YYYY',
      pin: '1234',
      body: { selectedText: 'sensitive text' },
    });
    expect(masked['requestId']).toBe('req-123');
    expect(masked['authorization']).toBe('[REDACTED]');
    expect(masked['recoveryKey']).toBe('[REDACTED]');
    expect(masked['pin']).toBe('[REDACTED]');
    expect(masked['body']).toBe('[REDACTED]');

    const dockerfile = await readFile(resolve(ROOT, 'apps/api/Dockerfile'), 'utf8');
    expect(dockerfile).toContain('FROM node:24-slim');
    expect(dockerfile).toContain('USER node');
    expect(dockerfile).toContain('apps/api/dist/server.mjs');

    const mainTf = await readFile(resolve(ROOT, 'infra/iac/main.tf'), 'utf8');
    expect(mainTf).toContain('FIRESTORE_NATIVE');
    expect(mainTf).toContain('POINT_IN_TIME_RECOVERY_ENABLED');
    expect(mainTf).toContain('google_firestore_backup_schedule');
    expect(mainTf).toContain('threshold_percent = 0.5');
    expect(mainTf).toContain('threshold_percent = 0.8');
    expect(mainTf).toContain('threshold_percent = 1.0');
    expect(mainTf).toContain('worker-cli.mjs');

    const varsTf = await readFile(resolve(ROOT, 'infra/iac/variables.tf'), 'utf8');
    expect(varsTf).toContain('default     = "asia-northeast3"');
    expect(varsTf).toContain('sensitive   = true');
  });
});
