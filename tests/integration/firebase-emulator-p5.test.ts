import { randomUUID } from 'node:crypto';
import {
  completionReceiptResponseSchema,
  completionResultSchema,
  meInventoryResponseSchema,
  meProgressResponseSchema,
  meResponseSchema,
} from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';
import {
  FirebaseAdminAuthAdapter,
  FirestoreAccountAndDeletionRepository,
  FirestoreReadingRepository,
  createApp,
} from '../../apps/api/src/app.ts';

const AUTH_EMULATOR = process.env['FIREBASE_AUTH_EMULATOR_HOST'];
const FIRESTORE_EMULATOR = process.env['FIRESTORE_EMULATOR_HOST'];
const HAS_EMULATORS = Boolean(AUTH_EMULATOR && FIRESTORE_EMULATOR);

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

describe.runIf(HAS_EMULATORS)('P5 Firestore Emulator concurrency, rewards, grass & outbox tests', () => {
  it('commits exact 1 completion across 25 concurrent identical & conflicting requests in Firestore transaction', async () => {
    const authAdapter = new FirebaseAdminAuthAdapter({
      environment: 'test',
      enforceAppCheck: false,
    });
    const accountRepo = new FirestoreAccountAndDeletionRepository({ environment: 'test' });
    const readingRepo = new FirestoreReadingRepository({ environment: 'test' });

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      enableServerOutbox: false,
    });

    const userAuth = await signUpAnonymousInEmulator();
    const createMe = await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ageBand: 'AGE_14_PLUS',
        nickname: '동시성순례자',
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
    expect(createMe.status).toBe(201);
    const me = meResponseSchema.parse(await createMe.json());
    const pilgrimageId = me.user.currentPilgrimageId;

    const sharedEventId = randomUUID();
    const payloadForEvent = (eventId: string) => ({
      eventId,
      pilgrimageId,
      translationId: 'KRV1961',
      contentVersion: 'candidate-f732',
      bookId: 'OBA',
      chapter: 1,
      clientOccurredAt: '2026-12-08T08:00:00.000Z',
      evidence: { activeSeconds: 12, endReached: true },
    });

    // 10 identical-eventId retries + 15 distinct-eventId submissions concurrently = 25 concurrent txs
    const requests = [
      ...Array.from({ length: 10 }, () => payloadForEvent(sharedEventId)),
      ...Array.from({ length: 15 }, () => payloadForEvent(randomUUID())),
    ].map((body) =>
      app.request('/v1/chapter-completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );

    const responses = await Promise.all(requests);
    const statuses = responses.map((r) => r.status);
    const accepted201 = statuses.filter((s) => s === 201).length;
    const ok200 = statuses.filter((s) => s === 200).length;

    expect(accepted201).toBe(1);
    expect(accepted201 + ok200).toBe(25);

    const progressRes = await app.request('/v1/me/progress', {
      headers: { Authorization: `Bearer ${userAuth.idToken}` },
    });
    expect(progressRes.status).toBe(200);
    const progressBody = meProgressResponseSchema.parse(await progressRes.json());
    expect(progressBody.progress.completedCount).toBe(1);
    expect(progressBody.progress.perBookCounts).toEqual({ OBA: 1 });
    expect(progressBody.recentActivities[0]?.acceptedCount).toBe(1);

    const rebuilt = await readingRepo.rebuildProgressFromCompletions(
      me.user.id,
      pilgrimageId,
      progressBody.progress.totalUnits,
      new Date().toISOString(),
    );
    expect(rebuilt.completedCount).toBe(1);

    // Same sharedEventId with different chapter must fail with 409 IDEMPOTENCY_CONFLICT
    const conflictRes = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: sharedEventId,
        pilgrimageId,
        translationId: 'KRV1961',
        contentVersion: 'candidate-f732',
        bookId: 'JON',
        chapter: 1,
        clientOccurredAt: '2026-12-08T08:00:00.000Z',
        evidence: { activeSeconds: 12, endReached: true },
      }),
    });
    expect(conflictRes.status).toBe(409);

    // Complete JON 1..4 on Firestore Emulator -> grants JON_SEA_BOOTS
    for (const ch of [1, 2, 3, 4]) {
      const eventId = randomUUID();
      const res = await app.request('/v1/chapter-completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId,
          pilgrimageId,
          translationId: 'KRV1961',
          contentVersion: 'candidate-f732',
          bookId: 'JON',
          chapter: ch,
          clientOccurredAt: '2026-12-08T08:00:00.000Z',
          evidence: { activeSeconds: 12, endReached: true },
        }),
      });
      expect(res.status).toBe(201);
      const parsed = completionResultSchema.parse(await res.json());
      if (ch === 4) {
        expect(parsed.newReward?.itemId).toBe('JON_SEA_BOOTS');

        const receiptRes = await app.request(`/v1/me/chapter-completions/${eventId}/receipt`, {
          headers: { Authorization: `Bearer ${userAuth.idToken}` },
        });
        expect(receiptRes.status).toBe(200);
        const receipt = completionReceiptResponseSchema.parse(await receiptRes.json());
        expect(receipt.status).toBe('ACKNOWLEDGED');
      }
    }

    const invRes = await app.request('/v1/me/inventory', {
      headers: { Authorization: `Bearer ${userAuth.idToken}` },
    });
    expect(invRes.status).toBe(200);
    const inv = meInventoryResponseSchema.parse(await invRes.json());
    expect(inv.items.some((i) => i.itemId === 'JON_SEA_BOOTS')).toBe(true);
    expect(inv.seals.map((s) => s.bookId).sort()).toEqual(['JON', 'OBA']);

    // Reading position optimistic lock in Firestore
    const put1 = await app.request('/v1/me/reading-position', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRevision: 0,
        position: {
          translationId: 'KRV1961',
          contentVersion: 'candidate-f732',
          versificationId: 'obs-1',
          bookId: 'JON',
          chapter: 4,
          verseId: '1',
          offset: 0,
          offsetUnit: 'UTF16_CODE_UNIT',
          deviceId: 'emu-device-1',
        },
      }),
    });
    expect(put1.status).toBe(200);

    const stalePut = await app.request('/v1/me/reading-position', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRevision: 0,
        position: {
          translationId: 'KRV1961',
          contentVersion: 'candidate-f732',
          versificationId: 'obs-1',
          bookId: 'JON',
          chapter: 4,
          verseId: '2',
          offset: 0,
          offsetUnit: 'UTF16_CODE_UNIT',
          deviceId: 'emu-device-2',
        },
      }),
    });
    expect(stalePut.status).toBe(409);

    // Outbox remains empty when default disabled
    const outboxEvents = await readingRepo.listAllForDiagnostics();
    expect(outboxEvents).toHaveLength(0);
  });

  it('writes serverOutbox with lease & fencing protection when PILGRIM_ENABLE_SERVER_OUTBOX is enabled', async () => {
    const authAdapter = new FirebaseAdminAuthAdapter({
      environment: 'test',
      enforceAppCheck: false,
    });
    const accountRepo = new FirestoreAccountAndDeletionRepository({ environment: 'test' });
    const readingRepo = new FirestoreReadingRepository({ environment: 'test' });

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      readingRepository: readingRepo,
      enableServerOutbox: true,
    });

    const userAuth = await signUpAnonymousInEmulator();
    const createMe = await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ageBand: 'AGE_14_PLUS',
        nickname: '아웃박스순례자',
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
    const me = meResponseSchema.parse(await createMe.json());

    const eventId = randomUUID();
    const compRes = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAuth.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId,
        pilgrimageId: me.user.currentPilgrimageId,
        translationId: 'KRV1961',
        contentVersion: 'candidate-f732',
        bookId: 'GEN',
        chapter: 1,
        clientOccurredAt: '2026-12-08T08:00:00.000Z',
        evidence: { activeSeconds: 10, endReached: true },
      }),
    });
    expect(compRes.status).toBe(201);

    const nowIso = new Date().toISOString();
    const lease = await readingRepo.acquirePendingLease('emu-worker-1', nowIso, 60_000);
    expect(lease).not.toBeNull();
    expect(lease?.eventId).toBe(eventId);

    if (lease) {
      await expect(
        readingRepo.markDone({ ...lease, fencingToken: lease.fencingToken - 1 }, nowIso),
      ).rejects.toMatchObject({ code: 'LEASE_CONFLICT' });

      await readingRepo.markDone(lease, nowIso);
      const events = await readingRepo.listAllForDiagnostics();
      expect(events.find((e) => e.eventId === eventId)?.status).toBe('DONE');
    }
  });
});
