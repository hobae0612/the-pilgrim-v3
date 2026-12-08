import { createHash, randomBytes } from 'node:crypto';
import {
  deletionRequestResponseSchema,
  meResponseSchema,
  recoveryCompleteResponseSchema,
  recoveryRedeemResponseSchema,
  rotateRecoveryKeyResponseSchema,
} from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';
import {
  FirebaseAdminAuthAdapter,
  FirestoreAccountAndDeletionRepository,
  createApp,
} from '../../apps/api/src/app.ts';
import {
  createEmulatorCustomToken,
  readEmulatorAuthUserMeta,
  readFirestoreDocument,
} from '../../apps/api/src/testing/emulator-helpers.ts';

const PROJECT_ID = process.env['FIREBASE_PROJECT_ID'] ?? 'demo-the-pilgrim';
const AUTH_EMULATOR = process.env['FIREBASE_AUTH_EMULATOR_HOST'];
const FIRESTORE_EMULATOR = process.env['FIRESTORE_EMULATOR_HOST'];
const HAS_EMULATORS = Boolean(AUTH_EMULATOR && FIRESTORE_EMULATOR);

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

async function signUpAnonymousInEmulator(): Promise<{
  uid: string;
  idToken: string;
  refreshToken: string;
}> {
  const res = await fetch(
    `http://${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returnSecureToken: true }),
    },
  );
  if (!res.ok) {
    throw new Error(`EMULATOR_ANON_SIGNUP_FAILED: ${res.status} ${await res.text()}`);
  }
    const json = (await res.json()) as {
    localId: string;
    idToken: string;
    refreshToken: string;
  };
  return { uid: json.localId, idToken: json.idToken, refreshToken: json.refreshToken };
}

async function linkOrSignInGoogleInEmulator(input: {
  sub: string;
  email: string;
  idToken?: string | undefined;
}): Promise<{ uid: string; idToken: string; refreshToken: string }> {
  const idpPayload = JSON.stringify({
    sub: input.sub,
    email: input.email,
    email_verified: true,
  });

  const body: Record<string, unknown> = {
    postBody: `id_token=${encodeURIComponent(idpPayload)}&providerId=google.com`,
    requestUri: 'http://localhost',
    returnIdpCredential: true,
    returnSecureToken: true,
  };
  if (input.idToken) {
    body['idToken'] = input.idToken;
  }

  const res = await fetch(
    `http://${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    throw new Error(`EMULATOR_GOOGLE_SIGNIN_FAILED: ${res.status} ${await res.text()}`);
  }
  const json = (await res.json()) as {
    localId: string;
    idToken: string;
    refreshToken: string;
  };
  return { uid: json.localId, idToken: json.idToken, refreshToken: json.refreshToken };
}

function makeOnboardingPayload(nickname = '에뮬레이터순례자') {
  return {
    ageBand: 'AGE_14_PLUS' as const,
    nickname,
    locale: 'ko-KR',
    timezone: 'Asia/Seoul',
    consent: {
      policyVersion: '2026-12-08-v1',
      noticeRef: 'docs/policies/privacy-v1',
      items: {
        serviceTerms: true as const,
        privacyPolicy: true as const,
        sensitiveFaithData: true as const,
        churchRankingOptIn: false,
      },
    },
  };
}

describe.runIf(HAS_EMULATORS)('P3 Firebase Auth & Firestore Emulator integration tests', () => {
  it('enforces Firestore deny-all Rules for direct client REST access', async () => {
    const anon = await signUpAnonymousInEmulator();
    const res = await fetch(
      `http://${FIRESTORE_EMULATOR}/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/any-user`,
      {
        headers: { Authorization: `Bearer ${anon.idToken}` },
      },
    );
    expect(res.status).toBe(403);
  });

  it('rejects custom provider tokens from Auth Emulator', async () => {
    const customJwt = await createEmulatorCustomToken('emu-custom-user');

    const exchangeRes = await fetch(
      `http://${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: customJwt, returnSecureToken: true }),
      },
    );
    expect(exchangeRes.status).toBe(200);
    const { idToken } = (await exchangeRes.json()) as { idToken: string };

    const app = createApp({ environment: 'test' });
    const apiRes = await app.request('/v1/me', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(makeOnboardingPayload()),
    });
    expect(apiRes.status).toBe(401);
  });

  it('runs full D3 recovery, D2 Google approval & reclaim, and deletion enqueue against real Auth/Firestore Emulators', async () => {
    const googleTokenMap = new Map<string, string>([
      ['emu-google-idtok-owner', 'emu-google-sub-owner-1'],
    ]);

    const authAdapter = new FirebaseAdminAuthAdapter({
      environment: 'test',
      enforceAppCheck: false,
      googleOAuthVerifier: async (googleIdToken, nowSec) => {
        const sub = googleTokenMap.get(googleIdToken);
        if (!sub) {
          throw new Error('INVALID_EMULATOR_GOOGLE_TOKEN');
        }
        return {
          sub,
          emailVerified: true,
          issuedAtSec: nowSec - 5,
          expiresAtSec: nowSec + 3600,
        };
      },
    });
    const repo = new FirestoreAccountAndDeletionRepository({
      environment: 'test',
    });
    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: repo,
      deletionJobRepository: repo,
    });

    // 1. Real anonymous Auth Emulator user U1 + concurrent POST /v1/me
    const u1 = await signUpAnonymousInEmulator();
    const [tab1, tab2] = await Promise.all([
      app.request('/v1/me', {
        method: 'POST',
        headers: { Authorization: `Bearer ${u1.idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(makeOnboardingPayload('에뮬순례자1')),
      }),
      app.request('/v1/me', {
        method: 'POST',
        headers: { Authorization: `Bearer ${u1.idToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(makeOnboardingPayload('에뮬순례자2')),
      }),
    ]);

    expect([tab1.status, tab2.status].sort()).toEqual([200, 201]);
    const me1 = meResponseSchema.parse(await tab1.json());
    const me2 = meResponseSchema.parse(await tab2.json());
    expect(me1.user.id).toBe(me2.user.id);

    // 2. Link real Google IdP onto U1 in Auth Emulator & approve D2 on server
    const u1Google = await linkOrSignInGoogleInEmulator({
      sub: 'emu-google-sub-owner-1',
      email: 'owner-emu@example.com',
      idToken: u1.idToken,
    });
    expect(u1Google.uid).toBe(u1.uid);

    const approveRes = await app.request('/v1/me/identity/approve', {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1Google.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ googleIdToken: 'emu-google-idtok-owner' }),
    });
    expect(approveRes.status).toBe(200);

    // 3. Issue recovery key, redeem, and D3-rebind onto brand-new anonymous U2
    const keyRes = await app.request('/v1/me/recovery-key/rotate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1Google.idToken}` },
    });
    expect(keyRes.status).toBe(201);
    const keyIssued = rotateRecoveryKeyResponseSchema.parse(await keyRes.json());

    const verifierSecret = randomBytes(24).toString('hex');
    const redeemRes = await app.request('/v1/recovery/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recoveryKey: keyIssued.recoveryKey,
        proofChallenge: sha256(verifierSecret),
      }),
    });
    expect(redeemRes.status).toBe(200);
    const redeemed = recoveryRedeemResponseSchema.parse(await redeemRes.json());

    const u2 = await signUpAnonymousInEmulator();
    const completeRes = await app.request('/v1/recovery/complete', {
      method: 'POST',
      headers: { Authorization: `Bearer ${u2.idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: redeemed.sessionToken,
        proofVerifier: verifierSecret,
      }),
    });
    expect(completeRes.status).toBe(200);
    expect(recoveryCompleteResponseSchema.parse(await completeRes.json()).recovered).toBe(true);

    // Verify U1 tokensValidAfterTime was updated in Auth Emulator and U1 cannot call /v1/me (401)
    const u1MetaAfterD3 = await readEmulatorAuthUserMeta(u1.uid);
    expect(u1MetaAfterD3.tokensValidAfterTime).toBeTruthy();

    const u1Blocked = await app.request('/v1/me', {
      headers: { Authorization: `Bearer ${u1.idToken}` },
    });
    expect(u1Blocked.status).toBe(401);

    // Verify U2 sees exact same userId
    const u2MeRes = await app.request('/v1/me', {
      headers: { Authorization: `Bearer ${u2.idToken}` },
    });
    expect(u2MeRes.status).toBe(200);
    expect(meResponseSchema.parse(await u2MeRes.json()).user.id).toBe(me1.user.id);

    // 4. Approved Google owner signs back in -> reclaims U1 & revokes U2
    const ownerSignIn = await linkOrSignInGoogleInEmulator({
      sub: 'emu-google-sub-owner-1',
      email: 'owner-emu@example.com',
    });
    expect(ownerSignIn.uid).toBe(u1.uid);

    const reclaimMeRes = await app.request('/v1/me', {
      headers: { Authorization: `Bearer ${ownerSignIn.idToken}` },
    });
    expect(reclaimMeRes.status).toBe(200);
    const reclaimedMe = meResponseSchema.parse(await reclaimMeRes.json());
    expect(reclaimedMe.user.id).toBe(me1.user.id);
    expect(
      reclaimedMe.security.recentSecurityEvents.some(
        (ev) => ev.type === 'RECOVERED_BY_APPROVED_GOOGLE',
      ),
    ).toBe(true);

    // U2 must now have tokensValidAfterTime updated and be rejected by /v1/me (401)
    const u2MetaAfterReclaim = await readEmulatorAuthUserMeta(u2.uid);
    expect(u2MetaAfterReclaim.tokensValidAfterTime).toBeTruthy();

    const u2Blocked = await app.request('/v1/me', {
      headers: { Authorization: `Bearer ${u2.idToken}` },
    });
    expect(u2Blocked.status).toBe(401);

    // 5. Enqueue deletion & verify Firestore state + Auth disabled + API lock
    const delRes = await app.request('/v1/me/deletion-requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerSignIn.idToken}` },
    });
    expect(delRes.status).toBe(202);
    const delBody = deletionRequestResponseSchema.parse(await delRes.json());
    expect(delBody.job.status).toBe('LOCKED_DELETING');

    const userDoc = await readFirestoreDocument('users', me1.user.id);
    expect(userDoc?.['status']).toBe('DELETING');

    const ownerMetaAfterDel = await readEmulatorAuthUserMeta(ownerSignIn.uid);
    expect(ownerMetaAfterDel.disabled).toBe(true);
    expect(ownerMetaAfterDel.tokensValidAfterTime).toBeTruthy();

    const postDelApi = await app.request('/v1/me', {
      headers: { Authorization: `Bearer ${ownerSignIn.idToken}` },
    });
    expect([401, 403]).toContain(postDelApi.status);
  });
});
