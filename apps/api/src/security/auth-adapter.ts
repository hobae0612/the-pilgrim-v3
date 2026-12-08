import { createPublicKey, createVerify } from 'node:crypto';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { AppHttpError } from '../errors.ts';

export interface VerifiedAuthToken {
  uid: string;
  signInProvider: string;
  authTimeSec: number;
  email?: string | undefined;
  mfaSecondFactor?: string | undefined;
  isAdminClaim?: boolean | undefined;
  googleSub?: string | undefined;
  firebaseIdentities: Record<string, readonly string[]>;
}

export interface AuthProviderUserRecord {
  uid: string;
  disabled: boolean;
  providerIds: string[];
  googleSub?: string | undefined;
  creationTimeMs: number;
}

export interface VerifiedGoogleOAuthToken {
  sub: string;
  emailVerified?: boolean | undefined;
  issuedAtSec: number;
  expiresAtSec: number;
}

export type GoogleOAuthVerifier = (
  googleIdToken: string,
  nowSec: number,
) => Promise<VerifiedGoogleOAuthToken>;

export interface AuthAdapter {
  verifyIdToken(idToken: string, checkRevoked?: boolean): Promise<VerifiedAuthToken>;
  verifyAppCheckToken(appCheckToken: string | undefined): Promise<void>;
  verifyGoogleOAuthIdToken(googleIdToken: string, nowSec: number): Promise<VerifiedGoogleOAuthToken>;
  getUserRecord(uid: string): Promise<AuthProviderUserRecord>;
  revokeRefreshTokens(uid: string): Promise<void>;
  disableUser(uid: string): Promise<void>;
  deleteUser(uid: string): Promise<void>;
}

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const MAX_GOOGLE_TOKEN_AGE_SEC = 600;

interface GoogleJwk {
  kid: string;
  kty: string;
  alg?: string | undefined;
  use?: string | undefined;
  n: string;
  e: string;
}

let cachedGoogleJwks: { keys: GoogleJwk[]; expiresAtMs: number } | null = null;

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replaceAll('-', '+').replaceAll('_', '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const raw = Buffer.from(`${padded}${'='.repeat(padLen)}`, 'base64').toString('utf8');
  return JSON.parse(raw) as T;
}

async function fetchGoogleJwks(): Promise<GoogleJwk[]> {
  if (cachedGoogleJwks && Date.now() < cachedGoogleJwks.expiresAtMs) {
    return cachedGoogleJwks.keys;
  }
  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new AppHttpError(
      'GOOGLE_CERTS_UNAVAILABLE',
      503,
      'Google 인증 공개키를 불러오지 못했습니다.',
      { retryable: true },
    );
  }
  const body = (await response.json()) as { keys?: GoogleJwk[] };
  const keys = body.keys ?? [];
  cachedGoogleJwks = { keys, expiresAtMs: Date.now() + 5 * 60_000 };
  return keys;
}

export async function verifyGoogleOAuthIdTokenLive(
  googleIdToken: string,
  nowSec: number,
): Promise<VerifiedGoogleOAuthToken> {
  const parts = googleIdToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new AppHttpError('INVALID_GOOGLE_TOKEN', 401, '유효하지 않은 Google OAuth 토큰 형식입니다.');
  }

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
  const payload = decodeBase64UrlJson<{
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email_verified?: boolean;
  }>(parts[1]);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new AppHttpError('INVALID_GOOGLE_TOKEN', 401, '지원하지 않는 Google 토큰 서명 알고리즘입니다.');
  }

  const jwks = await fetchGoogleJwks();
  const jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new AppHttpError('INVALID_GOOGLE_TOKEN', 401, '일치하는 Google 공개키를 찾을 수 없습니다.');
  }

  const publicKey = createPublicKey({
    key: {
      kty: jwk.kty,
      n: jwk.n,
      e: jwk.e,
    },
    format: 'jwk',
  });

  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();

  const sigBuf = Buffer.from(parts[2].replaceAll('-', '+').replaceAll('_', '/'), 'base64');
  if (!verifier.verify(publicKey, sigBuf)) {
    throw new AppHttpError('INVALID_GOOGLE_TOKEN', 401, 'Google OAuth 토큰 서명 검증에 실패했습니다.');
  }

  const validIss =
    payload.iss === 'https://accounts.google.com' || payload.iss === 'accounts.google.com';
  const expectedAud = process.env['GOOGLE_OAUTH_CLIENT_ID'];
  const validAud = expectedAud ? payload.aud === expectedAud : Boolean(payload.aud);

  if (
    !validIss ||
    !validAud ||
    !payload.sub ||
    typeof payload.exp !== 'number' ||
    typeof payload.iat !== 'number' ||
    payload.exp <= nowSec ||
    nowSec - payload.iat > MAX_GOOGLE_TOKEN_AGE_SEC
  ) {
    throw new AppHttpError('INVALID_GOOGLE_TOKEN', 401, 'Google OAuth 토큰 클레임이 유효하지 않거나 만료되었습니다.');
  }

  return {
    sub: payload.sub,
    emailVerified: payload.email_verified,
    issuedAtSec: payload.iat,
    expiresAtSec: payload.exp,
  };
}

export function getOrInitFirebaseAdminApp(environment: string): App {
  const projectId = process.env['FIREBASE_PROJECT_ID'] ?? 'demo-the-pilgrim';
  if (environment !== 'production' && projectId === 'the-pilgrim-prod') {
    throw new Error('FORBIDDEN_PROD_PROJECT_IN_NON_PROD');
  }

  const existing = getApps()[0];
  if (existing) {
    return existing;
  }

  return initializeApp({ projectId });
}

function mapDecodedToken(decoded: DecodedIdToken): VerifiedAuthToken {
  const signInProvider = decoded.firebase.sign_in_provider;
  if (signInProvider === 'custom') {
    throw new AppHttpError(
      'CUSTOM_TOKEN_FORBIDDEN',
      401,
      'Custom Token 인증은 보안 정책상 허용되지 않습니다.',
    );
  }

  const rawIdentities = decoded.firebase.identities as Record<string, unknown>;
  const normalizedIdentities: Record<string, readonly string[]> = {};
  for (const [provider, values] of Object.entries(rawIdentities)) {
    if (Array.isArray(values)) {
      normalizedIdentities[provider] = values.filter((v): v is string => typeof v === 'string');
    }
  }

  const googleSub = normalizedIdentities['google.com']?.[0];
  const rawFirebase = decoded.firebase as unknown as Record<string, unknown>;
  const secondFactor =
    typeof rawFirebase['sign_in_second_factor'] === 'string'
      ? rawFirebase['sign_in_second_factor']
      : undefined;
  const rawClaims = decoded as unknown as Record<string, unknown>;
  const isAdminClaim = rawClaims['admin'] === true || rawClaims['role'] === 'ADMIN';

  return {
    uid: decoded.uid,
    signInProvider,
    authTimeSec: decoded.auth_time,
    ...(typeof decoded.email === 'string' ? { email: decoded.email } : {}),
    ...(secondFactor ? { mfaSecondFactor: secondFactor } : {}),
    ...(isAdminClaim ? { isAdminClaim: true } : {}),
    googleSub,
    firebaseIdentities: normalizedIdentities,
  };
}

export interface FirebaseAdminAuthAdapterOptions {
  environment: string;
  enforceAppCheck?: boolean | undefined;
  googleOAuthVerifier?: GoogleOAuthVerifier | undefined;
}

export class FirebaseAdminAuthAdapter implements AuthAdapter {
  private readonly app: App;
  private readonly enforceAppCheck: boolean;
  private readonly googleVerifier: GoogleOAuthVerifier;

  constructor(options: FirebaseAdminAuthAdapterOptions) {
    this.app = getOrInitFirebaseAdminApp(options.environment);
    this.enforceAppCheck =
      options.enforceAppCheck ??
      (options.environment === 'production' || process.env['PILGRIM_ENFORCE_APP_CHECK'] === 'true');
    this.googleVerifier = options.googleOAuthVerifier ?? verifyGoogleOAuthIdTokenLive;
  }

  async verifyIdToken(idToken: string, checkRevoked = true): Promise<VerifiedAuthToken> {
    try {
      const decoded = await getAuth(this.app).verifyIdToken(idToken, checkRevoked);
      return mapDecodedToken(decoded);
    } catch (error) {
      if (error instanceof AppHttpError) {
        throw error;
      }
      const code = (error as { code?: unknown }).code;
      if (code === 'auth/id-token-revoked') {
        throw new AppHttpError(
          'AUTH_TOKEN_REVOKED',
          401,
          '만료되었거나 철회된 인증 세션입니다. 다시 로그인해 주세요.',
        );
      }
      if (code === 'auth/user-disabled') {
        throw new AppHttpError('ACCOUNT_DISABLED', 403, '비활성화 또는 삭제 중인 계정입니다.');
      }
      throw new AppHttpError('INVALID_AUTH_TOKEN', 401, '유효한 Firebase 인증 토큰이 필요합니다.');
    }
  }

  async verifyAppCheckToken(appCheckToken: string | undefined): Promise<void> {
    if (!this.enforceAppCheck) {
      return;
    }
    if (!appCheckToken) {
      throw new AppHttpError('APP_CHECK_REQUIRED', 401, 'App Check 검증 토큰이 필요합니다.');
    }
    try {
      await getAppCheck(this.app).verifyToken(appCheckToken);
    } catch {
      throw new AppHttpError('APP_CHECK_INVALID', 401, '유효하지 않은 App Check 토큰입니다.');
    }
  }

  verifyGoogleOAuthIdToken(
    googleIdToken: string,
    nowSec: number,
  ): Promise<VerifiedGoogleOAuthToken> {
    return this.googleVerifier(googleIdToken, nowSec);
  }

  async getUserRecord(uid: string): Promise<AuthProviderUserRecord> {
    const userRecord = await getAuth(this.app).getUser(uid);
    const providerIds = userRecord.providerData.map((p) => p.providerId);
    const googleInfo = userRecord.providerData.find((p) => p.providerId === 'google.com');
    const creationTimeMs = userRecord.metadata.creationTime
      ? Date.parse(userRecord.metadata.creationTime)
      : Date.now();

    return {
      uid: userRecord.uid,
      disabled: userRecord.disabled,
      providerIds,
      googleSub: googleInfo?.uid,
      creationTimeMs,
    };
  }

  async revokeRefreshTokens(uid: string): Promise<void> {
    await getAuth(this.app).revokeRefreshTokens(uid);
  }

  async disableUser(uid: string): Promise<void> {
    await getAuth(this.app).updateUser(uid, { disabled: true });
  }

  async deleteUser(uid: string): Promise<void> {
    try {
      await getAuth(this.app).deleteUser(uid);
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (code === 'auth/user-not-found') {
        return;
      }
      throw error;
    }
  }
}
