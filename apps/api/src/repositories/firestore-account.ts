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
  RecoveryVerifierRecord,
  SecurityEventDto,
  TtlCleanupReportDto,
  UserDto,
} from '@pilgrim/types';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import { AppHttpError } from '../errors.ts';
import { getOrInitFirebaseAdminApp } from '../security/auth-adapter.ts';
import { constantTimeHexEqual } from '../security/recovery-crypto.ts';

interface StoredSecurityDoc {
  approvedIdentities: ApprovedIdentityDto[];
  activeRecoveryKeyId: string | null;
  activePepperKeyVersion: string | null;
}

interface StoredRecoverySessionDoc {
  sessionId: string;
  verifierId: string;
  userId: string;
  proofChallenge: string;
  status: 'ISSUED' | 'COMPLETED' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
}

export class FirestoreAccountAndDeletionRepository
  implements AccountRepository, DeletionJobRepository
{
  private readonly db: Firestore;

  constructor(options: { environment: string; firestore?: Firestore | undefined }) {
    if (options.firestore) {
      this.db = options.firestore;
    } else {
      const app = getOrInitFirebaseAdminApp(options.environment);
      this.db = getFirestore(app);
    }
  }

  async getIdentityByFirebaseUid(firebaseUid: string): Promise<AuthIdentityRecord | null> {
    const snap = await this.db.collection('authIdentities').doc(firebaseUid).get();
    if (!snap.exists) {
      return null;
    }
    return snap.data() as AuthIdentityRecord;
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
    return this.db.runTransaction(async (tx) => {
      const identityRef = this.db.collection('authIdentities').doc(input.firebaseUid);
      const identitySnap = await tx.get(identityRef);

      if (identitySnap.exists) {
        const identity = identitySnap.data() as AuthIdentityRecord;
        if (identity.status === 'MOVED') {
          throw new AppHttpError('IDENTITY_MOVED', 401, '다른 인증 세션으로 이전된 계정입니다.');
        }
        if (identity.status === 'DELETING') {
          throw new AppHttpError('ACCOUNT_DELETING', 403, '탈퇴 처리 중인 계정입니다.');
        }
        const userSnap = await tx.get(this.db.collection('users').doc(identity.userId));
        if (!userSnap.exists) {
          throw new AppHttpError('USER_NOT_FOUND', 500, '계정 문서를 찾을 수 없습니다.');
        }
        const existingUser = userSnap.data() as UserDto;
        return { userId: existingUser.id, user: existingUser, created: false };
      }

      const userId = randomUUID();
      const pilgrimageId = randomUUID();
      const consentId = randomUUID();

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

      const identityDoc: AuthIdentityRecord = {
        firebaseUid: input.firebaseUid,
        userId,
        provider: input.provider,
        status: 'ACTIVE',
        updatedAt: input.nowIso,
      };

      const securityDoc: StoredSecurityDoc = {
        approvedIdentities: [],
        activeRecoveryKeyId: null,
        activePepperKeyVersion: null,
      };

      tx.set(identityRef, identityDoc);
      tx.set(this.db.collection('users').doc(userId), user);
      tx.set(
        this.db.collection('users').doc(userId).collection('consents').doc(consentId),
        input.consents,
      );
      tx.set(
        this.db.collection('users').doc(userId).collection('security').doc('current'),
        securityDoc,
      );
      tx.set(
        this.db.collection('users').doc(userId).collection('pilgrimages').doc(pilgrimageId),
        {
          id: pilgrimageId,
          number: 1,
          canonId: 'PROTESTANT_66',
          canonVersion: 'mapping-candidate-1',
          progressSchemeId: 'CHAPTER_V1',
          status: 'ACTIVE',
          startedAt: input.nowIso,
        },
      );

      return { userId, user, created: true };
    });
  }

  async getUserById(userId: string): Promise<UserDto | null> {
    const snap = await this.db.collection('users').doc(userId).get();
    if (!snap.exists) {
      return null;
    }
    return snap.data() as UserDto;
  }

  async getSecurityProfile(userId: string): Promise<AccountSecurityProfile> {
    const userRef = this.db.collection('users').doc(userId);
    const [secSnap, eventsSnap] = await Promise.all([
      userRef.collection('security').doc('current').get(),
      userRef.collection('securityEvents').orderBy('occurredAt', 'desc').limit(10).get(),
    ]);

    const secData = secSnap.exists
      ? (secSnap.data() as StoredSecurityDoc)
      : {
          approvedIdentities: [],
          activeRecoveryKeyId: null,
          activePepperKeyVersion: null,
        };

    const recentSecurityEvents = eventsSnap.docs.map((doc) => doc.data() as SecurityEventDto);

    return {
      approvedIdentities: secData.approvedIdentities ?? [],
      activeRecoveryKeyId: secData.activeRecoveryKeyId ?? null,
      activePepperKeyVersion: secData.activePepperKeyVersion ?? null,
      recentSecurityEvents,
    };
  }

  async recordSecurityEvent(
    userId: string,
    event: Omit<SecurityEventDto, 'id'>,
  ): Promise<SecurityEventDto> {
    const id = randomUUID();
    const record: SecurityEventDto = { id, ...event };
    await this.db
      .collection('users')
      .doc(userId)
      .collection('securityEvents')
      .doc(id)
      .set(record);
    return record;
  }

  async approveIdentityD2(input: {
    userId: string;
    providerId: 'google.com';
    providerUid: string;
    via: 'LINK' | 'SIGN_IN';
    nowIso: string;
  }): Promise<ApprovedIdentityDto> {
    return this.db.runTransaction(async (tx) => {
      const subRef = this.db.collection('approvedGoogleSubs').doc(input.providerUid);
      const userRef = this.db.collection('users').doc(input.userId);
      const secRef = userRef.collection('security').doc('current');
      const activeIdentitiesQuery = this.db
        .collection('authIdentities')
        .where('userId', '==', input.userId)
        .where('status', '==', 'ACTIVE');

      const [subSnap, secSnap, activeIdentitiesSnap] = await Promise.all([
        tx.get(subRef),
        tx.get(secRef),
        tx.get(activeIdentitiesQuery),
      ]);

      if (subSnap.exists) {
        const owner = (subSnap.data() as { userId: string }).userId;
        if (owner !== input.userId) {
          throw new AppHttpError(
            'PROVIDER_ALREADY_LINKED',
            409,
            '이미 다른 계정에 연결되어 승인된 Google 계정입니다.',
          );
        }
      }

      if (!secSnap.exists) {
        throw new AppHttpError('USER_NOT_FOUND', 404, '사용자 보안 프로필을 찾을 수 없습니다.');
      }

      const secData = secSnap.data() as StoredSecurityDoc;
      const existing = secData.approvedIdentities.find(
        (i) => i.providerUid === input.providerUid && i.status === 'ACTIVE',
      );
      if (existing) {
        return existing;
      }

      const approved: ApprovedIdentityDto = {
        providerId: 'google.com',
        providerUid: input.providerUid,
        approvedAt: input.nowIso,
        via: input.via,
        status: 'ACTIVE',
      };

      const nextList = [
        ...secData.approvedIdentities.filter((i) => i.providerUid !== input.providerUid),
        approved,
      ];

      tx.set(subRef, {
        userId: input.userId,
        providerUid: input.providerUid,
        approvedAt: input.nowIso,
      });
      tx.update(secRef, { approvedIdentities: nextList });

      for (const doc of activeIdentitiesSnap.docs) {
        tx.update(doc.ref, { provider: 'google.com', updatedAt: input.nowIso });
      }

      const eventId = randomUUID();
      const eventRecord: SecurityEventDto = {
        id: eventId,
        type: 'IDENTITY_APPROVED',
        occurredAt: input.nowIso,
        expiresAt: new Date(Date.parse(input.nowIso) + 90 * 86_400_000).toISOString(),
      };
      tx.set(userRef.collection('securityEvents').doc(eventId), eventRecord);

      return approved;
    });
  }

  async reclaimByApprovedGoogle(input: {
    firebaseUid: string;
    googleSub: string;
    nowIso: string;
  }): Promise<{ userId: string; revokedUids: string[] } | null> {
    return this.db.runTransaction(async (tx) => {
      const subSnap = await tx.get(
        this.db.collection('approvedGoogleSubs').doc(input.googleSub),
      );
      if (!subSnap.exists) {
        return null;
      }

      const ownerUserId = (subSnap.data() as { userId: string }).userId;
      const userRef = this.db.collection('users').doc(ownerUserId);
      const secRef = userRef.collection('security').doc('current');
      const targetIdentityRef = this.db.collection('authIdentities').doc(input.firebaseUid);
      const allUserIdentitiesQuery = this.db
        .collection('authIdentities')
        .where('userId', '==', ownerUserId);

      const [userSnap, secSnap, targetIdentitySnap, allUserIdentitiesSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(secRef),
        tx.get(targetIdentityRef),
        tx.get(allUserIdentitiesQuery),
      ]);

      if (!userSnap.exists || !secSnap.exists) {
        return null;
      }

      const user = userSnap.data() as UserDto;
      const secData = secSnap.data() as StoredSecurityDoc;
      if (user.status !== 'ACTIVE') {
        return null;
      }

      const hasApproved = secData.approvedIdentities.some(
        (i) => i.providerUid === input.googleSub && i.status === 'ACTIVE',
      );
      if (!hasApproved) {
        return null;
      }

      if (targetIdentitySnap.exists) {
        const targetData = targetIdentitySnap.data() as AuthIdentityRecord;
        if (targetData.userId !== ownerUserId) {
          return null;
        }
      }

      const activeKeyRef = secData.activeRecoveryKeyId
        ? this.db.collection('recoveryVerifiers').doc(secData.activeRecoveryKeyId)
        : null;
      const activeKeySnap = activeKeyRef ? await tx.get(activeKeyRef) : null;

      // All reads complete — begin writes
      const revokedUids: string[] = [];
      for (const doc of allUserIdentitiesSnap.docs) {
        const identity = doc.data() as AuthIdentityRecord;
        if (identity.firebaseUid !== input.firebaseUid && identity.status === 'ACTIVE') {
          tx.update(doc.ref, {
            status: 'MOVED',
            movedTo: input.firebaseUid,
            updatedAt: input.nowIso,
          });
          revokedUids.push(identity.firebaseUid);
        }
      }

      tx.set(targetIdentityRef, {
        firebaseUid: input.firebaseUid,
        userId: ownerUserId,
        provider: 'google.com',
        status: 'ACTIVE',
        updatedAt: input.nowIso,
      });

      if (activeKeySnap?.exists && activeKeyRef) {
        tx.update(activeKeyRef, {
          status: 'REVOKED',
          revokedAt: input.nowIso,
          expiresAt: new Date(Date.parse(input.nowIso) + 30 * 86_400_000).toISOString(),
        });
      }

      if (secData.activeRecoveryKeyId !== null || secData.activePepperKeyVersion !== null) {
        tx.update(secRef, {
          activeRecoveryKeyId: null,
          activePepperKeyVersion: null,
        });
      }

      const eventId = randomUUID();
      const eventRecord: SecurityEventDto = {
        id: eventId,
        type: 'RECOVERED_BY_APPROVED_GOOGLE',
        occurredAt: input.nowIso,
        expiresAt: new Date(Date.parse(input.nowIso) + 90 * 86_400_000).toISOString(),
      };
      tx.set(userRef.collection('securityEvents').doc(eventId), eventRecord);

      return { userId: ownerUserId, revokedUids };
    });
  }

  async rotateRecoveryKey(input: {
    userId: string;
    keyId: string;
    hmacDigest: string;
    pepperKeyVersion: string;
    nowIso: string;
    revokedTtlIso: string;
  }): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const userRef = this.db.collection('users').doc(input.userId);
      const secRef = userRef.collection('security').doc('current');
      const [userSnap, secSnap] = await Promise.all([tx.get(userRef), tx.get(secRef)]);

      if (!userSnap.exists || !secSnap.exists) {
        throw new AppHttpError('USER_NOT_FOUND', 404, '사용자 계정을 찾을 수 없습니다.');
      }

      const user = userSnap.data() as UserDto;
      if (user.status !== 'ACTIVE') {
        throw new AppHttpError(
          'ACCOUNT_NOT_ACTIVE',
          403,
          '활성 상태의 계정에서만 복구키를 발급할 수 있습니다.',
        );
      }

      const secData = secSnap.data() as StoredSecurityDoc;
      const prevKeyRef = secData.activeRecoveryKeyId
        ? this.db.collection('recoveryVerifiers').doc(secData.activeRecoveryKeyId)
        : null;
      const prevKeySnap = prevKeyRef ? await tx.get(prevKeyRef) : null;

      // Writes
      if (prevKeyRef && prevKeySnap?.exists) {
        tx.update(prevKeyRef, {
          status: 'REVOKED',
          revokedAt: input.nowIso,
          expiresAt: input.revokedTtlIso,
        });
      }

      const newVerifier: RecoveryVerifierRecord = {
        keyId: input.keyId,
        userId: input.userId,
        hmacDigest: input.hmacDigest,
        pepperKeyVersion: input.pepperKeyVersion,
        status: 'ACTIVE',
        createdAt: input.nowIso,
      };
      tx.set(this.db.collection('recoveryVerifiers').doc(input.keyId), newVerifier);
      tx.update(secRef, {
        activeRecoveryKeyId: input.keyId,
        activePepperKeyVersion: input.pepperKeyVersion,
      });

      const eventId = randomUUID();
      const eventRecord: SecurityEventDto = {
        id: eventId,
        type: 'RECOVERY_KEY_ROTATED',
        occurredAt: input.nowIso,
        expiresAt: new Date(Date.parse(input.nowIso) + 90 * 86_400_000).toISOString(),
      };
      tx.set(userRef.collection('securityEvents').doc(eventId), eventRecord);
    });
  }

  async getRecoveryVerifier(keyId: string): Promise<RecoveryVerifierRecord | null> {
    const snap = await this.db.collection('recoveryVerifiers').doc(keyId).get();
    if (!snap.exists) {
      return null;
    }
    return snap.data() as RecoveryVerifierRecord;
  }

  async checkAndIncrementRecoveryRateLimit(input: {
    bucketKey: string;
    maxAttempts: number;
    windowMs: number;
    nowIso: string;
  }): Promise<{ allowed: boolean; retryAfterSec: number }> {
    const nowMs = Date.parse(input.nowIso);
    const bucketRef = this.db.collection('recoveryRateLimits').doc(input.bucketKey);

    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(bucketRef);
      const data = snap.exists
        ? (snap.data() as { count: number; windowStartMs: number; expiresAt: string })
        : null;

      if (!data || nowMs - data.windowStartMs >= input.windowMs) {
        tx.set(bucketRef, {
          count: 1,
          windowStartMs: nowMs,
          expiresAt: new Date(nowMs + 86_400_000).toISOString(),
        });
        return { allowed: true, retryAfterSec: 0 };
      }

      if (data.count >= input.maxAttempts) {
        const remainingMs = Math.max(1000, input.windowMs - (nowMs - data.windowStartMs));
        return { allowed: false, retryAfterSec: Math.ceil(remainingMs / 1000) };
      }

      tx.update(bucketRef, { count: data.count + 1 });
      return { allowed: true, retryAfterSec: 0 };
    });
  }

  async createRecoverySession(input: {
    sessionId: string;
    verifierId: string;
    userId: string;
    proofChallenge: string;
    nowIso: string;
    expiresAtIso: string;
  }): Promise<void> {
    const sessionDoc: StoredRecoverySessionDoc = {
      sessionId: input.sessionId,
      verifierId: input.verifierId,
      userId: input.userId,
      proofChallenge: input.proofChallenge,
      status: 'ISSUED',
      createdAt: input.nowIso,
      expiresAt: input.expiresAtIso,
    };
    await this.db.collection('recoverySessions').doc(input.sessionId).set(sessionDoc);
  }

  async rebindIdentityD3(input: {
    sessionId: string;
    proofVerifierHash: string;
    newFirebaseUid: string;
    nowIso: string;
    revokedTtlIso: string;
  }): Promise<{ userId: string; previousUids: string[] }> {
    return this.db.runTransaction(async (tx) => {
      const sessionRef = this.db.collection('recoverySessions').doc(input.sessionId);
      const newIdentityRef = this.db.collection('authIdentities').doc(input.newFirebaseUid);

      const [sessionSnap, newIdentitySnap] = await Promise.all([
        tx.get(sessionRef),
        tx.get(newIdentityRef),
      ]);

      if (!sessionSnap.exists) {
        throw new AppHttpError(
          'RECOVERY_SESSION_INVALID',
          401,
          '유효하지 않거나 만료된 복구 세션입니다.',
        );
      }

      const session = sessionSnap.data() as StoredRecoverySessionDoc;
      if (
        session.status !== 'ISSUED' ||
        session.expiresAt <= input.nowIso ||
        !constantTimeHexEqual(session.proofChallenge, input.proofVerifierHash)
      ) {
        throw new AppHttpError(
          'RECOVERY_SESSION_INVALID',
          401,
          '유효하지 않거나 만료된 복구 세션입니다.',
        );
      }

      if (newIdentitySnap.exists) {
        throw new AppHttpError(
          'NEW_UID_ALREADY_BOUND',
          409,
          '새 익명 세션이 이미 다른 계정에 연결되어 있습니다.',
        );
      }

      const verifierRef = this.db.collection('recoveryVerifiers').doc(session.verifierId);
      const userRef = this.db.collection('users').doc(session.userId);
      const secRef = userRef.collection('security').doc('current');
      const activeIdentitiesQuery = this.db
        .collection('authIdentities')
        .where('userId', '==', session.userId)
        .where('status', '==', 'ACTIVE');

      const [verifierSnap, userSnap, secSnap, activeIdentitiesSnap] = await Promise.all([
        tx.get(verifierRef),
        tx.get(userRef),
        tx.get(secRef),
        tx.get(activeIdentitiesQuery),
      ]);

      if (!verifierSnap.exists) {
        throw new AppHttpError('RECOVERY_KEY_REVOKED', 401, '유효하지 않은 복구키입니다.');
      }
      const verifier = verifierSnap.data() as RecoveryVerifierRecord;
      if (verifier.status !== 'ACTIVE' || verifier.userId !== session.userId) {
        throw new AppHttpError('RECOVERY_KEY_REVOKED', 401, '이미 사용되었거나 폐기된 복구키입니다.');
      }

      if (!userSnap.exists) {
        throw new AppHttpError('ACCOUNT_NOT_ACTIVE', 403, '복구할 수 없는 계정입니다.');
      }
      const user = userSnap.data() as UserDto;
      if (user.status !== 'ACTIVE') {
        throw new AppHttpError('ACCOUNT_NOT_ACTIVE', 403, '복구할 수 없는 계정 상태입니다.');
      }

      // All reads complete — begin writes
      const previousUids: string[] = [];
      for (const doc of activeIdentitiesSnap.docs) {
        const identity = doc.data() as AuthIdentityRecord;
        tx.update(doc.ref, {
          status: 'MOVED',
          movedTo: input.newFirebaseUid,
          updatedAt: input.nowIso,
        });
        previousUids.push(identity.firebaseUid);
      }

      tx.set(newIdentityRef, {
        firebaseUid: input.newFirebaseUid,
        userId: session.userId,
        provider: 'anonymous',
        status: 'ACTIVE',
        updatedAt: input.nowIso,
      });

      tx.update(sessionRef, { status: 'COMPLETED' });
      tx.update(verifierRef, {
        status: 'REVOKED',
        revokedAt: input.nowIso,
        expiresAt: input.revokedTtlIso,
      });

      if (secSnap.exists) {
        tx.update(secRef, {
          activeRecoveryKeyId: null,
          activePepperKeyVersion: null,
        });
      }

      const eventId = randomUUID();
      const eventRecord: SecurityEventDto = {
        id: eventId,
        type: 'RECOVERED_TO_NEW_SIGN_IN',
        occurredAt: input.nowIso,
        expiresAt: new Date(Date.parse(input.nowIso) + 90 * 86_400_000).toISOString(),
      };
      tx.set(userRef.collection('securityEvents').doc(eventId), eventRecord);

      return { userId: session.userId, previousUids };
    });
  }

  async enqueueDeletion(
    userId: string,
    requestedAt: string,
    statusReceiptHash?: string | undefined,
  ): Promise<{ job: DeletionJobDto; affectedUids: string[]; created: boolean }> {
    return this.db.runTransaction(async (tx) => {
      const userRef = this.db.collection('users').doc(userId);
      const secRef = userRef.collection('security').doc('current');
      const jobRef = this.db.collection('deletionJobs').doc(userId);
      const identitiesQuery = this.db
        .collection('authIdentities')
        .where('userId', '==', userId);

      const [userSnap, secSnap, jobSnap, identitiesSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(secRef),
        tx.get(jobRef),
        tx.get(identitiesQuery),
      ]);

      if (!userSnap.exists) {
        throw new AppHttpError('USER_NOT_FOUND', 404, '삭제할 계정을 찾을 수 없습니다.');
      }

      const user = userSnap.data() as UserDto;
      const secData = secSnap.exists ? (secSnap.data() as StoredSecurityDoc) : null;
      const activeKeyRef = secData?.activeRecoveryKeyId
        ? this.db.collection('recoveryVerifiers').doc(secData.activeRecoveryKeyId)
        : null;
      const activeKeySnap = activeKeyRef ? await tx.get(activeKeyRef) : null;

      const affectedUids = identitiesSnap.docs.map(
        (doc) => (doc.data() as AuthIdentityRecord).firebaseUid,
      );

      if (jobSnap.exists) {
        return { job: jobSnap.data() as DeletionJobDto, affectedUids, created: false };
      }

      // Writes
      for (const doc of identitiesSnap.docs) {
        const identity = doc.data() as AuthIdentityRecord;
        if (identity.status !== 'DELETING') {
          tx.update(doc.ref, { status: 'DELETING', updatedAt: requestedAt });
        }
      }

      tx.update(userRef, {
        status: 'DELETING',
        updatedAt: requestedAt,
        revision: user.revision + 1,
      });

      if (activeKeyRef && activeKeySnap?.exists) {
        tx.update(activeKeyRef, {
          status: 'REVOKED',
          revokedAt: requestedAt,
          expiresAt: new Date(Date.parse(requestedAt) + 30 * 86_400_000).toISOString(),
        });
      }

      if (secSnap.exists && secData?.activeRecoveryKeyId) {
        tx.update(secRef, {
          activeRecoveryKeyId: null,
          activePepperKeyVersion: null,
        });
      }

      const job: DeletionJobDto = {
        userId,
        status: 'LOCKED_DELETING',
        step: 'LOCKED_DELETING',
        attempts: 0,
        fencingToken: 1,
        nextAttemptAt: requestedAt,
      };
      tx.set(jobRef, {
        ...job,
        ...(statusReceiptHash ? { statusReceiptHash } : {}),
      });

      const eventId = randomUUID();
      const eventRecord: SecurityEventDto = {
        id: eventId,
        type: 'DELETION_REQUESTED',
        occurredAt: requestedAt,
        expiresAt: new Date(Date.parse(requestedAt) + 30 * 86_400_000).toISOString(),
      };
      tx.set(userRef.collection('securityEvents').doc(eventId), eventRecord);

      return { job, affectedUids, created: true };
    });
  }

  async getDeletionJob(userId: string): Promise<DeletionJobDto | null> {
    const snap = await this.db.collection('deletionJobs').doc(userId).get();
    if (!snap.exists) {
      return null;
    }
    return snap.data() as DeletionJobDto;
  }

  async getDeletionJobByReceiptHash(statusReceiptHash: string): Promise<DeletionJobDto | null> {
    const snap = await this.db
      .collection('deletionJobs')
      .where('statusReceiptHash', '==', statusReceiptHash)
      .limit(1)
      .get();
    const doc = snap.docs[0];
    if (!doc) {
      return null;
    }
    const raw = doc.data() as DeletionJobDto & { statusReceiptHash?: unknown };
    return {
      userId: raw.userId,
      status: raw.status,
      step: raw.step,
      attempts: raw.attempts,
      fencingToken: raw.fencingToken,
      nextAttemptAt: raw.nextAttemptAt,
      ...(typeof raw.lastError === 'string' ? { lastError: raw.lastError } : {}),
      ...(typeof raw.completedAt === 'string' ? { completedAt: raw.completedAt } : {}),
      ...(typeof raw.expiresAt === 'string' ? { expiresAt: raw.expiresAt } : {}),
    };
  }

  async listDeletionJobs(statuses?: readonly DeletionStep[] | undefined): Promise<DeletionJobDto[]> {
    const col = this.db.collection('deletionJobs');
    const snap =
      statuses && statuses.length > 0
        ? await col.where('status', 'in', [...statuses]).limit(100).get()
        : await col.limit(100).get();
    return snap.docs.map((doc) => doc.data() as DeletionJobDto);
  }

  async acquireDueLease(
    workerId: string,
    nowIso: string,
    leaseMs: number,
  ): Promise<DeletionJobLease | null> {
    return this.db.runTransaction(async (tx) => {
      const dueSnap = await tx.get(
        this.db
          .collection('deletionJobs')
          .where('status', 'in', ['LOCKED_DELETING', 'RETRY_WAIT'])
          .where('nextAttemptAt', '<=', nowIso)
          .limit(5),
      );

      for (const doc of dueSnap.docs) {
        const job = doc.data() as DeletionJobDto & { leaseExpiresAt?: string };
        if (job.leaseExpiresAt && job.leaseExpiresAt > nowIso) {
          continue;
        }
        const nextToken = job.fencingToken + 1;
        tx.update(doc.ref, {
          fencingToken: nextToken,
          attempts: job.attempts + 1,
          leaseOwner: workerId,
          leaseExpiresAt: new Date(Date.parse(nowIso) + leaseMs).toISOString(),
        });

        return {
          jobId: job.userId,
          userId: job.userId,
          leaseOwner: workerId,
          fencingToken: nextToken,
        };
      }
      return null;
    });
  }

  async advanceCheckpoint(
    lease: DeletionJobLease,
    nextStep: DeletionStep,
    statePatch: Record<string, unknown>,
  ): Promise<void> {
    await this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('deletionJobs').doc(lease.userId);
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new AppHttpError('DELETION_JOB_NOT_FOUND', 404, '삭제 작업을 찾을 수 없습니다.');
      }
      const job = snap.data() as DeletionJobDto;
      if (job.fencingToken !== lease.fencingToken) {
        throw new AppHttpError('LEASE_CONFLICT', 409, '삭제 작업 lease 토큰이 일치하지 않습니다.');
      }
      tx.update(ref, {
        ...statePatch,
        step: nextStep,
        status: nextStep,
        ...(nextStep === 'COMPLETE'
          ? {
              leaseOwner: FieldValue.delete(),
              leaseExpiresAt: FieldValue.delete(),
            }
          : {}),
      });
    });
  }

  async markRetryOrAlert(
    lease: DeletionJobLease,
    errorMessage: string,
    nextAttemptAt: string,
    maxAttempts: number,
  ): Promise<DeletionJobDto> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('deletionJobs').doc(lease.userId);
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new AppHttpError('DELETION_JOB_NOT_FOUND', 404, '삭제 작업을 찾을 수 없습니다.');
      }
      const job = snap.data() as DeletionJobDto;
      if (job.fencingToken !== lease.fencingToken) {
        throw new AppHttpError('LEASE_CONFLICT', 409, '삭제 작업 lease 토큰이 일치하지 않습니다.');
      }
      const exhausted = job.attempts >= maxAttempts;
      const nextStep: DeletionStep = exhausted ? 'FAILED_ALERT' : 'RETRY_WAIT';
      tx.update(ref, {
        status: nextStep,
        step: nextStep,
        nextAttemptAt,
        lastError: errorMessage,
        leaseOwner: FieldValue.delete(),
        leaseExpiresAt: FieldValue.delete(),
      });
      return {
        ...job,
        status: nextStep,
        step: nextStep,
        nextAttemptAt,
        lastError: errorMessage,
      };
    });
  }

  async resumeJob(userId: string, nowIso: string): Promise<DeletionJobDto> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('deletionJobs').doc(userId);
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new AppHttpError('DELETION_JOB_NOT_FOUND', 404, '삭제 작업을 찾을 수 없습니다.');
      }
      const job = snap.data() as DeletionJobDto;
      if (job.status === 'COMPLETE') {
        throw new AppHttpError('DELETION_ALREADY_COMPLETE', 409, '이미 완료된 삭제 작업입니다.');
      }
      tx.update(ref, {
        status: 'RETRY_WAIT',
        step: 'RETRY_WAIT',
        attempts: 0,
        nextAttemptAt: nowIso,
        lastError: FieldValue.delete(),
        leaseOwner: FieldValue.delete(),
        leaseExpiresAt: FieldValue.delete(),
      });
      return {
        userId: job.userId,
        status: 'RETRY_WAIT',
        step: 'RETRY_WAIT',
        attempts: 0,
        fencingToken: job.fencingToken,
        nextAttemptAt: nowIso,
      };
    });
  }

  async collectDeletionInventory(userId: string): Promise<DeletionInventory> {
    const userRef = this.db.collection('users').doc(userId);
    const [identitiesSnap, subcols, userSnap] = await Promise.all([
      this.db.collection('authIdentities').where('userId', '==', userId).get(),
      userRef.listCollections(),
      userRef.get(),
    ]);

    const affectedUids = identitiesSnap.docs.map(
      (doc) => (doc.data() as AuthIdentityRecord).firebaseUid,
    );
    let estimatedDocs = identitiesSnap.size + (userSnap.exists ? 1 : 0);
    for (const subcol of subcols) {
      const countSnap = await subcol.count().get();
      estimatedDocs += countSnap.data().count;
    }

    return {
      affectedUids,
      subcollections: subcols.map((c) => c.id),
      estimatedDocs,
    };
  }

  private async deleteCollectionDocsInBatches(
    colRef: FirebaseFirestore.CollectionReference,
  ): Promise<number> {
    let deleted = 0;
    while (true) {
      const snap = await colRef.limit(200).get();
      if (snap.empty) {
        break;
      }
      const batch = this.db.batch();
      for (const doc of snap.docs) {
        batch.delete(doc.ref);
      }
      await batch.commit();
      deleted += snap.size;
    }
    return deleted;
  }

  private async deleteQueryDocsInBatches(query: FirebaseFirestore.Query): Promise<number> {
    let deleted = 0;
    while (true) {
      const snap = await query.limit(200).get();
      if (snap.empty) {
        break;
      }
      const batch = this.db.batch();
      for (const doc of snap.docs) {
        batch.delete(doc.ref);
      }
      await batch.commit();
      deleted += snap.size;
    }
    return deleted;
  }

  async purgeUserSubcollectionsAndData(userId: string): Promise<{ deletedDocs: number }> {
    const userRef = this.db.collection('users').doc(userId);
    const subcols = await userRef.listCollections();
    let deletedDocs = 0;
    for (const subcol of subcols) {
      deletedDocs += await this.deleteCollectionDocsInBatches(subcol);
    }
    deletedDocs += await this.deleteQueryDocsInBatches(
      this.db.collection('serverOutbox').where('userId', '==', userId),
    );
    return { deletedDocs };
  }

  async purgeAuthMappingsAndUserRoot(userId: string): Promise<{ deletedMappings: number }> {
    let deletedMappings = 0;
    deletedMappings += await this.deleteQueryDocsInBatches(
      this.db.collection('authIdentities').where('userId', '==', userId),
    );
    deletedMappings += await this.deleteQueryDocsInBatches(
      this.db.collection('recoveryVerifiers').where('userId', '==', userId),
    );
    deletedMappings += await this.deleteQueryDocsInBatches(
      this.db.collection('recoverySessions').where('userId', '==', userId),
    );
    const userRef = this.db.collection('users').doc(userId);
    const userSnap = await userRef.get();
    if (userSnap.exists) {
      await userRef.delete();
      deletedMappings += 1;
    }
    return { deletedMappings };
  }

  async verifyUserPurged(userId: string): Promise<{ clean: boolean; remainingPaths: string[] }> {
    const remainingPaths: string[] = [];
    const userRef = this.db.collection('users').doc(userId);
    const [userSnap, subcols, identitiesSnap, verifiersSnap, sessionsSnap, outboxSnap] =
      await Promise.all([
        userRef.get(),
        userRef.listCollections(),
        this.db.collection('authIdentities').where('userId', '==', userId).limit(1).get(),
        this.db.collection('recoveryVerifiers').where('userId', '==', userId).limit(1).get(),
        this.db.collection('recoverySessions').where('userId', '==', userId).limit(1).get(),
        this.db.collection('serverOutbox').where('userId', '==', userId).limit(1).get(),
      ]);

    if (userSnap.exists) {
      remainingPaths.push(`users/${userId}`);
    }
    for (const subcol of subcols) {
      const check = await subcol.limit(1).get();
      if (!check.empty) {
        remainingPaths.push(`users/${userId}/${subcol.id}`);
      }
    }
    if (!identitiesSnap.empty) {
      remainingPaths.push(`authIdentities?userId=${userId}`);
    }
    if (!verifiersSnap.empty) {
      remainingPaths.push(`recoveryVerifiers?userId=${userId}`);
    }
    if (!sessionsSnap.empty) {
      remainingPaths.push(`recoverySessions?userId=${userId}`);
    }
    if (!outboxSnap.empty) {
      remainingPaths.push(`serverOutbox?userId=${userId}`);
    }

    return {
      clean: remainingPaths.length === 0,
      remainingPaths,
    };
  }

  async recordDeletionTombstone(tombstone: DeletionTombstoneDto): Promise<void> {
    await this.db.collection('deletionTombstones').doc(tombstone.userId).set(tombstone);
  }

  async getDeletionTombstone(userId: string): Promise<DeletionTombstoneDto | null> {
    const snap = await this.db.collection('deletionTombstones').doc(userId).get();
    if (!snap.exists) {
      return null;
    }
    return snap.data() as DeletionTombstoneDto;
  }

  async runTtlCleanup(nowIso: string): Promise<TtlCleanupReportDto> {
    const deleteExpired = async (
      colName: string,
      predicate?: (data: Record<string, unknown>) => boolean,
    ): Promise<number> => {
      const snap = await this.db
        .collection(colName)
        .where('expiresAt', '<=', nowIso)
        .limit(200)
        .get();
      if (snap.empty) {
        return 0;
      }
      const batch = this.db.batch();
      let count = 0;
      for (const doc of snap.docs) {
        const data = doc.data() as Record<string, unknown>;
        if (!predicate || predicate(data)) {
          batch.delete(doc.ref);
          count += 1;
        }
      }
      if (count > 0) {
        await batch.commit();
      }
      return count;
    };

    const [
      deletedRecoverySessions,
      deletedRateLimits,
      deletedRevokedVerifiers,
      deletedCompletedDeletionJobs,
      deletedExpiredOutbox,
    ] = await Promise.all([
      deleteExpired('recoverySessions'),
      deleteExpired('recoveryRateLimits'),
      deleteExpired('recoveryVerifiers', (data) => data['status'] === 'REVOKED'),
      deleteExpired('deletionJobs', (data) => data['status'] === 'COMPLETE'),
      deleteExpired('serverOutbox'),
    ]);

    return {
      executedAt: nowIso,
      deletedRecoverySessions,
      deletedRateLimits,
      deletedRevokedVerifiers,
      deletedCompletedDeletionJobs,
      deletedExpiredOutbox,
    };
  }
}
