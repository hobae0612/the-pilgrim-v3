import { randomUUID } from 'node:crypto';
import { CANDIDATE_KRV1961_CONTENT_VERSION, DEFAULT_OFFLINE_POLICY } from '@pilgrim/config';
import { meProgressResponseSchema, meResponseSchema } from '@pilgrim/schemas';
import type {
  CompletionRequest,
  OfflinePolicyDto,
  UpsertHighlightRequest,
  UpsertReadingPositionRequest,
} from '@pilgrim/types';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import {
  AppHttpError,
  type AuthAdapter,
  InMemoryAccountAndDeletionRepository,
  InMemoryHighlightRepository,
  InMemoryReadingRepository,
  createApp,
} from '../../apps/api/src/app.ts';
import type {
  AuthProviderUserRecord,
  VerifiedAuthToken,
  VerifiedGoogleOAuthToken,
} from '../../apps/api/src/security/auth-adapter.ts';
import {
  OutboxStorageError,
  PilgrimOfflineStore,
  PilgrimOutboxEngine,
  type OutboxSessionContext,
  type WebLocksLike,
  classifyIdbError,
  computeRetryDelayMs,
} from '../../apps/web/src/lib/outbox/index.ts';
import {
  applyServiceWorkerUpdate,
  canSafelyActivateSwUpdate,
} from '../../apps/web/src/lib/pwa-register.ts';
import { isCacheableAppShellRequest } from '../../apps/web/src/lib/sw-policy.ts';

class MultiAccountTestAuthAdapter implements AuthAdapter {
  private readonly tokens = new Map<string, string>();

  bindToken(token: string, uid: string): void {
    this.tokens.set(token, uid);
  }

  revokeToken(token: string): void {
    this.tokens.delete(token);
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

async function createTestBackend() {
  const fixedClock = new Date('2026-12-08T10:00:00.000Z');
  const authAdapter = new MultiAccountTestAuthAdapter();
  authAdapter.bindToken('tok-a', 'uid-a');
  authAdapter.bindToken('tok-b', 'uid-b');

  const accountRepo = new InMemoryAccountAndDeletionRepository();
  const readingRepo = new InMemoryReadingRepository(accountRepo);
  const highlightRepo = new InMemoryHighlightRepository();

  const app = createApp({
    environment: 'test',
    authAdapter,
    accountRepository: accountRepo,
    deletionJobRepository: accountRepo,
    readingRepository: readingRepo,
    highlightRepository: highlightRepo,
    now: () => fixedClock,
  });

  const createUser = async (token: string, nickname: string) => {
    const res = await app.request('/v1/me', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ageBand: 'AGE_14_PLUS',
        nickname,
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
  };

  const userA = await createUser('tok-a', '순례자A');
  const userB = await createUser('tok-b', '순례자B');

  return { app, authAdapter, userA, userB, fixedClock };
}

function createHonoFetchSpy(
  app: ReturnType<typeof createApp>,
  overrides?: {
    policyOverride?: () => Promise<Response> | Response;
    interceptRequest?: (
      url: string,
      init: RequestInit | undefined,
    ) => Promise<Response | null> | Response | null;
  },
) {
  const calls: Array<{ method: string; path: string; authHeader: string | null }> = [];

  const fetchImpl: typeof fetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(rawUrl, 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const authHeader = headers.get('Authorization');

    calls.push({ method, path: parsed.pathname, authHeader });

    if (parsed.pathname === '/v1/offline-policy' && overrides?.policyOverride) {
      return overrides.policyOverride();
    }

    if (overrides?.interceptRequest) {
      const intercepted = await overrides.interceptRequest(parsed.pathname, init);
      if (intercepted) {
        return intercepted;
      }
    }

    return app.request(`${parsed.pathname}${parsed.search}`, init);
  };

  return { fetchImpl, calls };
}

function makeCompletionPayload(
  pilgrimageId: string,
  chapter = 1,
  eventId = randomUUID(),
): CompletionRequest {
  return {
    eventId,
    pilgrimageId,
    translationId: 'KRV1961',
    contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
    bookId: 'GEN',
    chapter,
    clientOccurredAt: '2026-12-08T10:00:00.000Z',
    evidence: {
      endReached: true,
      activeSeconds: 20,
    },
  };
}

function makeReadingPositionPayload(chapter = 2, expectedRevision = 0): UpsertReadingPositionRequest {
  return {
    expectedRevision,
    position: {
      translationId: 'KRV1961',
      contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
      versificationId: 'KRV1961',
      bookId: 'GEN',
      chapter,
      verseId: '1',
      offset: 0,
      offsetUnit: 'UTF16_CODE_UNIT',
      deviceId: 'device-test-1',
    },
  };
}

function makeHighlightPayload(
  chapter = 1,
  expectedRevision: number | null = null,
): UpsertHighlightRequest {
  return {
    expectedRevision,
    payload: {
      translationId: 'KRV1961',
      contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
      versificationId: 'KRV1961',
      bookId: 'GEN',
      chapter,
      verseStartId: '1',
      verseEndId: '1',
      startOffset: 0,
      endOffset: 5,
      offsetUnit: 'UTF16_CODE_UNIT',
      selectedTextHash: 'a'.repeat(64),
      color: 'OCHRE',
    },
  };
}

describe('P7 PWA, IndexedDB Outbox 5-Boundary State Machine, Policy Revalidation & Account Isolation', () => {
  it('Boundary #1 (SENDING crash recovery): resolves ACKNOWLEDGED via receipt without duplicate POST, and re-sends UNKNOWN with exact same eventId/payload', async () => {
    const { app, userA } = await createTestBackend();
    const idb = new IDBFactory();
    const store = new PilgrimOfflineStore({ indexedDB: idb });

    const ackedEventId = randomUUID();
    const ackedPayload = makeCompletionPayload(userA.currentPilgrimageId, 1, ackedEventId);

    // Pre-commit ackedEventId on server (simulating response lost right after server commit)
    const preRes = await app.request('/v1/chapter-completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify(ackedPayload),
    });
    expect(preRes.status).toBe(201);

    const unknownEventId = randomUUID();
    const unknownPayload = makeCompletionPayload(userA.currentPilgrimageId, 2, unknownEventId);

    const sessionA: OutboxSessionContext = {
      accountId: userA.id,
      firebaseUid: 'uid-a',
      getIdToken: async () => 'tok-a',
    };

    const { fetchImpl, calls } = createHonoFetchSpy(app);
    const engine = new PilgrimOutboxEngine({
      store,
      getSession: () => sessionA,
      fetchImpl,
      locks: null,
    });

    // Seed both records directly as SENDING (as if tab crashed mid-flight)
    await store.putRecord({
      id: ackedEventId,
      kind: 'CHAPTER_COMPLETION',
      accountId: userA.id,
      firebaseUid: 'uid-a',
      status: 'SENDING',
      originatedOffline: false,
      policyVersion: DEFAULT_OFFLINE_POLICY.policyVersion,
      contentVersion: DEFAULT_OFFLINE_POLICY.contentVersion,
      payload: ackedPayload,
      attempts: 0,
      createdAt: '2026-12-08T10:00:01.000Z',
      updatedAt: '2026-12-08T10:00:01.000Z',
      nextRetryAtMs: 0,
    });

    await store.putRecord({
      id: unknownEventId,
      kind: 'CHAPTER_COMPLETION',
      accountId: userA.id,
      firebaseUid: 'uid-a',
      status: 'SENDING',
      originatedOffline: false,
      policyVersion: DEFAULT_OFFLINE_POLICY.policyVersion,
      contentVersion: DEFAULT_OFFLINE_POLICY.contentVersion,
      payload: unknownPayload,
      attempts: 0,
      createdAt: '2026-12-08T10:00:02.000Z',
      updatedAt: '2026-12-08T10:00:02.000Z',
      nextRetryAtMs: 0,
    });

    const drainRes = await engine.drain();
    expect(drainRes.status).toBe('COMPLETED');
    expect(drainRes.recoveredSending).toBe(2);
    expect(drainRes.acknowledged).toBe(2);

    // Acked record: receipt checked, 0 duplicate POSTs!
    const postCalls = calls.filter((c) => c.method === 'POST' && c.path === '/v1/chapter-completions');
    expect(postCalls).toHaveLength(1);
    expect(
      calls.filter(
        (c) =>
          c.method === 'GET' &&
          c.path === `/v1/me/chapter-completions/${ackedEventId}/receipt`,
      ),
    ).toHaveLength(1);
    expect(
      calls.filter(
        (c) =>
          c.method === 'GET' &&
          c.path === `/v1/me/chapter-completions/${unknownEventId}/receipt`,
      ),
    ).toHaveLength(1);

    const recAcked = await store.getRecord(ackedEventId);
    const recUnknown = await store.getRecord(unknownEventId);
    expect(recAcked?.status).toBe('ACKNOWLEDGED');
    expect(recUnknown?.status).toBe('ACKNOWLEDGED');
    expect(recUnknown?.payload).toEqual(unknownPayload);

    const progressRes = await app.request('/v1/me/progress', {
      headers: { Authorization: 'Bearer tok-a' },
    });
    const progress = meProgressResponseSchema.parse(await progressRes.json());
    expect(progress.progress.completedCount).toBe(2);

    store.close();
  });

  it('Boundary #2 (IDBTransaction.oncomplete): rejects aborted writes, preserves prior state, and classifies QuotaExceededError', async () => {
    const idb = new IDBFactory();
    const store = new PilgrimOfflineStore({ indexedDB: idb });

    const abortRecordId = randomUUID();
    await expect(
      store.putRecord(
        {
          id: abortRecordId,
          kind: 'READING_POSITION',
          accountId: 'acc-1',
          firebaseUid: 'uid-1',
          status: 'PENDING',
          originatedOffline: true,
          policyVersion: 1,
          contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
          payload: makeReadingPositionPayload(3),
          attempts: 0,
          createdAt: '2026-12-08T10:00:00.000Z',
          updatedAt: '2026-12-08T10:00:00.000Z',
          nextRetryAtMs: 0,
        },
        {
          beforeComplete: (tx) => {
            tx.abort();
          },
        },
      ),
    ).rejects.toThrowError(OutboxStorageError);

    expect(await store.getRecord(abortRecordId)).toBeNull();

    const quotaErr = new DOMException('Quota exceeded', 'QuotaExceededError');
    expect(classifyIdbError(quotaErr)).toBe('STORAGE_QUOTA_EXCEEDED');

    store.close();
  });

  it('Boundary #3 (Account switch A -> B mid-SENDING) & isolation: stops HTTP send on UID/account mismatch and isolates UI summaries', async () => {
    const { app, userA, userB } = await createTestBackend();
    const idb = new IDBFactory();
    const store = new PilgrimOfflineStore({ indexedDB: idb });

    const sessionA: OutboxSessionContext = {
      accountId: userA.id,
      firebaseUid: 'uid-a',
      getIdToken: async () => 'tok-a',
    };
    const sessionB: OutboxSessionContext = {
      accountId: userB.id,
      firebaseUid: 'uid-b',
      getIdToken: async () => 'tok-b',
    };

    let activeSession: OutboxSessionContext | null = sessionA;
    const { fetchImpl, calls } = createHonoFetchSpy(app);

    const engine = new PilgrimOutboxEngine({
      store,
      getSession: () => activeSession,
      fetchImpl,
      locks: null,
      onBeforeHttpSend: () => {
        // Switch active account from A -> B right after put(SENDING) completes and before HTTP fetch!
        activeSession = sessionB;
      },
    });

    const recordA = await engine.enqueue({
      kind: 'READING_POSITION',
      originatedOffline: true,
      policy: DEFAULT_OFFLINE_POLICY,
      payload: makeReadingPositionPayload(5),
      session: sessionA,
    });

    const drainRes = await engine.drain();
    expect(drainRes.abortedDueToAccountSwitch).toBe(1);
    // Only GET /v1/offline-policy happened; 0 PUT /v1/me/reading-position calls sent!
    const mutationCalls = calls.filter((c) => c.path !== '/v1/offline-policy');
    expect(mutationCalls).toHaveLength(0);

    // Record A reverted safely to PENDING under accountA, NOT leaked into accountB
    const savedA = await store.getRecord(recordA.id);
    expect(savedA?.status).toBe('PENDING');
    expect(savedA?.accountId).toBe(userA.id);
    expect(savedA?.firebaseUid).toBe('uid-a');

    const summaryA = await engine.getAccountSummary(userA.id, 'uid-a');
    const summaryB = await engine.getAccountSummary(userB.id, 'uid-b');
    expect(summaryA.unsyncedCount).toBe(1);
    expect(summaryB.unsyncedCount).toBe(0);
    expect(summaryB.actionRequiredCount).toBe(0);

    const warningA = await engine.checkAccountSwitchWarning(userA.id, 'uid-a');
    expect(warningA.hasUnsynced).toBe(true);
    expect(warningA.unsyncedCount).toBe(1);

    // Also enqueue one record for Account B, then clear Account A -> Account B stays intact
    await engine.enqueue({
      kind: 'READING_POSITION',
      originatedOffline: true,
      policy: DEFAULT_OFFLINE_POLICY,
      payload: makeReadingPositionPayload(7),
      session: sessionB,
    });

    await engine.clearAccountLocalState(userA.id, 'uid-a');
    expect((await engine.getAccountSummary(userA.id, 'uid-a')).unsyncedCount).toBe(0);
    expect((await engine.getAccountSummary(userB.id, 'uid-b')).unsyncedCount).toBe(1);

    store.close();
  });

  it('Boundary #4 (Multi-tab single drain): serializes concurrent drains via Web Locks and IDB lease fallback', async () => {
    const { app, userA } = await createTestBackend();
    const sessionA: OutboxSessionContext = {
      accountId: userA.id,
      firebaseUid: 'uid-a',
      getIdToken: async () => 'tok-a',
    };

    // 4a. Web Locks { ifAvailable: true }
    {
      const idb = new IDBFactory();
      const store = new PilgrimOfflineStore({ indexedDB: idb });
      let lockHeld = false;
      const mockLocks: WebLocksLike = {
        async request(_name, options, callback) {
          if (options.ifAvailable && lockHeld) {
            return callback(null);
          }
          lockHeld = true;
          try {
            return await callback({ name: _name });
          } finally {
            lockHeld = false;
          }
        },
      };

      const { fetchImpl, calls } = createHonoFetchSpy(app, {
        interceptRequest: async (path) => {
          if (path === '/v1/me/reading-position') {
            await new Promise((r) => setTimeout(r, 25));
          }
          return null;
        },
      });

      const tab1 = new PilgrimOutboxEngine({
        store,
        getSession: () => sessionA,
        fetchImpl,
        locks: mockLocks,
        tabId: 'tab-1',
      });
      const tab2 = new PilgrimOutboxEngine({
        store,
        getSession: () => sessionA,
        fetchImpl,
        locks: mockLocks,
        tabId: 'tab-2',
      });

      await tab1.enqueue({
        kind: 'READING_POSITION',
        originatedOffline: true,
        policy: DEFAULT_OFFLINE_POLICY,
        payload: makeReadingPositionPayload(4),
      });

      const [r1, r2] = await Promise.all([tab1.drain(), tab2.drain()]);
      expect([r1.status, r2.status].sort()).toEqual(['COMPLETED', 'SKIPPED_LOCK_HELD']);
      expect(r1.acknowledged + r2.acknowledged).toBe(1);
      expect(calls.filter((c) => c.path === '/v1/me/reading-position')).toHaveLength(1);
      store.close();
    }

    // 4b. IndexedDB lease fallback when navigator.locks is unavailable
    {
      const idb = new IDBFactory();
      const store = new PilgrimOfflineStore({ indexedDB: idb });
      const { fetchImpl, calls } = createHonoFetchSpy(app, {
        interceptRequest: async (path) => {
          if (path === '/v1/me/reading-position') {
            await new Promise((r) => setTimeout(r, 25));
          }
          return null;
        },
      });

      const tab1 = new PilgrimOutboxEngine({
        store,
        getSession: () => sessionA,
        fetchImpl,
        locks: null,
        tabId: 'tab-1',
      });
      const tab2 = new PilgrimOutboxEngine({
        store,
        getSession: () => sessionA,
        fetchImpl,
        locks: null,
        tabId: 'tab-2',
      });

      await tab1.enqueue({
        kind: 'READING_POSITION',
        originatedOffline: true,
        policy: DEFAULT_OFFLINE_POLICY,
        payload: makeReadingPositionPayload(6, 1),
      });

      const [r1, r2] = await Promise.all([tab1.drain(), tab2.drain()]);
      expect([r1.status, r2.status].sort()).toEqual(['COMPLETED', 'SKIPPED_LOCK_HELD']);
      expect(r1.acknowledged + r2.acknowledged).toBe(1);
      expect(calls.filter((c) => c.path === '/v1/me/reading-position')).toHaveLength(1);

      // After tab1 releases lease, tab2 can drain cleanly
      const followUp = await tab2.drain();
      expect(followUp.status).toBe('COMPLETED');
      store.close();
    }
  });

  it('Boundary #5 (Pre-drain /v1/offline-policy revalidation): defers on network failure, blocks version drift and disallowed offline completions, allows online-originated retry', async () => {
    const { app, userA } = await createTestBackend();
    const idb = new IDBFactory();
    const store = new PilgrimOfflineStore({ indexedDB: idb });
    const sessionA: OutboxSessionContext = {
      accountId: userA.id,
      firebaseUid: 'uid-a',
      getIdToken: async () => 'tok-a',
    };

    let currentPolicyResponse: () => Promise<Response> | Response = () => {
      throw new Error('Airplane mode network down');
    };

    const { fetchImpl, calls } = createHonoFetchSpy(app, {
      policyOverride: () => currentPolicyResponse(),
    });

    const engine = new PilgrimOutboxEngine({
      store,
      getSession: () => sessionA,
      fetchImpl,
      locks: null,
    });

    const offlineCompletion = await engine.enqueue({
      kind: 'CHAPTER_COMPLETION',
      originatedOffline: true,
      policy: DEFAULT_OFFLINE_POLICY,
      payload: makeCompletionPayload(userA.currentPilgrimageId, 1),
    });

    const onlineRetryCompletion = await engine.enqueue({
      kind: 'CHAPTER_COMPLETION',
      originatedOffline: false,
      policy: DEFAULT_OFFLINE_POLICY,
      payload: makeCompletionPayload(userA.currentPilgrimageId, 2),
    });

    const posOldVersion = await engine.enqueue({
      kind: 'READING_POSITION',
      originatedOffline: true,
      policy: {
        policyVersion: 0,
        contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
      },
      payload: makeReadingPositionPayload(2),
    });

    // 5a. Airplane mode: policy fetch fails -> DEFERRED_POLICY_UNREACHABLE, 0 mutation calls
    const deferred = await engine.drain();
    expect(deferred.status).toBe('DEFERRED_POLICY_UNREACHABLE');
    expect(calls.filter((c) => c.path !== '/v1/offline-policy')).toHaveLength(0);

    // 5b. Policy reachable (DEFAULT_OFFLINE_POLICY: policyVersion=1, offlineCompletionAllowed=false)
    currentPolicyResponse = () =>
      new Response(JSON.stringify(DEFAULT_OFFLINE_POLICY satisfies OfflinePolicyDto), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const res = await engine.drain();
    expect(res.status).toBe('COMPLETED');
    expect(res.acknowledged).toBe(1);
    expect(res.actionRequired).toBe(2);

    const savedOfflineComp = await store.getRecord(offlineCompletion.id);
    expect(savedOfflineComp?.status).toBe('ACTION_REQUIRED');
    expect(savedOfflineComp?.actionRequiredReason).toBe('OFFLINE_COMPLETION_DISALLOWED');

    const savedOldPos = await store.getRecord(posOldVersion.id);
    expect(savedOldPos?.status).toBe('ACTION_REQUIRED');
    expect(savedOldPos?.actionRequiredReason).toBe('POLICY_OR_VERSION_CHANGED');

    const savedOnlineComp = await store.getRecord(onlineRetryCompletion.id);
    expect(savedOnlineComp?.status).toBe('ACKNOWLEDGED');

    store.close();
  });

  it('handles 429 Retry-After, 401 token expiry, 409 conflict, and 10x identical replay idempotency', async () => {
    const { app, authAdapter, userA } = await createTestBackend();
    const idb = new IDBFactory();
    const store = new PilgrimOfflineStore({ indexedDB: idb });

    let token = 'tok-a';
    const sessionA: OutboxSessionContext = {
      accountId: userA.id,
      firebaseUid: 'uid-a',
      getIdToken: async () => token,
    };

    let fixedNowMs = Date.parse('2026-12-08T10:00:00.000Z');
    let force429 = true;

    const { fetchImpl } = createHonoFetchSpy(app, {
      interceptRequest: (path) => {
        if (force429 && path === '/v1/me/reading-position') {
          force429 = false;
          return new Response(JSON.stringify({ error: { code: 'RATE_LIMITED' } }), {
            status: 429,
            headers: { 'Retry-After': '12' },
          });
        }
        return null;
      },
    });

    const engine = new PilgrimOutboxEngine({
      store,
      getSession: () => sessionA,
      fetchImpl,
      locks: null,
      now: () => fixedNowMs,
      random: () => 0.5,
    });

    // 429 Retry-After -> RETRY with nextRetryAtMs >= now + 12_000
    const rateLimitedPos = await engine.enqueue({
      kind: 'READING_POSITION',
      originatedOffline: true,
      policy: DEFAULT_OFFLINE_POLICY,
      payload: makeReadingPositionPayload(3),
    });

    const firstDrain = await engine.drain();
    expect(firstDrain.retried).toBe(1);
    const after429 = await store.getRecord(rateLimitedPos.id);
    expect(after429?.status).toBe('RETRY');
    expect(after429?.nextRetryAtMs).toBe(fixedNowMs + 12_000);
    expect(computeRetryDelayMs(2, '12')).toBe(12_000);

    // Before backoff expires -> skipped; after 12s -> succeeds
    fixedNowMs += 12_000;
    const secondDrain = await engine.drain();
    expect(secondDrain.acknowledged).toBe(1);
    expect((await store.getRecord(rateLimitedPos.id))?.status).toBe('ACKNOWLEDGED');

    // 409 Conflict on highlight expectedRevision mismatch (revision is 0, submit another expectedRevision 0 after rev=1 committed)
    const hlId = 'hl-conflict-1';
    await app.request(`/v1/me/highlights/${hlId}`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer tok-a', 'Content-Type': 'application/json' },
      body: JSON.stringify(makeHighlightPayload(1)),
    });
    const conflictRec = await engine.enqueue({
      kind: 'HIGHLIGHT_UPSERT',
      targetResourceId: hlId,
      originatedOffline: true,
      policy: DEFAULT_OFFLINE_POLICY,
      payload: makeHighlightPayload(1),
    });
    await engine.drain();
    const savedConflict = await store.getRecord(conflictRec.id);
    expect(savedConflict?.status).toBe('ACTION_REQUIRED');
    expect(savedConflict?.actionRequiredReason).toBe('CONFLICT');

    // 401 Token expiry -> ACTION_REQUIRED (AUTH_EXPIRED)
    authAdapter.revokeToken('tok-a');
    token = 'tok-expired';
    const authFailRec = await engine.enqueue({
      kind: 'READING_POSITION',
      originatedOffline: true,
      policy: DEFAULT_OFFLINE_POLICY,
      payload: { ...makeReadingPositionPayload(8), expectedRevision: 1 },
    });
    await engine.drain();
    const savedAuthFail = await store.getRecord(authFailRec.id);
    expect(savedAuthFail?.status).toBe('ACTION_REQUIRED');
    expect(savedAuthFail?.actionRequiredReason).toBe('AUTH_EXPIRED');

    // 10x identical replay against server -> progress stays 1
    authAdapter.bindToken('tok-a-fresh', 'uid-a');
    token = 'tok-a-fresh';
    const replayEventId = randomUUID();
    const replayPayload = makeCompletionPayload(userA.currentPilgrimageId, 1, replayEventId);
    for (let i = 0; i < 10; i++) {
      const replayRes = await app.request('/v1/chapter-completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-a-fresh', 'Content-Type': 'application/json' },
        body: JSON.stringify(replayPayload),
      });
      expect([200, 201]).toContain(replayRes.status);
    }
    const progressRes = await app.request('/v1/me/progress', {
      headers: { Authorization: 'Bearer tok-a-fresh' },
    });
    const progress = meProgressResponseSchema.parse(await progressRes.json());
    expect(progress.progress.completedCount).toBe(1);

    store.close();
  });

  it('enforces SW cache policy safety and blocks SW SKIP_WAITING while SENDING', () => {
    const origin = 'https://pilgrim.example';
    expect(
      isCacheableAppShellRequest({
        url: 'https://pilgrim.example/v1/me/progress',
        method: 'GET',
        hasAuthHeader: false,
        origin,
      }),
    ).toBe(false);
    expect(
      isCacheableAppShellRequest({
        url: 'https://pilgrim.example/v1/bible/translations/KRV1961/books/GEN/chapters/1',
        method: 'GET',
        hasAuthHeader: false,
        origin,
      }),
    ).toBe(false);
    expect(
      isCacheableAppShellRequest({
        url: 'https://pilgrim.example/art/home-landscape/dawn.png',
        method: 'GET',
        hasAuthHeader: true,
        origin,
      }),
    ).toBe(false);
    expect(
      isCacheableAppShellRequest({
        url: 'https://pilgrim.example/assets/index.js',
        method: 'POST',
        hasAuthHeader: false,
        origin,
      }),
    ).toBe(false);
    expect(
      isCacheableAppShellRequest({
        url: 'https://evil.example/assets/index.js',
        method: 'GET',
        hasAuthHeader: false,
        origin,
      }),
    ).toBe(false);

    expect(
      isCacheableAppShellRequest({
        url: 'https://pilgrim.example/',
        method: 'GET',
        hasAuthHeader: false,
        origin,
      }),
    ).toBe(true);
    expect(
      isCacheableAppShellRequest({
        url: 'https://pilgrim.example/manifest.webmanifest',
        method: 'GET',
        hasAuthHeader: false,
        origin,
      }),
    ).toBe(true);
    expect(
      isCacheableAppShellRequest({
        url: 'https://pilgrim.example/art/home-landscape/night.png',
        method: 'GET',
        hasAuthHeader: false,
        origin,
      }),
    ).toBe(true);

    // SW update safety guard
    expect(canSafelyActivateSwUpdate({ sendingCount: 1, pendingCount: 0 }).allowed).toBe(false);
    const pendingWarn = canSafelyActivateSwUpdate({ sendingCount: 0, pendingCount: 2 });
    expect(pendingWarn.allowed).toBe(true);
    expect(pendingWarn.warning).toContain('2건');

    const postedMessages: unknown[] = [];
    const fakeReg = {
      waiting: {
        postMessage: (msg: unknown) => postedMessages.push(msg),
      },
    } as unknown as ServiceWorkerRegistration;

    const blocked = applyServiceWorkerUpdate(fakeReg, { sendingCount: 1, pendingCount: 0 });
    expect(blocked.applied).toBe(false);
    expect(postedMessages).toHaveLength(0);

    const applied = applyServiceWorkerUpdate(fakeReg, { sendingCount: 0, pendingCount: 0 });
    expect(applied.applied).toBe(true);
    expect(postedMessages).toEqual([{ type: 'SKIP_WAITING' }]);
  });
});
