import { randomUUID } from 'node:crypto';
import {
  meResponseSchema,
  publicRankingListResponseSchema,
} from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';
import {
  AccountDeletionService,
  AppHttpError,
  type AuthAdapter,
  ChurchRankingService,
  InMemoryAccountAndDeletionRepository,
  InMemoryAuditLogRepository,
  InMemoryChurchAndRankingRepository,
  createApp,
} from '../../apps/api/src/app.ts';
import type {
  AuthProviderUserRecord,
  VerifiedAuthToken,
  VerifiedGoogleOAuthToken,
} from '../../apps/api/src/security/auth-adapter.ts';

class P10TestAuthAdapter implements AuthAdapter {
  private readonly tokens = new Map<
    string,
    { uid: string; provider: 'anonymous' | 'google.com'; authTimeSec: number; mfa?: string }
  >();

  bind(token: string, uid: string, provider: 'anonymous' | 'google.com' = 'anonymous', mfa?: string) {
    this.tokens.set(token, {
      uid,
      provider,
      authTimeSec: Math.floor(Date.parse('2026-12-08T10:00:00.000Z') / 1000),
      ...(mfa ? { mfa } : {}),
    });
  }

  async verifyIdToken(idToken: string): Promise<VerifiedAuthToken> {
    const entry = this.tokens.get(idToken);
    if (!entry) {
      throw new AppHttpError('INVALID_AUTH_TOKEN', 401, 'Invalid token');
    }
    return {
      uid: entry.uid,
      signInProvider: entry.provider,
      authTimeSec: entry.authTimeSec,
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

async function onboardTestUser(app: ReturnType<typeof createApp>, token: string, nickname: string) {
  const res = await app.request('/v1/me', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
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
}

describe('P10 Church Selection, 30d Cooldown, >=5 Visibility Gate, Anti-Abuse Holds, Opt-Out & Deletion', () => {
  it('enforces ACTIVE church search, 30d cooldown, 5-participant visibility gate, held burst exclusion, opt-out purge, and deletion cleanup', async () => {
    const nowMs = Date.parse('2026-12-08T10:00:00.000Z');
    const authAdapter = new P10TestAuthAdapter();
    for (let i = 1; i <= 5; i++) {
      authAdapter.bind(`tok-u${i}`, `uid-u${i}`);
    }
    authAdapter.bind('tok-admin', 'uid-admin', 'google.com', 'totp');

    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const auditLogRepo = new InMemoryAuditLogRepository();
    const churchRankingRepo = new InMemoryChurchAndRankingRepository();
    const churchRankingService = new ChurchRankingService({
      churchRankingRepo,
      auditLogRepo,
      now: () => new Date(nowMs),
    });

    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      auditLogRepository: auditLogRepo,
      churchRankingRepository: churchRankingRepo,
      adminAllowlistUids: new Set(['uid-admin']),
      now: () => new Date(nowMs),
    });

    // Admin adds a HIDDEN church -> must NOT appear in public search or be selectable
    const hideChurchRes = await app.request('/v1/admin/churches', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'hidden-church',
        name: '비공개대기교회',
        regionCode: 'SEOUL',
        regionLabel: '서울 마포구',
        publicAddress: '서울특별시 마포구',
        sourceReference: 'MANUAL_REVIEW',
        status: 'HIDDEN',
        reason: 'Duplicate entry pending merge',
      }),
    });
    expect(hideChurchRes.status).toBe(200);

    const searchRes = await app.request('/v1/churches?q=새벽문');
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as { items: Array<{ id: string }> };
    expect(searchBody.items.map((c) => c.id)).toEqual(['seoul-dawn-gate']);

    const hiddenSearchRes = await app.request('/v1/churches?q=비공개대기');
    expect(((await hiddenSearchRes.json()) as { items: unknown[] }).items).toHaveLength(0);

    // Reject selecting HIDDEN church
    const u1 = await onboardTestUser(app, 'tok-u1', '숨겨진유저1');
    const badSelect = await app.request('/v1/me/church', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ churchId: 'hidden-church', rankingOptIn: false }),
    });
    expect(badSelect.status).toBe(400);

    // U1 selects seoul-dawn-gate with default rankingOptIn: false -> changing to another church within 30d returns 409
    const select1 = await app.request('/v1/me/church', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ churchId: 'seoul-dawn-gate' }),
    });
    expect(select1.status).toBe(200);
    expect(((await select1.json()) as { membership: { rankingOptIn: boolean } }).membership.rankingOptIn).toBe(false);

    const cooldownBlocked = await app.request('/v1/me/church', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-u1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ churchId: 'busan-harbor-light' }),
    });
    expect(cooldownBlocked.status).toBe(409);

    // Opt in U1..U4 (4 participants < 5) + record contributions -> church MUST stay hidden
    const users = [u1];
    for (let i = 2; i <= 5; i++) {
      users.push(await onboardTestUser(app, `tok-u${i}`, `비공개유저${i}`));
    }
    for (let i = 0; i < 4; i++) {
      const targetUser = users[i]!;
      await app.request('/v1/me/church', {
        method: 'PATCH',
        headers: { Authorization: `Bearer tok-u${i + 1}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ churchId: 'seoul-dawn-gate', rankingOptIn: true }),
      });
      // Normal contribution on user active day 3
      const contrib = await churchRankingService.recordCompletionContribution({
        userId: targetUser.id,
        eventId: randomUUID(),
        effectiveDate: '2026-12-08',
        activeSeconds: 25,
        userActiveDayCount: 3,
      });
      expect(contrib.recorded).toBe(true);
    }

    // Recompute with 4 users -> 0 public entries!
    const recompute4 = await app.request('/v1/admin/rankings/2026-Q4/recompute', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin' },
    });
    expect(recompute4.status).toBe(200);
    const rank4Body = publicRankingListResponseSchema.parse(
      await (await app.request('/v1/rankings/2026-Q4')).json(),
    );
    expect(rank4Body.items).toHaveLength(0);

    // 5th user joins & opts in -> meets >=5 visibility threshold! Also test HELD suspicious burst
    await app.request('/v1/me/church', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-u5', 'Content-Type': 'application/json' },
      body: JSON.stringify({ churchId: 'seoul-dawn-gate', rankingOptIn: true }),
    });
    // Day eligibility < 3 -> ignored cleanly
    const tooNew = await churchRankingService.recordCompletionContribution({
      userId: users[4]!.id,
      eventId: randomUUID(),
      effectiveDate: '2026-12-08',
      activeSeconds: 25,
      userActiveDayCount: 2,
    });
    expect(tooNew.recorded).toBe(false);

    // Day eligibility >= 3 -> valid contribution
    await churchRankingService.recordCompletionContribution({
      userId: users[4]!.id,
      eventId: randomUUID(),
      effectiveDate: '2026-12-08',
      activeSeconds: 25,
      userActiveDayCount: 3,
    });
    // Offline-originated -> HELD with holdRefId for CS appeal (excluded from score)
    const heldRes = await churchRankingService.recordCompletionContribution({
      userId: users[4]!.id,
      eventId: randomUUID(),
      effectiveDate: '2026-12-08',
      activeSeconds: 25,
      userActiveDayCount: 3,
      originatedOffline: true,
    });
    expect(heldRes.contribution?.contributionStatus).toBe('HELD');
    expect(heldRes.contribution?.holdRefId).toMatch(/^HOLD-/);

    const recompute5 = await app.request('/v1/admin/rankings/2026-Q4/recompute', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin' },
    });
    expect(recompute5.status).toBe(200);
    const rank5Raw = await (await app.request('/v1/rankings/2026-Q4')).json();
    const rank5Body = publicRankingListResponseSchema.parse(rank5Raw);
    expect(rank5Body.items).toHaveLength(1);
    expect(rank5Body.items[0]?.churchId).toBe('seoul-dawn-gate');
    expect(rank5Body.items[0]?.score).toBeGreaterThan(0);

    // Strict privacy check: zero nicknames or userIds in public DTO JSON
    const serializedRanking = JSON.stringify(rank5Raw);
    expect(serializedRanking).not.toContain('숨겨진유저');
    expect(serializedRanking).not.toContain('비공개유저');
    expect(serializedRanking).not.toContain(u1.id);

    // U5 opts out -> drops active count back to 4 -> church immediately disappears from public ranking!
    await app.request('/v1/me/church', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-u5', 'Content-Type': 'application/json' },
      body: JSON.stringify({ rankingOptIn: false }),
    });
    const afterOptOut = publicRankingListResponseSchema.parse(
      await (await app.request('/v1/rankings/2026-Q4')).json(),
    );
    expect(afterOptOut.items).toHaveLength(0);

    // Also test AccountDeletionService Step 3 purges membership & contributions cleanly
    const delWorker = new AccountDeletionService({
      deletionRepo: accountRepo,
      authAdapter,
      auditLogRepo,
      now: () => new Date(nowMs),
      purgeRankingLinks: (userId) => churchRankingService.purgeUserRankingLinks(userId),
    });
    await app.request('/v1/me/deletion-requests', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-u1' },
    });
    const delRes = await delWorker.processNextDueJob('worker-p10', 'req-p10-del');
    expect(delRes.finalStatus).toBe('COMPLETE');
    expect(await churchRankingRepo.getMembership(u1.id)).toBeNull();
  });
});
