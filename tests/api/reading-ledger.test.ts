import { randomUUID } from 'node:crypto';
import {
  completionReceiptResponseSchema,
  completionResultSchema,
  meInventoryResponseSchema,
  meProgressResponseSchema,
  meResponseSchema,
  readingSessionResponseSchema,
} from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';
import {
  AppHttpError,
  type AuthAdapter,
  InMemoryAccountAndDeletionRepository,
  InMemoryReadingRepository,
  createApp,
} from '../../apps/api/src/app.ts';
import type {
  AuthProviderUserRecord,
  VerifiedAuthToken,
  VerifiedGoogleOAuthToken,
} from '../../apps/api/src/security/auth-adapter.ts';

class TestAuthAdapter implements AuthAdapter {
  private readonly tokens = new Map<string, string>();

  bindToken(token: string, uid: string) {
    this.tokens.set(token, uid);
  }

  async verifyIdToken(idToken: string): Promise<VerifiedAuthToken> {
    const uid = this.tokens.get(idToken);
    if (!uid) {
      throw new AppHttpError('INVALID_AUTH_TOKEN', 401, 'Invalid token');
    }
    return {
      uid,
      signInProvider: 'anonymous',
      authTimeSec: Math.floor(Date.now() / 1000),
      firebaseIdentities: {},
    };
  }

  async verifyAppCheckToken(): Promise<void> {}

  async verifyGoogleOAuthIdToken(): Promise<VerifiedGoogleOAuthToken> {
    throw new Error('UNUSED');
  }

  async getUserRecord(uid: string): Promise<AuthProviderUserRecord> {
    return {
      uid,
      disabled: false,
      providerIds: [],
      creationTimeMs: Date.now(),
    };
  }

  async revokeRefreshTokens(): Promise<void> {}
  async disableUser(): Promise<void> {}
  async deleteUser(): Promise<void> {}
}

async function createOnboardedUser(app: ReturnType<typeof createApp>, token: string) {
  const res = await app.request('/v1/me', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ageBand: 'AGE_14_PLUS',
      nickname: '디모데',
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
  expect(res.status).toBe(201);
  return meResponseSchema.parse(await res.json()).user;
}

describe('P5 reading ledger, dual idempotency, sync grass, book rewards, and outbox boundary', () => {
  it('validates reading evidence, enforces dual idempotency, grants JON_SEA_BOOTS & book seals, and records Asia/Seoul grass', async () => {
    // 2026-12-08T15:30:00.000Z === 2026-12-09 00:30 Asia/Seoul
    const fixedClock = new Date('2026-12-08T15:30:00.000Z');
    const authAdapter = new TestAuthAdapter();
    authAdapter.bindToken('tok-u1', 'fb-u1');
    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const readingRepo = new InMemoryReadingRepository(accountRepo);

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      now: () => fixedClock,
    });

    const user = await createOnboardedUser(app, 'tok-u1');
    const pilgrimageId = user.currentPilgrimageId;

    // 1. Validation failures
    const badEvidence = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: randomUUID(),
        pilgrimageId,
        translationId: 'KRV1961',
        contentVersion: 'candidate-1',
        bookId: 'JON',
        chapter: 1,
        clientOccurredAt: fixedClock.toISOString(),
        evidence: { activeSeconds: 2, endReached: true },
      }),
    });
    expect(badEvidence.status).toBe(400);

    const badChapter = await app.request('/v1/reading-sessions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookId: 'OBA', chapter: 2, translationId: 'KRV1961' }),
    });
    expect(badChapter.status).toBe(400);

    // 2. Session + JON 1..4 completion -> JON_SEA_BOOTS granted strictly once on chapter 4
    const sessionRes = await app.request('/v1/reading-sessions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookId: 'JON', chapter: 1, translationId: 'KRV1961' }),
    });
    expect(sessionRes.status).toBe(201);
    const session = readingSessionResponseSchema.parse(await sessionRes.json());

    const jon1EventId = randomUUID();
    const jon1Res = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: jon1EventId,
        pilgrimageId,
        translationId: 'KRV1961',
        contentVersion: 'candidate-1',
        bookId: 'JON',
        chapter: 1,
        sessionId: session.sessionId,
        clientOccurredAt: fixedClock.toISOString(),
        evidence: { activeSeconds: 18, endReached: true },
      }),
    });
    expect(jon1Res.status).toBe(201);
    const jon1Body = completionResultSchema.parse(await jon1Res.json());
    expect(jon1Body.status).toBe('ACCEPTED');
    expect(jon1Body.effectiveDate).toBe('2026-12-09');
    expect(jon1Body.newReward).toBeUndefined();

    // Receipt check & identical eventId replay -> 200 without double counting
    const receiptRes = await app.request(`/v1/me/chapter-completions/${jon1EventId}/receipt`, {
      headers: { Authorization: 'Bearer tok-u1' },
    });
    expect(receiptRes.status).toBe(200);
    const receipt = completionReceiptResponseSchema.parse(await receiptRes.json());
    expect(receipt.status).toBe('ACKNOWLEDGED');
    expect(receipt.savedResponse?.progress.completedCount).toBe(1);

    const replaySameEvent = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: jon1EventId,
        pilgrimageId,
        translationId: 'KRV1961',
        contentVersion: 'candidate-1',
        bookId: 'JON',
        chapter: 1,
        sessionId: session.sessionId,
        clientOccurredAt: fixedClock.toISOString(),
        evidence: { activeSeconds: 18, endReached: true },
      }),
    });
    expect(replaySameEvent.status).toBe(200);
    expect(completionResultSchema.parse(await replaySameEvent.json()).progress.completedCount).toBe(1);

    // Same eventId with DIFFERENT payload -> 409 IDEMPOTENCY_CONFLICT
    const conflictEvent = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: jon1EventId,
        pilgrimageId,
        translationId: 'KRV1961',
        contentVersion: 'candidate-1',
        bookId: 'JON',
        chapter: 2,
        clientOccurredAt: fixedClock.toISOString(),
        evidence: { activeSeconds: 18, endReached: true },
      }),
    });
    expect(conflictEvent.status).toBe(409);

    // Different eventId for ALREADY_COMPLETED JON 1 -> 200 ALREADY_COMPLETED, grass stays 1
    const dupSemanticRes = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: randomUUID(),
        pilgrimageId,
        translationId: 'KRV1961',
        contentVersion: 'candidate-1',
        bookId: 'JON',
        chapter: 1,
        clientOccurredAt: fixedClock.toISOString(),
        evidence: { activeSeconds: 18, endReached: true },
      }),
    });
    expect(dupSemanticRes.status).toBe(200);
    expect(completionResultSchema.parse(await dupSemanticRes.json()).status).toBe('ALREADY_COMPLETED');

    // Finish JON 2..4 -> JON 4 grants JON_SEA_BOOTS
    for (const ch of [2, 3, 4]) {
      const res = await app.request('/v1/chapter-completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: randomUUID(),
          pilgrimageId,
          translationId: 'KRV1961',
          contentVersion: 'candidate-1',
          bookId: 'JON',
          chapter: ch,
          clientOccurredAt: fixedClock.toISOString(),
          evidence: { activeSeconds: 12, endReached: true },
        }),
      });
      expect(res.status).toBe(201);
      const parsed = completionResultSchema.parse(await res.json());
      if (ch === 4) {
        expect(parsed.newReward?.itemId).toBe('JON_SEA_BOOTS');
        expect(parsed.newReward?.bookId).toBe('JON');
      } else {
        expect(parsed.newReward).toBeUndefined();
      }
    }

    // Complete 1-chapter book OBA -> seal created, no item reward
    const obaRes = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: randomUUID(),
        pilgrimageId,
        translationId: 'KRV1961',
        contentVersion: 'candidate-1',
        bookId: 'OBA',
        chapter: 1,
        clientOccurredAt: fixedClock.toISOString(),
        evidence: { activeSeconds: 12, endReached: true },
      }),
    });
    expect(obaRes.status).toBe(201);
    expect(completionResultSchema.parse(await obaRes.json()).newReward).toBeUndefined();

    // Check progress projection === ledger rebuild, and daily grass acceptedCount === 5
    const progressRes = await app.request('/v1/me/progress', {
      headers: { Authorization: 'Bearer tok-u1' },
    });
    expect(progressRes.status).toBe(200);
    const progressBody = meProgressResponseSchema.parse(await progressRes.json());
    expect(progressBody.progress.completedCount).toBe(5);
    expect(progressBody.progress.perBookCounts).toEqual({ JON: 4, OBA: 1 });
    expect(progressBody.recentActivities[0]).toMatchObject({
      effectiveDate: '2026-12-09',
      acceptedCount: 5,
    });

    const rebuilt = await readingRepo.rebuildProgressFromCompletions(
      user.id,
      pilgrimageId,
      progressBody.progress.totalUnits,
      fixedClock.toISOString(),
    );
    expect(rebuilt.completedCount).toBe(progressBody.progress.completedCount);
    expect(rebuilt.perBookCounts).toEqual(progressBody.progress.perBookCounts);

    // Check inventory (1 item) & seals (2 seals: JON + OBA)
    const invRes = await app.request('/v1/me/inventory', {
      headers: { Authorization: 'Bearer tok-u1' },
    });
    expect(invRes.status).toBe(200);
    const invBody = meInventoryResponseSchema.parse(await invRes.json());
    expect(invBody.items).toHaveLength(1);
    expect(invBody.items[0]?.itemId).toBe('JON_SEA_BOOTS');
    expect(invBody.items[0]?.level).toBe(1);
    expect(invBody.seals.map((s) => s.bookId).sort()).toEqual(['JON', 'OBA']);

    // Outbox must remain empty when enableServerOutbox is false (default)
    expect(await readingRepo.listAllForDiagnostics()).toHaveLength(0);
  });

  it('enforces optimistic revision locking on reading position and optional server outbox lease/fencing', async () => {
    const fixedClock = new Date('2026-12-08T08:00:00.000Z');
    const authAdapter = new TestAuthAdapter();
    authAdapter.bindToken('tok-u2', 'fb-u2');
    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const readingRepo = new InMemoryReadingRepository(accountRepo);

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      enableServerOutbox: true,
      now: () => fixedClock,
    });

    const user = await createOnboardedUser(app, 'tok-u2');

    // Initial position save with expectedRevision: 0 -> revision 1
    const put1 = await app.request('/v1/me/reading-position', {
      method: 'PUT',
      headers: { Authorization: 'Bearer tok-u2', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRevision: 0,
        position: {
          translationId: 'KRV1961',
          contentVersion: 'candidate-1',
          versificationId: 'obs-1',
          bookId: 'DEU',
          chapter: 6,
          verseId: '18-19',
          offset: 12,
          offsetUnit: 'UTF16_CODE_UNIT',
          deviceId: 'dev-a',
        },
      }),
    });
    expect(put1.status).toBe(200);

    // Stale expectedRevision: 0 -> 409 SYNC_CONFLICT
    const stalePut = await app.request('/v1/me/reading-position', {
      method: 'PUT',
      headers: { Authorization: 'Bearer tok-u2', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRevision: 0,
        position: {
          translationId: 'KRV1961',
          contentVersion: 'candidate-1',
          versificationId: 'obs-1',
          bookId: 'DEU',
          chapter: 6,
          verseId: '20',
          offset: 0,
          offsetUnit: 'UTF16_CODE_UNIT',
          deviceId: 'dev-b',
        },
      }),
    });
    expect(stalePut.status).toBe(409);

    // Outbox write & lease fencing when enableServerOutbox is true
    const compRes = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u2', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: randomUUID(),
        pilgrimageId: user.currentPilgrimageId,
        translationId: 'KRV1961',
        contentVersion: 'candidate-1',
        bookId: 'GEN',
        chapter: 1,
        clientOccurredAt: fixedClock.toISOString(),
        evidence: { activeSeconds: 10, endReached: true },
      }),
    });
    expect(compRes.status).toBe(201);

    const outboxList = await readingRepo.listAllForDiagnostics();
    expect(outboxList).toHaveLength(1);
    expect(outboxList[0]?.status).toBe('PENDING');

    const lease = await readingRepo.acquirePendingLease('worker-1', fixedClock.toISOString(), 60_000);
    expect(lease).not.toBeNull();
    if (lease) {
      await expect(
        readingRepo.markDone({ ...lease, fencingToken: lease.fencingToken - 1 }, fixedClock.toISOString()),
      ).rejects.toMatchObject({ code: 'LEASE_CONFLICT' });

      await readingRepo.markDone(lease, fixedClock.toISOString());
      const afterDone = await readingRepo.listAllForDiagnostics();
      expect(afterDone[0]?.status).toBe('DONE');
    }
  });
});
