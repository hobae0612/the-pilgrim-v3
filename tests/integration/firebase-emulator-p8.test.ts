import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { CANDIDATE_KRV1961_CONTENT_VERSION } from '@pilgrim/config';
import {
  deletionRequestResponseSchema,
  deletionStatusResponseSchema,
  meResponseSchema,
  recoveryCompleteResponseSchema,
  recoveryRedeemResponseSchema,
  rotateRecoveryKeyResponseSchema,
} from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';
import {
  AccountDeletionService,
  FirebaseAdminAuthAdapter,
  FirestoreAccountAndDeletionRepository,
  FirestoreAuditLogRepository,
  FirestoreHighlightRepository,
  FirestoreReadingRepository,
  createApp,
} from '../../apps/api/src/app.ts';
import {
  emulatorAuthUserExists,
  readFirestoreDocument,
  writeEmulatorFirestoreDoc,
} from '../../apps/api/src/testing/emulator-helpers.ts';

const AUTH_EMULATOR = process.env['FIREBASE_AUTH_EMULATOR_HOST'];
const FIRESTORE_EMULATOR = process.env['FIRESTORE_EMULATOR_HOST'];
const HAS_EMULATORS = Boolean(AUTH_EMULATOR && FIRESTORE_EMULATOR);

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

async function signUpAnonymousInEmulator(): Promise<{ uid: string; idToken: string }> {
  const res = await fetch(
    `http://${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returnSecureToken: true }),
    },
  );
  if (!res.ok) {
    throw new Error(`EMULATOR_ANON_SIGNUP_FAILED: ${res.status}`);
  }
  const json = (await res.json()) as { localId: string; idToken: string };
  return { uid: json.localId, idToken: json.idToken };
}

describe.skipIf(!HAS_EMULATORS)('P8 Live Firestore & Auth Emulator Deletion & TTL Integration', () => {
  it('deletes subcollections, MOVED+ACTIVE identities, verifiers, users root, and Firebase Auth users while preserving COMPLETE status receipt & tombstone', async () => {
    const authAdapter = new FirebaseAdminAuthAdapter({
      environment: 'test',
      enforceAppCheck: false,
    });
    const accountRepo = new FirestoreAccountAndDeletionRepository({ environment: 'test' });
    const readingRepo = new FirestoreReadingRepository({ environment: 'test' });
    const highlightRepo = new FirestoreHighlightRepository({ environment: 'test' });
    const auditLogRepo = new FirestoreAuditLogRepository({ environment: 'test' });

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      highlightRepository: highlightRepo,
      auditLogRepository: auditLogRepo,
      pepperKeyRing: {
        activeVersion: 'v1',
        keys: { v1: 'emulator-p8-pepper-v1' },
      },
    });

    const u1 = await signUpAnonymousInEmulator();
    const u2 = await signUpAnonymousInEmulator();

    const meRes = await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ageBand: 'AGE_14_PLUS',
        nickname: '에뮬삭제테스트',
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
    expect(meRes.status).toBe(201);
    const user = meResponseSchema.parse(await meRes.json()).user;

    // Issue recovery key & rebind D3 -> u2 (creates MOVED + ACTIVE identities)
    const rk = rotateRecoveryKeyResponseSchema.parse(
      await (
        await app.request('/v1/me/recovery-key/rotate', {
          method: 'POST',
          headers: { Authorization: `Bearer ${u1.idToken}` },
        })
      ).json(),
    );
    const verifierSecret = randomBytes(32).toString('hex');
    const redeem = recoveryRedeemResponseSchema.parse(
      await (
        await app.request('/v1/recovery/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recoveryKey: rk.recoveryKey,
            proofChallenge: sha256(verifierSecret),
          }),
        })
      ).json(),
    );
    expect(
      recoveryCompleteResponseSchema.parse(
        await (
          await app.request('/v1/recovery/complete', {
            method: 'POST',
            headers: { Authorization: `Bearer ${u2.idToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionToken: redeem.sessionToken, proofVerifier: verifierSecret }),
          })
        ).json(),
      ).recovered,
    ).toBe(true);

    // Seed completion & highlight under userId
    await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${u2.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: randomUUID(),
        pilgrimageId: user.currentPilgrimageId,
        translationId: 'KRV1961',
        contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
        bookId: 'GEN',
        chapter: 1,
        clientOccurredAt: new Date().toISOString(),
        evidence: { activeSeconds: 12, endReached: true },
      }),
    });

    await app.request('/v1/me/highlights/hl-emu-del', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${u2.idToken}`, 'Content-Type': 'application/json' },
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
          endOffset: 5,
          offsetUnit: 'UTF16_CODE_UNIT',
          selectedTextHash: 'f'.repeat(64),
          color: 'SKY',
        },
      }),
    });

    // Enqueue deletion
    const delRes = await app.request('/v1/me/deletion-requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${u2.idToken}` },
    });
    expect(delRes.status).toBe(202);
    const delBody = deletionRequestResponseSchema.parse(await delRes.json());
    expect(delBody.statusReceiptToken).toBeDefined();

    // Run 7-step deletion worker batch against real Firestore + Auth Emulators
    const deletionService = new AccountDeletionService({
      deletionRepo: accountRepo,
      authAdapter,
      auditLogRepo,
    });
    const batchResults = await deletionService.runDueBatch('worker-emu-1', 'req-emu-del', 20);
    const targetOutcome = batchResults.find((r) => r.userId === user.id);
    expect(targetOutcome?.finalStatus).toBe('COMPLETE');

    // Verify Firestore subcollections, mappings, root doc & Auth users are completely gone
    expect(await accountRepo.verifyUserPurged(user.id)).toEqual({
      clean: true,
      remainingPaths: [],
    });
    expect(await emulatorAuthUserExists(u1.uid)).toBe(false);
    expect(await emulatorAuthUserExists(u2.uid)).toBe(false);
    expect(await readFirestoreDocument('deletionTombstones', user.id)).not.toBeNull();

    // Status receipt remains queryable post-Auth deletion
    const receiptRes = await app.request('/v1/deletion-status', {
      headers: { 'X-Deletion-Status-Token': delBody.statusReceiptToken! },
    });
    expect(receiptRes.status).toBe(200);
    expect(deletionStatusResponseSchema.parse(await receiptRes.json()).status).toBe('COMPLETE');
  });

  it('purges only expired TTL documents across Firestore collections without missing-index errors', async () => {
    const accountRepo = new FirestoreAccountAndDeletionRepository({ environment: 'test' });
    const nowIso = '2026-12-08T12:00:00.000Z';
    const pastIso = '2026-12-08T10:00:00.000Z';
    const futureIso = '2026-12-08T18:00:00.000Z';

    await writeEmulatorFirestoreDoc('recoverySessions', 'sess-expired', {
      sessionId: 'sess-expired',
      expiresAt: pastIso,
    });
    await writeEmulatorFirestoreDoc('recoverySessions', 'sess-active', {
      sessionId: 'sess-active',
      expiresAt: futureIso,
    });
    await writeEmulatorFirestoreDoc('recoveryRateLimits', 'rl-expired', {
      count: 2,
      windowStartMs: 1000,
      expiresAt: pastIso,
    });
    await writeEmulatorFirestoreDoc('recoveryVerifiers', 'rv-revoked-expired', {
      keyId: 'rv-revoked-expired',
      userId: 'u-ttl',
      status: 'REVOKED',
      expiresAt: pastIso,
    });
    await writeEmulatorFirestoreDoc('recoveryVerifiers', 'rv-active-must-stay', {
      keyId: 'rv-active-must-stay',
      userId: 'u-ttl',
      status: 'ACTIVE',
      expiresAt: pastIso,
    });

    const report = await accountRepo.runTtlCleanup(nowIso);
    expect(report.deletedRecoverySessions).toBeGreaterThanOrEqual(1);
    expect(report.deletedRateLimits).toBeGreaterThanOrEqual(1);
    expect(report.deletedRevokedVerifiers).toBeGreaterThanOrEqual(1);

    expect(await readFirestoreDocument('recoverySessions', 'sess-expired')).toBeNull();
    expect(await readFirestoreDocument('recoverySessions', 'sess-active')).not.toBeNull();
    expect(await readFirestoreDocument('recoveryRateLimits', 'rl-expired')).toBeNull();
    expect(await readFirestoreDocument('recoveryVerifiers', 'rv-revoked-expired')).toBeNull();
    // ACTIVE verifier must NOT be deleted by TTL cleanup even if expiresAt field existed
    expect(await readFirestoreDocument('recoveryVerifiers', 'rv-active-must-stay')).not.toBeNull();
  });
});
