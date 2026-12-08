import { createHash, randomBytes } from 'node:crypto';
import {
  createMeRequestSchema,
  deletionRequestResponseSchema,
  meResponseSchema,
  recoveryCompleteResponseSchema,
  recoveryRedeemResponseSchema,
  rotateRecoveryKeyResponseSchema,
} from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';
import {
  AppHttpError,
  type AuthAdapter,
  InMemoryAccountAndDeletionRepository,
  createApp,
} from '../../apps/api/src/app.ts';
import type {
  AuthProviderUserRecord,
  VerifiedAuthToken,
  VerifiedGoogleOAuthToken,
} from '../../apps/api/src/security/auth-adapter.ts';

interface FakeAuthAccount {
  uid: string;
  signInProvider: string;
  authTimeSec: number;
  creationTimeMs: number;
  disabled: boolean;
  providerIds: string[];
  googleSub?: string | undefined;
  revokedTokens: Set<string>;
}

class FakeAuthAdapter implements AuthAdapter {
  private readonly accounts = new Map<string, FakeAuthAccount>();
  private readonly tokens = new Map<string, FakeAuthAccount>();
  private readonly googleTokens = new Map<string, string>();
  private currentNowMs: () => number;

  constructor(now: () => Date) {
    this.currentNowMs = () => now().getTime();
  }

  registerUser(input: {
    uid: string;
    token: string;
    signInProvider: 'anonymous' | 'google.com' | 'custom';
    googleSub?: string | undefined;
    providerIds?: string[] | undefined;
    authTimeSec?: number | undefined;
    creationTimeMs?: number | undefined;
  }): FakeAuthAccount {
    const existing = this.accounts.get(input.uid);
    const nowMs = this.currentNowMs();
    const account: FakeAuthAccount = existing ?? {
      uid: input.uid,
      signInProvider: input.signInProvider,
      authTimeSec: input.authTimeSec ?? Math.floor(nowMs / 1000),
      creationTimeMs: input.creationTimeMs ?? nowMs,
      disabled: false,
      providerIds: input.providerIds ?? (input.signInProvider === 'google.com' ? ['google.com'] : []),
      googleSub: input.googleSub,
      revokedTokens: new Set<string>(),
    };
    account.signInProvider = input.signInProvider;
    account.authTimeSec = input.authTimeSec ?? Math.floor(nowMs / 1000);
    if (input.googleSub !== undefined) {
      account.googleSub = input.googleSub;
    }
    if (input.providerIds !== undefined) {
      account.providerIds = input.providerIds;
    }
    this.accounts.set(input.uid, account);
    this.tokens.set(input.token, account);
    return account;
  }

  issueNewToken(uid: string, token: string, signInProvider: 'anonymous' | 'google.com', googleSub?: string) {
    const account = this.accounts.get(uid);
    if (!account) {
      throw new Error(`UNKNOWN_TEST_UID: ${uid}`);
    }
    account.signInProvider = signInProvider;
    account.authTimeSec = Math.floor(this.currentNowMs() / 1000);
    if (googleSub !== undefined) {
      account.googleSub = googleSub;
      if (!account.providerIds.includes('google.com')) {
        account.providerIds.push('google.com');
      }
    }
    this.tokens.set(token, account);
  }

  registerGoogleOAuthToken(googleIdToken: string, sub: string) {
    this.googleTokens.set(googleIdToken, sub);
  }

  async verifyIdToken(idToken: string): Promise<VerifiedAuthToken> {
    const account = this.tokens.get(idToken);
    if (!account) {
      throw new AppHttpError('INVALID_AUTH_TOKEN', 401, 'Invalid token');
    }
    if (account.signInProvider === 'custom') {
      throw new AppHttpError('CUSTOM_TOKEN_FORBIDDEN', 401, 'Custom token forbidden');
    }
    if (account.revokedTokens.has(idToken)) {
      throw new AppHttpError('AUTH_TOKEN_REVOKED', 401, 'Token revoked');
    }
    if (account.disabled) {
      throw new AppHttpError('ACCOUNT_DISABLED', 403, 'User disabled');
    }
    return {
      uid: account.uid,
      signInProvider: account.signInProvider,
      authTimeSec: account.authTimeSec,
      googleSub: account.googleSub,
      firebaseIdentities: account.googleSub ? { 'google.com': [account.googleSub] } : {},
    };
  }

  async verifyAppCheckToken(): Promise<void> {
    // bypassed in unit/API tests unless testing explicit failure
  }

  async verifyGoogleOAuthIdToken(
    googleIdToken: string,
    nowSec: number,
  ): Promise<VerifiedGoogleOAuthToken> {
    const sub = this.googleTokens.get(googleIdToken);
    if (!sub) {
      throw new AppHttpError('INVALID_GOOGLE_TOKEN', 401, 'Invalid Google token');
    }
    return {
      sub,
      emailVerified: true,
      issuedAtSec: nowSec - 10,
      expiresAtSec: nowSec + 3600,
    };
  }

  async getUserRecord(uid: string): Promise<AuthProviderUserRecord> {
    const account = this.accounts.get(uid);
    if (!account) {
      throw new Error(`USER_RECORD_NOT_FOUND: ${uid}`);
    }
    return {
      uid: account.uid,
      disabled: account.disabled,
      providerIds: [...account.providerIds],
      googleSub: account.googleSub,
      creationTimeMs: account.creationTimeMs,
    };
  }

  async revokeRefreshTokens(uid: string): Promise<void> {
    const account = this.accounts.get(uid);
    if (!account) {
      return;
    }
    for (const [token, mapped] of this.tokens.entries()) {
      if (mapped.uid === uid) {
        account.revokedTokens.add(token);
      }
    }
  }

  async disableUser(uid: string): Promise<void> {
    const account = this.accounts.get(uid);
    if (account) {
      account.disabled = true;
    }
  }

  async deleteUser(uid: string): Promise<void> {
    this.accounts.delete(uid);
    for (const [token, mapped] of this.tokens.entries()) {
      if (mapped.uid === uid) {
        this.tokens.delete(token);
      }
    }
  }
}

function validOnboardingBody(nickname = '순례자') {
  return createMeRequestSchema.parse({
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
  });
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

describe('P3 Account, Onboarding, D3+D2 Recovery, and Deletion Contracts', () => {
  it('enforces age >= 14, required consents, concurrent POST /v1/me idempotency, and blocks custom tokens', async () => {
    let clockMs = Date.parse('2026-12-08T05:00:00.000Z');
    const authAdapter = new FakeAuthAdapter(() => new Date(clockMs));
    const repo = new InMemoryAccountAndDeletionRepository();
    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: repo,
      deletionJobRepository: repo,
      now: () => new Date(clockMs),
    });

    authAdapter.registerUser({ uid: 'uid-anon-1', token: 'tok-anon-1', signInProvider: 'anonymous' });
    authAdapter.registerUser({ uid: 'uid-custom', token: 'tok-custom', signInProvider: 'custom' });

    // Custom token must ALWAYS be rejected with 401
    const customRes = await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-custom', 'Content-Type': 'application/json' },
      body: JSON.stringify(validOnboardingBody()),
    });
    expect(customRes.status).toBe(401);

    // Under-14 blocked
    const under14Res = await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-anon-1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...validOnboardingBody(), ageBand: 'UNDER_14_BLOCKED' }),
    });
    expect(under14Res.status).toBe(400);

    // Missing sensitiveFaithData consent blocked
    const missingConsent = await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-anon-1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ageBand: 'AGE_14_PLUS',
        nickname: '순례자',
        consent: {
          policyVersion: 'v1',
          noticeRef: 'ref1',
          items: { serviceTerms: true, privacyPolicy: true, sensitiveFaithData: false },
        },
      }),
    });
    expect(missingConsent.status).toBe(400);

    // Concurrent multi-tab POST /v1/me creates only 1 userId
    const [resA, resB] = await Promise.all([
      app.request('/v1/me', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-anon-1', 'Content-Type': 'application/json' },
        body: JSON.stringify(validOnboardingBody('순례자A')),
      }),
      app.request('/v1/me', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-anon-1', 'Content-Type': 'application/json' },
        body: JSON.stringify(validOnboardingBody('순례자B')),
      }),
    ]);

    expect([resA.status, resB.status].sort()).toEqual([200, 201]);
    const meA = meResponseSchema.parse(await resA.json());
    const meB = meResponseSchema.parse(await resB.json());
    expect(meA.user.id).toBe(meB.user.id);
    clockMs += 1000;
  });

  it('completes D3 recovery to new anonymous UID without custom token, preserves userId, and supports pepper rotation', async () => {
    let clockMs = Date.parse('2026-12-08T05:00:00.000Z');
    const authAdapter = new FakeAuthAdapter(() => new Date(clockMs));
    const repo = new InMemoryAccountAndDeletionRepository();
    const appV1 = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: repo,
      deletionJobRepository: repo,
      pepperKeyRing: { activeVersion: 'v1', keys: { v1: 'pepper-secret-version-1-testing' } },
      now: () => new Date(clockMs),
    });

    authAdapter.registerUser({ uid: 'U1', token: 'tok-U1', signInProvider: 'anonymous' });
    const createRes = await appV1.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-U1', 'Content-Type': 'application/json' },
      body: JSON.stringify(validOnboardingBody('기드온')),
    });
    const createdMe = meResponseSchema.parse(await createRes.json());

    // Issue recovery key under v1 pepper
    const keyRes = await appV1.request('/v1/me/recovery-key/rotate', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-U1' },
    });
    expect(keyRes.status).toBe(201);
    const issued = rotateRecoveryKeyResponseSchema.parse(await keyRes.json());
    expect(issued.pepperKeyVersion).toBe('v1');

    // Simulate pepper rotation to v2 while still keeping v1 in VERIFY_ONLY
    const appV2 = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: repo,
      deletionJobRepository: repo,
      pepperKeyRing: {
        activeVersion: 'v2',
        keys: {
          v1: 'pepper-secret-version-1-testing',
          v2: 'pepper-secret-version-2-testing',
        },
      },
      now: () => new Date(clockMs),
    });

    // Wrong recovery key returns non-leaking 400
    const verifierSecret = randomBytes(24).toString('hex');
    const wrongRedeem = await appV2.request('/v1/recovery/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recoveryKey: 'PLG-00000000-0000-0000-0000-0000-0000-0000-0000',
        proofChallenge: sha256(verifierSecret),
      }),
    });
    expect(wrongRedeem.status).toBe(400);

    // Valid redeem with v1 key on v2 server
    const redeemRes = await appV2.request('/v1/recovery/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recoveryKey: issued.recoveryKey,
        proofChallenge: sha256(verifierSecret),
      }),
    });
    expect(redeemRes.status).toBe(200);
    const redeem = recoveryRedeemResponseSchema.parse(await redeemRes.json());

    // Attempting complete with non-anonymous provider fails
    authAdapter.registerUser({
      uid: 'U-google-bad',
      token: 'tok-google-bad',
      signInProvider: 'google.com',
      googleSub: 'sub-bad',
      providerIds: ['google.com'],
    });
    const nonAnonComplete = await appV2.request('/v1/recovery/complete', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-google-bad', 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: redeem.sessionToken, proofVerifier: verifierSecret }),
    });
    expect(nonAnonComplete.status).toBe(401);

    // Complete recovery with fresh anonymous UID U2
    authAdapter.registerUser({ uid: 'U2', token: 'tok-U2', signInProvider: 'anonymous' });
    const completeRes = await appV2.request('/v1/recovery/complete', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-U2', 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: redeem.sessionToken, proofVerifier: verifierSecret }),
    });
    expect(completeRes.status).toBe(200);
    const completed = recoveryCompleteResponseSchema.parse(await completeRes.json());
    expect(completed.recovered).toBe(true);

    // Old U1 token must be revoked / rejected with 401
    const oldAccess = await appV2.request('/v1/me', {
      headers: { Authorization: 'Bearer tok-U1' },
    });
    expect(oldAccess.status).toBe(401);

    // New U2 accesses the exact same internal userId
    const newAccess = await appV2.request('/v1/me', {
      headers: { Authorization: 'Bearer tok-U2' },
    });
    expect(newAccess.status).toBe(200);
    const recoveredMe = meResponseSchema.parse(await newAccess.json());
    expect(recoveredMe.user.id).toBe(createdMe.user.id);
    expect(recoveredMe.security.recentSecurityEvents.some((e) => e.type === 'RECOVERED_TO_NEW_SIGN_IN')).toBe(
      true,
    );

    // Consumed recovery key cannot be redeemed again
    const replayRedeem = await appV2.request('/v1/recovery/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recoveryKey: issued.recoveryKey,
        proofChallenge: sha256(verifierSecret),
      }),
    });
    expect(replayRedeem.status).toBe(400);
    clockMs += 1000;
  });

  it('blocks R1/R2 unapproved Google identities, enforces Google owner reclaim priority, and blocks DELETING accounts', async () => {
    const clockMs = Date.parse('2026-12-08T05:00:00.000Z');
    const authAdapter = new FakeAuthAdapter(() => new Date(clockMs));
    const repo = new InMemoryAccountAndDeletionRepository();
    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: repo,
      deletionJobRepository: repo,
      now: () => new Date(clockMs),
    });

    // Victim sets up account and links+approves Google sub-victim
    authAdapter.registerUser({ uid: 'U-victim', token: 'tok-v-init', signInProvider: 'anonymous' });
    await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-v-init', 'Content-Type': 'application/json' },
      body: JSON.stringify(validOnboardingBody('바울')),
    });
    authAdapter.issueNewToken('U-victim', 'tok-v-google', 'google.com', 'sub-victim');
    authAdapter.registerGoogleOAuthToken('g-idtok-victim', 'sub-victim');

    const approveRes = await app.request('/v1/me/identity/approve', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-v-google', 'Content-Type': 'application/json' },
      body: JSON.stringify({ googleIdToken: 'g-idtok-victim' }),
    });
    expect(approveRes.status).toBe(200);

    // Rotate recovery key on victim account
    const rotRes = await app.request('/v1/me/recovery-key/rotate', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-v-google' },
    });
    const issued = rotateRecoveryKeyResponseSchema.parse(await rotRes.json());

    // R1/R2 simulation: attacker signs into U-victim with an unapproved Google sub
    authAdapter.issueNewToken('U-victim', 'tok-attacker-google', 'google.com', 'sub-attacker');
    const attackerAttempt = await app.request('/v1/me', {
      headers: { Authorization: 'Bearer tok-attacker-google' },
    });
    expect(attackerAttempt.status).toBe(401);

    // Simulate victim externally unlinking Google on Firebase side -> GET /v1/me logs REMOVED_OUTSIDE_APP
    authAdapter.registerUser({
      uid: 'U-victim',
      token: 'tok-v-anon-after-unlink',
      signInProvider: 'anonymous',
      providerIds: [],
      googleSub: undefined,
    });
    const afterUnlink = await app.request('/v1/me', {
      headers: { Authorization: 'Bearer tok-v-anon-after-unlink' },
    });
    expect(afterUnlink.status).toBe(200);
    const afterUnlinkMe = meResponseSchema.parse(await afterUnlink.json());
    expect(
      afterUnlinkMe.security.recentSecurityEvents.some((e) => e.type === 'REMOVED_OUTSIDE_APP'),
    ).toBe(true);

    // Now test Google Owner Priority conflict:
    // Suppose leaked recovery key moves account to U-thief
    const verifier = randomBytes(24).toString('hex');
    const redeemRes = await app.request('/v1/recovery/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recoveryKey: issued.recoveryKey, proofChallenge: sha256(verifier) }),
    });
    const redeem = recoveryRedeemResponseSchema.parse(await redeemRes.json());

    authAdapter.registerUser({ uid: 'U-thief', token: 'tok-thief', signInProvider: 'anonymous' });
    await app.request('/v1/recovery/complete', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-thief', 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: redeem.sessionToken, proofVerifier: verifier }),
    });

    // Approved Google owner signs back into U-victim -> automatically reclaims account & revokes U-thief
    authAdapter.issueNewToken('U-victim', 'tok-v-reclaim', 'google.com', 'sub-victim');
    const reclaimRes = await app.request('/v1/me', {
      headers: { Authorization: 'Bearer tok-v-reclaim' },
    });
    expect(reclaimRes.status).toBe(200);
    const reclaimedMe = meResponseSchema.parse(await reclaimRes.json());
    expect(
      reclaimedMe.security.recentSecurityEvents.some(
        (e) => e.type === 'RECOVERED_BY_APPROVED_GOOGLE',
      ),
    ).toBe(true);

    // Thief session must now be revoked (401)
    const thiefRetry = await app.request('/v1/me', {
      headers: { Authorization: 'Bearer tok-thief' },
    });
    expect(thiefRetry.status).toBe(401);

    // Deletion request moves user to DELETING and revokes/blocks subsequent calls
    const delRes = await app.request('/v1/me/deletion-requests', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-v-reclaim' },
    });
    expect(delRes.status).toBe(202);
    const delBody = deletionRequestResponseSchema.parse(await delRes.json());
    expect(delBody.job.status).toBe('LOCKED_DELETING');

    const postDelMe = await app.request('/v1/me', {
      headers: { Authorization: 'Bearer tok-v-reclaim' },
    });
    expect([401, 403]).toContain(postDelMe.status);
    const deletedUser = await repo.getUserById(reclaimedMe.user.id);
    expect(deletedUser?.status).toBe('DELETING');
  });
});
