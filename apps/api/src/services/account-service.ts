import { randomBytes } from 'node:crypto';
import type {
  AccountRepository,
  AccountSecurityProfile,
  ApproveIdentityResponse,
  ConsentSnapshot,
  CreateMeRequest,
  DeletionJobRepository,
  DeletionRequestResponse,
  DeletionStatusResponse,
  MeResponseDto,
  RecoveryCompleteRequest,
  RecoveryCompleteResponse,
  RecoveryRedeemRequest,
  RecoveryRedeemResponse,
  RotateRecoveryKeyResponse,
  UserDto,
} from '@pilgrim/types';
import { AppHttpError } from '../errors.ts';
import type { AuthAdapter, VerifiedAuthToken } from '../security/auth-adapter.ts';
import {
  type PepperKeyRing,
  computeRecoveryHmac,
  generateRecoveryKey,
  parseRecoveryKey,
  sha256Hex,
  verifyRecoveryHmac,
} from '../security/recovery-crypto.ts';

const RECENT_AUTH_WINDOW_SEC = 600;
const RECOVERY_SESSION_TTL_MS = 10 * 60_000;
const RECOVERY_RATE_LIMIT_MAX = 10;
const RECOVERY_RATE_LIMIT_WINDOW_MS = 15 * 60_000;
const REVOKED_KEY_TTL_MS = 30 * 86_400_000;

export interface AccountServiceOptions {
  authAdapter: AuthAdapter;
  accountRepo: AccountRepository;
  deletionRepo: DeletionJobRepository;
  pepperKeyRing: PepperKeyRing;
  now?: (() => Date) | undefined;
}

export class AccountService {
  private readonly authAdapter: AuthAdapter;
  private readonly accountRepo: AccountRepository;
  private readonly deletionRepo: DeletionJobRepository;
  private readonly pepperKeyRing: PepperKeyRing;
  private readonly now: () => Date;

  constructor(options: AccountServiceOptions) {
    this.authAdapter = options.authAdapter;
    this.accountRepo = options.accountRepo;
    this.deletionRepo = options.deletionRepo;
    this.pepperKeyRing = options.pepperKeyRing;
    this.now = options.now ?? (() => new Date());
  }

  private assertRecentAuth(verifiedAuth: VerifiedAuthToken, nowSec: number): void {
    if (nowSec - verifiedAuth.authTimeSec > RECENT_AUTH_WINDOW_SEC) {
      throw new AppHttpError(
        'RECENT_AUTH_REQUIRED',
        401,
        '보안 작업을 위해 최근 10분 이내 재인증이 필요합니다.',
      );
    }
  }

  async createOrGetAccount(
    verifiedAuth: VerifiedAuthToken,
    payload: CreateMeRequest,
  ): Promise<{ created: boolean; body: MeResponseDto }> {
    const nowDate = this.now();
    const nowIso = nowDate.toISOString();

    const consents: ConsentSnapshot = {
      policyVersion: payload.consent.policyVersion,
      noticeRef: payload.consent.noticeRef,
      grantedAt: nowIso,
      items: {
        serviceTerms: payload.consent.items.serviceTerms,
        privacyPolicy: payload.consent.items.privacyPolicy,
        sensitiveFaithData: payload.consent.items.sensitiveFaithData,
        churchRankingOptIn: payload.consent.items.churchRankingOptIn,
      },
    };

    const existingIdentity = await this.accountRepo.getIdentityByFirebaseUid(verifiedAuth.uid);
    if (existingIdentity) {
      const resolved = await this.resolveAuthenticatedAccount(verifiedAuth);
      return {
        created: false,
        body: {
          user: resolved.user,
          security: this.toMeSecuritySummary(resolved.security),
        },
      };
    }

    const result = await this.accountRepo.resolveOrCreateByFirebaseUid({
      firebaseUid: verifiedAuth.uid,
      provider: verifiedAuth.signInProvider,
      ageBand: payload.ageBand,
      nickname: payload.nickname,
      locale: payload.locale,
      timezone: payload.timezone,
      consents,
      nowIso,
    });

    const security = await this.accountRepo.getSecurityProfile(result.userId);
    return {
      created: result.created,
      body: {
        user: result.user,
        security: this.toMeSecuritySummary(security),
      },
    };
  }

  private toMeSecuritySummary(profile: AccountSecurityProfile): MeResponseDto['security'] {
    return {
      approvedIdentities: profile.approvedIdentities,
      hasActiveRecoveryKey: profile.activeRecoveryKeyId !== null,
      activePepperKeyVersion: profile.activePepperKeyVersion,
      recentSecurityEvents: profile.recentSecurityEvents,
    };
  }

  async resolveAuthenticatedAccount(
    verifiedAuth: VerifiedAuthToken,
    options?: {
      checkExternalRemoval?: boolean | undefined;
      allowInitialIdentityApproval?: boolean | undefined;
    },
  ): Promise<{ user: UserDto; security: AccountSecurityProfile }> {
    const nowDate = this.now();
    const nowIso = nowDate.toISOString();
    const identity = await this.accountRepo.getIdentityByFirebaseUid(verifiedAuth.uid);

    if (!identity) {
      throw new AppHttpError('ACCOUNT_NOT_FOUND', 404, '온보딩을 완료한 계정을 찾을 수 없습니다.');
    }

    let resolvedUserId = identity.userId;

    if (identity.status === 'MOVED') {
      if (verifiedAuth.signInProvider === 'google.com' && verifiedAuth.googleSub) {
        const reclaimed = await this.accountRepo.reclaimByApprovedGoogle({
          firebaseUid: verifiedAuth.uid,
          googleSub: verifiedAuth.googleSub,
          nowIso,
        });
        if (reclaimed) {
          resolvedUserId = reclaimed.userId;
          for (const revokedUid of reclaimed.revokedUids) {
            await this.authAdapter.revokeRefreshTokens(revokedUid);
          }
        } else {
          throw new AppHttpError('IDENTITY_MOVED', 401, '다른 인증 세션으로 이전된 계정입니다.');
        }
      } else {
        throw new AppHttpError('IDENTITY_MOVED', 401, '다른 인증 세션으로 이전된 계정입니다.');
      }
    } else if (identity.status === 'DELETING') {
      throw new AppHttpError('ACCOUNT_DELETING', 403, '탈퇴 처리 중인 계정입니다.');
    }

    const user = await this.accountRepo.getUserById(resolvedUserId);
    if (!user) {
      throw new AppHttpError('ACCOUNT_NOT_FOUND', 404, '사용자 계정을 찾을 수 없습니다.');
    }
    if (user.status === 'DELETING') {
      throw new AppHttpError('ACCOUNT_DELETING', 403, '탈퇴 처리 중인 계정입니다.');
    }
    if (user.status === 'LOCKED') {
      throw new AppHttpError('ACCOUNT_LOCKED', 403, '보호 잠금 상태의 계정입니다.');
    }

    let security = await this.accountRepo.getSecurityProfile(user.id);
    const activeApprovedGoogle = security.approvedIdentities.filter(
      (entry) => entry.providerId === 'google.com' && entry.status === 'ACTIVE',
    );
    const isApprovedGoogleSub = (sub: string) =>
      activeApprovedGoogle.some((entry) => entry.providerUid === sub);

    if (verifiedAuth.signInProvider === 'google.com') {
      const canBypassInitialApproval =
        Boolean(options?.allowInitialIdentityApproval) && activeApprovedGoogle.length === 0;
      if (
        !canBypassInitialApproval &&
        (!verifiedAuth.googleSub || !isApprovedGoogleSub(verifiedAuth.googleSub))
      ) {
        await this.accountRepo.recordSecurityEvent(user.id, {
          type: 'UNAPPROVED_IDENTITY_SEEN',
          occurredAt: nowIso,
          expiresAt: new Date(nowDate.getTime() + 90 * 86_400_000).toISOString(),
          detail: 'google.com',
        });
        throw new AppHttpError(
          'IDENTITY_NOT_APPROVED',
          401,
          '서버에서 승인되지 않은 Google 계정 로그인입니다.',
        );
      }
    } else if (verifiedAuth.googleSub && !isApprovedGoogleSub(verifiedAuth.googleSub)) {
      await this.accountRepo.recordSecurityEvent(user.id, {
        type: 'UNAPPROVED_IDENTITY_SEEN',
        occurredAt: nowIso,
        expiresAt: new Date(nowDate.getTime() + 90 * 86_400_000).toISOString(),
        detail: 'linked-unapproved-google',
      });
      security = await this.accountRepo.getSecurityProfile(user.id);
    }

    if (options?.checkExternalRemoval && activeApprovedGoogle.length > 0) {
      const authRecord = await this.authAdapter.getUserRecord(verifiedAuth.uid);
      const stillLinkedApproved =
        authRecord.providerIds.includes('google.com') &&
        Boolean(authRecord.googleSub) &&
        isApprovedGoogleSub(authRecord.googleSub ?? '');

      if (!stillLinkedApproved) {
        const latestApprovedAt = activeApprovedGoogle.reduce(
          (max, entry) => (entry.approvedAt > max ? entry.approvedAt : max),
          '',
        );
        const alreadyRecorded = security.recentSecurityEvents.some(
          (ev) => ev.type === 'REMOVED_OUTSIDE_APP' && ev.occurredAt >= latestApprovedAt,
        );
        if (!alreadyRecorded) {
          await this.accountRepo.recordSecurityEvent(user.id, {
            type: 'REMOVED_OUTSIDE_APP',
            occurredAt: nowIso,
            expiresAt: new Date(nowDate.getTime() + 90 * 86_400_000).toISOString(),
            detail: 'google.com',
          });
          security = await this.accountRepo.getSecurityProfile(user.id);
        }
      }
    }

    return { user, security };
  }

  async getMe(verifiedAuth: VerifiedAuthToken): Promise<MeResponseDto> {
    const resolved = await this.resolveAuthenticatedAccount(verifiedAuth, {
      checkExternalRemoval: true,
    });
    return {
      user: resolved.user,
      security: this.toMeSecuritySummary(resolved.security),
    };
  }

  async approveGoogleIdentity(
    verifiedAuth: VerifiedAuthToken,
    googleIdToken: string,
  ): Promise<ApproveIdentityResponse> {
    const nowDate = this.now();
    const nowSec = Math.floor(nowDate.getTime() / 1000);
    const nowIso = nowDate.toISOString();

    this.assertRecentAuth(verifiedAuth, nowSec);
    const resolved = await this.resolveAuthenticatedAccount(verifiedAuth, {
      allowInitialIdentityApproval: true,
    });

    const verifiedGoogle = await this.authAdapter.verifyGoogleOAuthIdToken(googleIdToken, nowSec);
    const authUser = await this.authAdapter.getUserRecord(verifiedAuth.uid);

    if (!authUser.providerIds.includes('google.com') || authUser.googleSub !== verifiedGoogle.sub) {
      throw new AppHttpError(
        'GOOGLE_LINK_MISMATCH',
        401,
        '현재 Firebase 세션에 연결된 Google 계정과 승인 토큰이 일치하지 않습니다.',
      );
    }

    const approved = await this.accountRepo.approveIdentityD2({
      userId: resolved.user.id,
      providerId: 'google.com',
      providerUid: verifiedGoogle.sub,
      via: 'LINK',
      nowIso,
    });

    return {
      approved: true,
      providerId: 'google.com',
      providerUid: approved.providerUid,
      approvedAt: approved.approvedAt,
    };
  }

  async rotateRecoveryKey(verifiedAuth: VerifiedAuthToken): Promise<RotateRecoveryKeyResponse> {
    const nowDate = this.now();
    const nowSec = Math.floor(nowDate.getTime() / 1000);
    const nowIso = nowDate.toISOString();
    const revokedTtlIso = new Date(nowDate.getTime() + REVOKED_KEY_TTL_MS).toISOString();

    this.assertRecentAuth(verifiedAuth, nowSec);
    const resolved = await this.resolveAuthenticatedAccount(verifiedAuth, {
      allowInitialIdentityApproval: true,
    });

    const activeVersion = this.pepperKeyRing.activeVersion;
    const pepperSecret = this.pepperKeyRing.keys[activeVersion];
    if (!pepperSecret) {
      throw new AppHttpError('PEPPER_CONFIG_ERROR', 500, '복구키 서명 키 구성을 찾을 수 없습니다.');
    }

    const generated = generateRecoveryKey();
    const hmacDigest = computeRecoveryHmac(generated.keyId, generated.secret, pepperSecret);

    await this.accountRepo.rotateRecoveryKey({
      userId: resolved.user.id,
      keyId: generated.keyId,
      hmacDigest,
      pepperKeyVersion: activeVersion,
      nowIso,
      revokedTtlIso,
    });

    return {
      recoveryKey: generated.formattedKey,
      keyId: generated.keyId,
      pepperKeyVersion: activeVersion,
      issuedAt: nowIso,
    };
  }

  async redeemRecoveryKey(input: {
    payload: RecoveryRedeemRequest;
    rateLimitKey: string;
  }): Promise<RecoveryRedeemResponse> {
    const nowDate = this.now();
    const nowIso = nowDate.toISOString();

    const rate = await this.accountRepo.checkAndIncrementRecoveryRateLimit({
      bucketKey: sha256Hex(input.rateLimitKey),
      maxAttempts: RECOVERY_RATE_LIMIT_MAX,
      windowMs: RECOVERY_RATE_LIMIT_WINDOW_MS,
      nowIso,
    });

    if (!rate.allowed) {
      throw new AppHttpError(
        'RATE_LIMITED',
        429,
        '복구 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.',
        {
          retryable: true,
          headers: { 'Retry-After': String(rate.retryAfterSec) },
        },
      );
    }

    const parsed = parseRecoveryKey(input.payload.recoveryKey);
    if (!parsed) {
      throw new AppHttpError('RECOVERY_FAILED', 400, '복구키를 확인할 수 없습니다.');
    }

    const verifier = await this.accountRepo.getRecoveryVerifier(parsed.keyId);
    if (!verifier || verifier.status !== 'ACTIVE') {
      throw new AppHttpError('RECOVERY_FAILED', 400, '복구키를 확인할 수 없습니다.');
    }

    const pepperSecret = this.pepperKeyRing.keys[verifier.pepperKeyVersion];
    if (!pepperSecret) {
      throw new AppHttpError('RECOVERY_FAILED', 400, '복구키를 확인할 수 없습니다.');
    }

    const hmacValid = verifyRecoveryHmac(
      parsed.keyId,
      parsed.secret,
      verifier.hmacDigest,
      pepperSecret,
    );
    if (!hmacValid) {
      throw new AppHttpError('RECOVERY_FAILED', 400, '복구키를 확인할 수 없습니다.');
    }

    const user = await this.accountRepo.getUserById(verifier.userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new AppHttpError('RECOVERY_FAILED', 400, '복구키를 확인할 수 없습니다.');
    }

    const sessionToken = randomBytes(32).toString('hex');
    const sessionId = sha256Hex(sessionToken);
    const expiresAt = new Date(nowDate.getTime() + RECOVERY_SESSION_TTL_MS).toISOString();

    await this.accountRepo.createRecoverySession({
      sessionId,
      verifierId: verifier.keyId,
      userId: user.id,
      proofChallenge: input.payload.proofChallenge,
      nowIso,
      expiresAtIso: expiresAt,
    });

    return { sessionToken, expiresAt };
  }

  async completeRecoveryD3(
    verifiedAuth: VerifiedAuthToken,
    payload: RecoveryCompleteRequest,
  ): Promise<RecoveryCompleteResponse> {
    const nowDate = this.now();
    const nowMs = nowDate.getTime();
    const nowSec = Math.floor(nowMs / 1000);
    const nowIso = nowDate.toISOString();
    const revokedTtlIso = new Date(nowMs + REVOKED_KEY_TTL_MS).toISOString();

    if (verifiedAuth.signInProvider !== 'anonymous') {
      throw new AppHttpError(
        'ANONYMOUS_SIGNIN_REQUIRED',
        401,
        '계정 복구 완료에는 새 익명 Firebase 세션이 필요합니다.',
      );
    }

    const authUser = await this.authAdapter.getUserRecord(verifiedAuth.uid);
    if (
      authUser.disabled ||
      authUser.providerIds.length > 0 ||
      nowMs - authUser.creationTimeMs > RECOVERY_SESSION_TTL_MS ||
      nowSec - verifiedAuth.authTimeSec > RECENT_AUTH_WINDOW_SEC
    ) {
      throw new AppHttpError(
        'FRESH_ANONYMOUS_REQUIRED',
        401,
        '최근 10분 이내에 생성된 순수 익명 세션으로 다시 시도해 주세요.',
      );
    }

    const rebindResult = await this.accountRepo.rebindIdentityD3({
      sessionId: sha256Hex(payload.sessionToken),
      proofVerifierHash: sha256Hex(payload.proofVerifier),
      newFirebaseUid: verifiedAuth.uid,
      nowIso,
      revokedTtlIso,
    });

    for (const prevUid of rebindResult.previousUids) {
      await this.authAdapter.revokeRefreshTokens(prevUid);
    }

    return {
      recovered: true,
      requiresRecoveryKeyRotation: true,
    };
  }

  assertRecentAuthToken(verifiedAuth: VerifiedAuthToken): void {
    const nowSec = Math.floor(this.now().getTime() / 1000);
    this.assertRecentAuth(verifiedAuth, nowSec);
  }

  async requestAccountDeletion(
    verifiedAuth: VerifiedAuthToken,
  ): Promise<DeletionRequestResponse> {
    const nowDate = this.now();
    const nowSec = Math.floor(nowDate.getTime() / 1000);
    const nowIso = nowDate.toISOString();

    this.assertRecentAuth(verifiedAuth, nowSec);
    const resolved = await this.resolveAuthenticatedAccount(verifiedAuth, {
      allowInitialIdentityApproval: true,
    });

    const statusReceiptToken = randomBytes(32).toString('hex');
    const statusReceiptHash = sha256Hex(statusReceiptToken);

    const { job, affectedUids, created } = await this.deletionRepo.enqueueDeletion(
      resolved.user.id,
      nowIso,
      statusReceiptHash,
    );

    for (const uid of affectedUids) {
      await this.authAdapter.disableUser(uid);
      await this.authAdapter.revokeRefreshTokens(uid);
    }

    return created ? { job, statusReceiptToken } : { job };
  }

  async getDeletionStatusByReceiptToken(rawToken: string): Promise<DeletionStatusResponse> {
    if (!rawToken || rawToken.trim().length < 16) {
      throw new AppHttpError('INVALID_STATUS_TOKEN', 401, '유효한 삭제 상태 조회 토큰이 필요합니다.');
    }
    const job = await this.deletionRepo.getDeletionJobByReceiptHash(sha256Hex(rawToken.trim()));
    if (!job) {
      throw new AppHttpError(
        'DELETION_STATUS_NOT_FOUND',
        404,
        '해당 토큰과 일치하거나 보관 기한 내의 삭제 상태를 찾을 수 없습니다.',
      );
    }
    return {
      status: job.status,
      step: job.step,
      ...(job.completedAt ? { completedAt: job.completedAt } : {}),
      ...(job.expiresAt ? { expiresAt: job.expiresAt } : {}),
    };
  }
}
