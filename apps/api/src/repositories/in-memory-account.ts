import { randomUUID } from 'node:crypto';
import type {
  AccountRepository,
  AccountSecurityProfile,
  ApprovedIdentityDto,
  AuthIdentityRecord,
  ConsentSnapshot,
  DeletionInventory,
  DeletionJobDto,
  DeletionJobLease,
  DeletionJobRepository,
  DeletionStep,
  DeletionTombstoneDto,
  PilgrimageDto,
  RecoveryVerifierRecord,
  SecurityEventDto,
  TtlCleanupReportDto,
  UserDto,
} from '@pilgrim/types';
import { AppHttpError } from '../errors.ts';
import { constantTimeHexEqual } from '../security/recovery-crypto.ts';

interface StoredRecoverySession {
  sessionId: string;
  verifierId: string;
  userId: string;
  proofChallenge: string;
  status: 'ISSUED' | 'COMPLETED' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
}

interface StoredRateLimit {
  count: number;
  windowStartMs: number;
  expiresAt: string;
}

interface StoredDeletionJobEntry {
  job: DeletionJobDto;
  statusReceiptHash?: string | undefined;
  leaseOwner?: string | undefined;
  leaseExpiresAt?: string | undefined;
}

export interface InMemoryPurgeParticipant {
  purgeUserData(userId: string): number;
  countUserData(userId: string): number;
  purgeExpiredOutbox?: ((nowIso: string) => number) | undefined;
}

interface StoredSecurityState {
  approvedIdentities: ApprovedIdentityDto[];
  activeRecoveryKeyId: string | null;
  activePepperKeyVersion: string | null;
}

export class InMemoryAccountAndDeletionRepository
  implements AccountRepository, DeletionJobRepository
{
  private readonly identities = new Map<string, AuthIdentityRecord>();
  private readonly users = new Map<string, UserDto>();
  private readonly consents = new Map<string, ConsentSnapshot[]>();
  private readonly securityProfiles = new Map<string, StoredSecurityState>();
  private readonly securityEvents = new Map<string, SecurityEventDto[]>();
  private readonly approvedGoogleSubs = new Map<string, string>();
  private readonly recoveryVerifiers = new Map<string, RecoveryVerifierRecord>();
  private readonly recoverySessions = new Map<string, StoredRecoverySession>();
  private readonly rateLimits = new Map<string, StoredRateLimit>();
  private readonly deletionJobs = new Map<string, StoredDeletionJobEntry>();
  private readonly deletionTombstones = new Map<string, DeletionTombstoneDto>();
  private readonly pilgrimagesByUser = new Map<string, Map<string, PilgrimageDto>>();
  private readonly purgeParticipants: InMemoryPurgeParticipant[] = [];

  registerPurgeParticipant(participant: InMemoryPurgeParticipant): void {
    if (!this.purgeParticipants.includes(participant)) {
      this.purgeParticipants.push(participant);
    }
  }

  getInternalUserMap(): Map<string, UserDto> {
    return this.users;
  }

  getInternalPilgrimagesForUser(userId: string): Map<string, PilgrimageDto> {
    let map = this.pilgrimagesByUser.get(userId);
    if (!map) {
      map = new Map<string, PilgrimageDto>();
      this.pilgrimagesByUser.set(userId, map);
    }
    return map;
  }

  async getIdentityByFirebaseUid(firebaseUid: string): Promise<AuthIdentityRecord | null> {
    return this.identities.get(firebaseUid) ?? null;
  }

  async resolveOrCreateByFirebaseUid(input: {
    firebaseUid: string;
    provider: string;
    ageBand: 'AGE_14_PLUS';
    nickname: string;
    locale: string;
    timezone: string;
    consents: ConsentSnapshot;
    nowIso: string;
  }): Promise<{ userId: string; user: UserDto; created: boolean }> {
    const existingIdentity = this.identities.get(input.firebaseUid);
    if (existingIdentity) {
      if (existingIdentity.status === 'MOVED') {
        throw new AppHttpError('IDENTITY_MOVED', 401, '다른 인증 세션으로 이전된 계정입니다.');
      }
      if (existingIdentity.status === 'DELETING') {
        throw new AppHttpError('ACCOUNT_DELETING', 403, '탈퇴 처리 중인 계정입니다.');
      }
      const existingUser = this.users.get(existingIdentity.userId);
      if (!existingUser) {
        throw new AppHttpError('USER_NOT_FOUND', 500, '계정 문서를 찾을 수 없습니다.');
      }
      return { userId: existingUser.id, user: existingUser, created: false };
    }

    const userId = randomUUID();
    const pilgrimageId = randomUUID();
    const user: UserDto = {
      id: userId,
      schemaVersion: 1,
      status: 'ACTIVE',
      nickname: input.nickname,
      locale: input.locale,
      timezone: input.timezone,
      ageBand: input.ageBand,
      consentRefs: [input.consents.policyVersion],
      rankingOptIn: Boolean(input.consents.items['churchRankingOptIn']),
      translationId: 'KRV1961',
      readingMode: 'WORD_WAY',
      currentPilgrimageId: pilgrimageId,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
      revision: 1,
    };

    this.identities.set(input.firebaseUid, {
      firebaseUid: input.firebaseUid,
      userId,
      provider: input.provider,
      status: 'ACTIVE',
      updatedAt: input.nowIso,
    });
    this.users.set(userId, user);
    this.consents.set(userId, [input.consents]);
    this.securityProfiles.set(userId, {
      approvedIdentities: [],
      activeRecoveryKeyId: null,
      activePepperKeyVersion: null,
    });
    this.securityEvents.set(userId, []);
    this.getInternalPilgrimagesForUser(userId).set(pilgrimageId, {
      id: pilgrimageId,
      number: 1,
      canonId: 'PROTESTANT_66',
      canonVersion: 'mapping-candidate-1',
      progressSchemeId: 'CHAPTER_V1',
      status: 'ACTIVE',
      startedAt: input.nowIso,
    });

    return { userId, user, created: true };
  }

  async getUserById(userId: string): Promise<UserDto | null> {
    return this.users.get(userId) ?? null;
  }

  async getSecurityProfile(userId: string): Promise<AccountSecurityProfile> {
    const profile = this.securityProfiles.get(userId) ?? {
      approvedIdentities: [],
      activeRecoveryKeyId: null,
      activePepperKeyVersion: null,
    };
    const events = this.securityEvents.get(userId) ?? [];
    return {
      approvedIdentities: [...profile.approvedIdentities],
      activeRecoveryKeyId: profile.activeRecoveryKeyId,
      activePepperKeyVersion: profile.activePepperKeyVersion,
      recentSecurityEvents: events.slice(-10).reverse(),
    };
  }

  async recordSecurityEvent(
    userId: string,
    event: Omit<SecurityEventDto, 'id'>,
  ): Promise<SecurityEventDto> {
    const record: SecurityEventDto = {
      id: randomUUID(),
      ...event,
    };
    const list = this.securityEvents.get(userId) ?? [];
    list.push(record);
    this.securityEvents.set(userId, list);
    return record;
  }

  async approveIdentityD2(input: {
    userId: string;
    providerId: 'google.com';
    providerUid: string;
    via: 'LINK' | 'SIGN_IN';
    nowIso: string;
  }): Promise<ApprovedIdentityDto> {
    const existingOwner = this.approvedGoogleSubs.get(input.providerUid);
    if (existingOwner && existingOwner !== input.userId) {
      throw new AppHttpError(
        'PROVIDER_ALREADY_LINKED',
        409,
        '이미 다른 계정에 연결되어 승인된 Google 계정입니다.',
      );
    }

    const profile = this.securityProfiles.get(input.userId);
    if (!profile) {
      throw new AppHttpError('USER_NOT_FOUND', 404, '사용자 계정을 찾을 수 없습니다.');
    }

    const existingEntry = profile.approvedIdentities.find(
      (item) => item.providerUid === input.providerUid && item.status === 'ACTIVE',
    );
    if (existingEntry) {
      return existingEntry;
    }

    const approved: ApprovedIdentityDto = {
      providerId: 'google.com',
      providerUid: input.providerUid,
      approvedAt: input.nowIso,
      via: input.via,
      status: 'ACTIVE',
    };
    profile.approvedIdentities = [
      ...profile.approvedIdentities.filter((i) => i.providerUid !== input.providerUid),
      approved,
    ];
    this.approvedGoogleSubs.set(input.providerUid, input.userId);

    for (const identity of this.identities.values()) {
      if (identity.userId === input.userId && identity.status === 'ACTIVE') {
        identity.provider = 'google.com';
        identity.updatedAt = input.nowIso;
      }
    }

    await this.recordSecurityEvent(input.userId, {
      type: 'IDENTITY_APPROVED',
      occurredAt: input.nowIso,
      expiresAt: new Date(Date.parse(input.nowIso) + 90 * 86_400_000).toISOString(),
    });

    return approved;
  }

  async reclaimByApprovedGoogle(input: {
    firebaseUid: string;
    googleSub: string;
    nowIso: string;
  }): Promise<{ userId: string; revokedUids: string[] } | null> {
    const ownerUserId = this.approvedGoogleSubs.get(input.googleSub);
    if (!ownerUserId) {
      return null;
    }

    const user = this.users.get(ownerUserId);
    if (!user || user.status !== 'ACTIVE') {
      return null;
    }

    const profile = this.securityProfiles.get(ownerUserId);
    const hasApproved = profile?.approvedIdentities.some(
      (i) => i.providerUid === input.googleSub && i.status === 'ACTIVE',
    );
    if (!profile || !hasApproved) {
      return null;
    }

    const targetIdentity = this.identities.get(input.firebaseUid);
    if (targetIdentity && targetIdentity.userId !== ownerUserId) {
      return null;
    }

    const revokedUids: string[] = [];
    for (const identity of this.identities.values()) {
      if (
        identity.userId === ownerUserId &&
        identity.firebaseUid !== input.firebaseUid &&
        identity.status === 'ACTIVE'
      ) {
        identity.status = 'MOVED';
        identity.movedTo = input.firebaseUid;
        identity.updatedAt = input.nowIso;
        revokedUids.push(identity.firebaseUid);
      }
    }

    this.identities.set(input.firebaseUid, {
      firebaseUid: input.firebaseUid,
      userId: ownerUserId,
      provider: 'google.com',
      status: 'ACTIVE',
      updatedAt: input.nowIso,
    });

    if (profile.activeRecoveryKeyId) {
      const verifier = this.recoveryVerifiers.get(profile.activeRecoveryKeyId);
      if (verifier && verifier.status === 'ACTIVE') {
        verifier.status = 'REVOKED';
        verifier.revokedAt = input.nowIso;
      }
      profile.activeRecoveryKeyId = null;
      profile.activePepperKeyVersion = null;
    }

    await this.recordSecurityEvent(ownerUserId, {
      type: 'RECOVERED_BY_APPROVED_GOOGLE',
      occurredAt: input.nowIso,
      expiresAt: new Date(Date.parse(input.nowIso) + 90 * 86_400_000).toISOString(),
    });

    return { userId: ownerUserId, revokedUids };
  }

  async rotateRecoveryKey(input: {
    userId: string;
    keyId: string;
    hmacDigest: string;
    pepperKeyVersion: string;
    nowIso: string;
    revokedTtlIso: string;
  }): Promise<void> {
    const user = this.users.get(input.userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new AppHttpError('ACCOUNT_NOT_ACTIVE', 403, '활성 상태의 계정에서만 복구키를 발급할 수 있습니다.');
    }

    const profile = this.securityProfiles.get(input.userId);
    if (!profile) {
      throw new AppHttpError('USER_NOT_FOUND', 404, '사용자 보안 프로필을 찾을 수 없습니다.');
    }

    if (profile.activeRecoveryKeyId) {
      const prev = this.recoveryVerifiers.get(profile.activeRecoveryKeyId);
      if (prev && prev.status === 'ACTIVE') {
        prev.status = 'REVOKED';
        prev.revokedAt = input.nowIso;
        prev.expiresAt = input.revokedTtlIso;
      }
    }

    this.recoveryVerifiers.set(input.keyId, {
      keyId: input.keyId,
      userId: input.userId,
      hmacDigest: input.hmacDigest,
      pepperKeyVersion: input.pepperKeyVersion,
      status: 'ACTIVE',
      createdAt: input.nowIso,
    });

    profile.activeRecoveryKeyId = input.keyId;
    profile.activePepperKeyVersion = input.pepperKeyVersion;

    await this.recordSecurityEvent(input.userId, {
      type: 'RECOVERY_KEY_ROTATED',
      occurredAt: input.nowIso,
      expiresAt: new Date(Date.parse(input.nowIso) + 90 * 86_400_000).toISOString(),
    });
  }

  async getRecoveryVerifier(keyId: string): Promise<RecoveryVerifierRecord | null> {
    return this.recoveryVerifiers.get(keyId) ?? null;
  }

  async checkAndIncrementRecoveryRateLimit(input: {
    bucketKey: string;
    maxAttempts: number;
    windowMs: number;
    nowIso: string;
  }): Promise<{ allowed: boolean; retryAfterSec: number }> {
    const nowMs = Date.parse(input.nowIso);
    const existing = this.rateLimits.get(input.bucketKey);

    if (!existing || nowMs - existing.windowStartMs >= input.windowMs) {
      this.rateLimits.set(input.bucketKey, {
        count: 1,
        windowStartMs: nowMs,
        expiresAt: new Date(nowMs + 86_400_000).toISOString(),
      });
      return { allowed: true, retryAfterSec: 0 };
    }

    if (existing.count >= input.maxAttempts) {
      const remainingMs = Math.max(1000, input.windowMs - (nowMs - existing.windowStartMs));
      return { allowed: false, retryAfterSec: Math.ceil(remainingMs / 1000) };
    }

    existing.count += 1;
    return { allowed: true, retryAfterSec: 0 };
  }

  async createRecoverySession(input: {
    sessionId: string;
    verifierId: string;
    userId: string;
    proofChallenge: string;
    nowIso: string;
    expiresAtIso: string;
  }): Promise<void> {
    this.recoverySessions.set(input.sessionId, {
      sessionId: input.sessionId,
      verifierId: input.verifierId,
      userId: input.userId,
      proofChallenge: input.proofChallenge,
      status: 'ISSUED',
      createdAt: input.nowIso,
      expiresAt: input.expiresAtIso,
    });
  }

  async rebindIdentityD3(input: {
    sessionId: string;
    proofVerifierHash: string;
    newFirebaseUid: string;
    nowIso: string;
    revokedTtlIso: string;
  }): Promise<{ userId: string; previousUids: string[] }> {
    const session = this.recoverySessions.get(input.sessionId);
    if (
      !session ||
      session.status !== 'ISSUED' ||
      session.expiresAt <= input.nowIso ||
      !constantTimeHexEqual(session.proofChallenge, input.proofVerifierHash)
    ) {
      throw new AppHttpError('RECOVERY_SESSION_INVALID', 401, '유효하지 않거나 만료된 복구 세션입니다.');
    }

    const verifier = this.recoveryVerifiers.get(session.verifierId);
    if (!verifier || verifier.status !== 'ACTIVE' || verifier.userId !== session.userId) {
      throw new AppHttpError('RECOVERY_KEY_REVOKED', 401, '이미 사용되었거나 폐기된 복구키입니다.');
    }

    const user = this.users.get(session.userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new AppHttpError('ACCOUNT_NOT_ACTIVE', 403, '복구할 수 없는 계정 상태입니다.');
    }

    if (this.identities.has(input.newFirebaseUid)) {
      throw new AppHttpError('NEW_UID_ALREADY_BOUND', 409, '새 익명 세션이 이미 다른 계정에 연결되어 있습니다.');
    }

    const previousUids: string[] = [];
    for (const identity of this.identities.values()) {
      if (identity.userId === session.userId && identity.status === 'ACTIVE') {
        identity.status = 'MOVED';
        identity.movedTo = input.newFirebaseUid;
        identity.updatedAt = input.nowIso;
        previousUids.push(identity.firebaseUid);
      }
    }

    this.identities.set(input.newFirebaseUid, {
      firebaseUid: input.newFirebaseUid,
      userId: session.userId,
      provider: 'anonymous',
      status: 'ACTIVE',
      updatedAt: input.nowIso,
    });

    session.status = 'COMPLETED';
    verifier.status = 'REVOKED';
    verifier.revokedAt = input.nowIso;
    verifier.expiresAt = input.revokedTtlIso;

    const profile = this.securityProfiles.get(session.userId);
    if (profile) {
      profile.activeRecoveryKeyId = null;
      profile.activePepperKeyVersion = null;
    }

    await this.recordSecurityEvent(session.userId, {
      type: 'RECOVERED_TO_NEW_SIGN_IN',
      occurredAt: input.nowIso,
      expiresAt: new Date(Date.parse(input.nowIso) + 90 * 86_400_000).toISOString(),
    });

    return { userId: session.userId, previousUids };
  }

  async enqueueDeletion(
    userId: string,
    requestedAt: string,
    statusReceiptHash?: string | undefined,
  ): Promise<{ job: DeletionJobDto; affectedUids: string[]; created: boolean }> {
    const user = this.users.get(userId);
    if (!user) {
      throw new AppHttpError('USER_NOT_FOUND', 404, '삭제할 계정을 찾을 수 없습니다.');
    }

    const affectedUids: string[] = [];
    for (const identity of this.identities.values()) {
      if (identity.userId === userId) {
        affectedUids.push(identity.firebaseUid);
        if (identity.status !== 'DELETING') {
          identity.status = 'DELETING';
          identity.updatedAt = requestedAt;
        }
      }
    }

    const existingEntry = this.deletionJobs.get(userId);
    if (existingEntry) {
      return { job: existingEntry.job, affectedUids, created: false };
    }

    user.status = 'DELETING';
    user.updatedAt = requestedAt;
    user.revision += 1;

    const profile = this.securityProfiles.get(userId);
    if (profile?.activeRecoveryKeyId) {
      const verifier = this.recoveryVerifiers.get(profile.activeRecoveryKeyId);
      if (verifier) {
        verifier.status = 'REVOKED';
        verifier.revokedAt = requestedAt;
        verifier.expiresAt = new Date(Date.parse(requestedAt) + 30 * 86_400_000).toISOString();
      }
      profile.activeRecoveryKeyId = null;
      profile.activePepperKeyVersion = null;
    }

    const job: DeletionJobDto = {
      userId,
      status: 'LOCKED_DELETING',
      step: 'LOCKED_DELETING',
      attempts: 0,
      fencingToken: 1,
      nextAttemptAt: requestedAt,
    };
    this.deletionJobs.set(userId, {
      job,
      ...(statusReceiptHash ? { statusReceiptHash } : {}),
    });

    await this.recordSecurityEvent(userId, {
      type: 'DELETION_REQUESTED',
      occurredAt: requestedAt,
      expiresAt: new Date(Date.parse(requestedAt) + 30 * 86_400_000).toISOString(),
    });

    return { job, affectedUids, created: true };
  }

  async getDeletionJob(userId: string): Promise<DeletionJobDto | null> {
    return this.deletionJobs.get(userId)?.job ?? null;
  }

  async getDeletionJobByReceiptHash(statusReceiptHash: string): Promise<DeletionJobDto | null> {
    for (const entry of this.deletionJobs.values()) {
      if (entry.statusReceiptHash === statusReceiptHash) {
        return entry.job;
      }
    }
    return null;
  }

  async listDeletionJobs(statuses?: readonly DeletionStep[] | undefined): Promise<DeletionJobDto[]> {
    const all = Array.from(this.deletionJobs.values()).map((e) => e.job);
    if (!statuses || statuses.length === 0) {
      return all;
    }
    return all.filter((j) => statuses.includes(j.status));
  }

  async acquireDueLease(
    workerId: string,
    nowIso: string,
    leaseMs: number,
  ): Promise<DeletionJobLease | null> {
    for (const entry of this.deletionJobs.values()) {
      const { job } = entry;
      const leaseExpired = !entry.leaseExpiresAt || entry.leaseExpiresAt <= nowIso;
      if (
        (job.status === 'LOCKED_DELETING' || job.status === 'RETRY_WAIT') &&
        job.nextAttemptAt <= nowIso &&
        leaseExpired
      ) {
        job.fencingToken += 1;
        job.attempts += 1;
        entry.leaseOwner = workerId;
        entry.leaseExpiresAt = new Date(Date.parse(nowIso) + leaseMs).toISOString();
        return {
          jobId: job.userId,
          userId: job.userId,
          leaseOwner: workerId,
          fencingToken: job.fencingToken,
        };
      }
    }
    return null;
  }

  async advanceCheckpoint(
    lease: DeletionJobLease,
    nextStep: DeletionStep,
    statePatch: Record<string, unknown>,
  ): Promise<void> {
    const entry = this.deletionJobs.get(lease.userId);
    if (!entry || entry.job.fencingToken !== lease.fencingToken) {
      throw new AppHttpError('LEASE_CONFLICT', 409, '삭제 작업 lease 토큰이 일치하지 않습니다.');
    }
    entry.job.step = nextStep;
    entry.job.status = nextStep;
    if (typeof statePatch['completedAt'] === 'string') {
      entry.job.completedAt = statePatch['completedAt'];
    }
    if (typeof statePatch['expiresAt'] === 'string') {
      entry.job.expiresAt = statePatch['expiresAt'];
    }
    if (nextStep === 'COMPLETE') {
      delete entry.leaseOwner;
      delete entry.leaseExpiresAt;
    }
  }

  async markRetryOrAlert(
    lease: DeletionJobLease,
    errorMessage: string,
    nextAttemptAt: string,
    maxAttempts: number,
  ): Promise<DeletionJobDto> {
    const entry = this.deletionJobs.get(lease.userId);
    if (!entry || entry.job.fencingToken !== lease.fencingToken) {
      throw new AppHttpError('LEASE_CONFLICT', 409, '삭제 작업 lease 토큰이 일치하지 않습니다.');
    }
    const exhausted = entry.job.attempts >= maxAttempts;
    const nextStatus: DeletionStep = exhausted ? 'FAILED_ALERT' : 'RETRY_WAIT';
    entry.job.status = nextStatus;
    entry.job.step = nextStatus;
    entry.job.nextAttemptAt = nextAttemptAt;
    entry.job.lastError = errorMessage;
    delete entry.leaseOwner;
    delete entry.leaseExpiresAt;
    return entry.job;
  }

  async resumeJob(userId: string, nowIso: string): Promise<DeletionJobDto> {
    const entry = this.deletionJobs.get(userId);
    if (!entry) {
      throw new AppHttpError('DELETION_JOB_NOT_FOUND', 404, '삭제 작업을 찾을 수 없습니다.');
    }
    if (entry.job.status === 'COMPLETE') {
      throw new AppHttpError('DELETION_ALREADY_COMPLETE', 409, '이미 완료된 삭제 작업입니다.');
    }
    entry.job.status = 'RETRY_WAIT';
    entry.job.step = 'RETRY_WAIT';
    entry.job.attempts = 0;
    entry.job.nextAttemptAt = nowIso;
    delete entry.job.lastError;
    delete entry.leaseOwner;
    delete entry.leaseExpiresAt;
    return entry.job;
  }

  async collectDeletionInventory(userId: string): Promise<DeletionInventory> {
    const affectedUids: string[] = [];
    for (const identity of this.identities.values()) {
      if (identity.userId === userId) {
        affectedUids.push(identity.firebaseUid);
      }
    }
    const subcollections = [
      'consents',
      'security',
      'securityEvents',
      'pilgrimages',
      'readingData',
      'highlights',
    ];
    let estimatedDocs =
      (this.users.has(userId) ? 1 : 0) +
      affectedUids.length +
      (this.consents.get(userId)?.length ?? 0) +
      (this.securityProfiles.has(userId) ? 1 : 0) +
      (this.securityEvents.get(userId)?.length ?? 0) +
      (this.pilgrimagesByUser.get(userId)?.size ?? 0);

    for (const participant of this.purgeParticipants) {
      estimatedDocs += participant.countUserData(userId);
    }

    return {
      affectedUids,
      subcollections,
      estimatedDocs,
    };
  }

  async purgeUserSubcollectionsAndData(userId: string): Promise<{ deletedDocs: number }> {
    let deletedDocs = 0;
    deletedDocs += this.consents.get(userId)?.length ?? 0;
    this.consents.delete(userId);

    if (this.securityProfiles.delete(userId)) {
      deletedDocs += 1;
    }

    deletedDocs += this.securityEvents.get(userId)?.length ?? 0;
    this.securityEvents.delete(userId);

    deletedDocs += this.pilgrimagesByUser.get(userId)?.size ?? 0;
    this.pilgrimagesByUser.delete(userId);

    for (const [sub, ownerUserId] of this.approvedGoogleSubs.entries()) {
      if (ownerUserId === userId) {
        this.approvedGoogleSubs.delete(sub);
        deletedDocs += 1;
      }
    }

    for (const participant of this.purgeParticipants) {
      deletedDocs += participant.purgeUserData(userId);
    }

    return { deletedDocs };
  }

  async purgeAuthMappingsAndUserRoot(userId: string): Promise<{ deletedMappings: number }> {
    let deletedMappings = 0;

    for (const [uid, identity] of this.identities.entries()) {
      if (identity.userId === userId) {
        this.identities.delete(uid);
        deletedMappings += 1;
      }
    }

    for (const [keyId, verifier] of this.recoveryVerifiers.entries()) {
      if (verifier.userId === userId) {
        this.recoveryVerifiers.delete(keyId);
        deletedMappings += 1;
      }
    }

    for (const [sessionId, session] of this.recoverySessions.entries()) {
      if (session.userId === userId) {
        this.recoverySessions.delete(sessionId);
        deletedMappings += 1;
      }
    }

    if (this.users.delete(userId)) {
      deletedMappings += 1;
    }

    return { deletedMappings };
  }

  async verifyUserPurged(userId: string): Promise<{ clean: boolean; remainingPaths: string[] }> {
    const remainingPaths: string[] = [];
    if (this.users.has(userId)) {
      remainingPaths.push(`users/${userId}`);
    }
    if ((this.consents.get(userId)?.length ?? 0) > 0) {
      remainingPaths.push(`users/${userId}/consents`);
    }
    if (this.securityProfiles.has(userId)) {
      remainingPaths.push(`users/${userId}/security`);
    }
    if ((this.securityEvents.get(userId)?.length ?? 0) > 0) {
      remainingPaths.push(`users/${userId}/securityEvents`);
    }
    if ((this.pilgrimagesByUser.get(userId)?.size ?? 0) > 0) {
      remainingPaths.push(`users/${userId}/pilgrimages`);
    }
    for (const identity of this.identities.values()) {
      if (identity.userId === userId) {
        remainingPaths.push(`authIdentities/${identity.firebaseUid}`);
      }
    }
    for (const verifier of this.recoveryVerifiers.values()) {
      if (verifier.userId === userId) {
        remainingPaths.push(`recoveryVerifiers/${verifier.keyId}`);
      }
    }
    for (const participant of this.purgeParticipants) {
      if (participant.countUserData(userId) > 0) {
        remainingPaths.push(`users/${userId}/participantData`);
      }
    }
    return {
      clean: remainingPaths.length === 0,
      remainingPaths,
    };
  }

  async recordDeletionTombstone(tombstone: DeletionTombstoneDto): Promise<void> {
    this.deletionTombstones.set(tombstone.userId, tombstone);
  }

  async getDeletionTombstone(userId: string): Promise<DeletionTombstoneDto | null> {
    return this.deletionTombstones.get(userId) ?? null;
  }

  async runTtlCleanup(nowIso: string): Promise<TtlCleanupReportDto> {
    let deletedRecoverySessions = 0;
    for (const [id, session] of this.recoverySessions.entries()) {
      if (session.expiresAt <= nowIso) {
        this.recoverySessions.delete(id);
        deletedRecoverySessions += 1;
      }
    }

    let deletedRateLimits = 0;
    for (const [key, limit] of this.rateLimits.entries()) {
      if (limit.expiresAt <= nowIso) {
        this.rateLimits.delete(key);
        deletedRateLimits += 1;
      }
    }

    let deletedRevokedVerifiers = 0;
    for (const [keyId, verifier] of this.recoveryVerifiers.entries()) {
      if (verifier.status === 'REVOKED' && verifier.expiresAt && verifier.expiresAt <= nowIso) {
        this.recoveryVerifiers.delete(keyId);
        deletedRevokedVerifiers += 1;
      }
    }

    let deletedCompletedDeletionJobs = 0;
    for (const [userId, entry] of this.deletionJobs.entries()) {
      if (entry.job.status === 'COMPLETE' && entry.job.expiresAt && entry.job.expiresAt <= nowIso) {
        this.deletionJobs.delete(userId);
        deletedCompletedDeletionJobs += 1;
      }
    }

    let deletedExpiredOutbox = 0;
    for (const participant of this.purgeParticipants) {
      if (participant.purgeExpiredOutbox) {
        deletedExpiredOutbox += participant.purgeExpiredOutbox(nowIso);
      }
    }

    return {
      executedAt: nowIso,
      deletedRecoverySessions,
      deletedRateLimits,
      deletedRevokedVerifiers,
      deletedCompletedDeletionJobs,
      deletedExpiredOutbox,
    };
  }

  seedExpiredRateLimitForTest(bucketKey: string, expiresAt: string): void {
    this.rateLimits.set(bucketKey, {
      count: 1,
      windowStartMs: Date.parse(expiresAt) - 60_000,
      expiresAt,
    });
  }
}
