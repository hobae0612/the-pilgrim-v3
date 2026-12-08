import type {
  AuditLogRepository,
  DeletionJobRepository,
  DeletionStep,
} from '@pilgrim/types';
import { AppHttpError } from '../errors.ts';
import type { AuthAdapter } from '../security/auth-adapter.ts';
import { hashAuditSummary } from '../security/log-redaction.ts';
import { sha256Hex } from '../security/recovery-crypto.ts';

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_LEASE_MS = 60_000;
const COMPLETE_EVIDENCE_TTL_MS = 30 * 86_400_000;
const TOMBSTONE_TTL_MS = 180 * 86_400_000;

export interface AccountDeletionServiceOptions {
  deletionRepo: DeletionJobRepository;
  authAdapter: AuthAdapter;
  auditLogRepo: AuditLogRepository;
  maxAttempts?: number | undefined;
  leaseMs?: number | undefined;
  now?: (() => Date) | undefined;
  onBeforeStep?: ((step: DeletionStep, userId: string) => Promise<void> | void) | undefined;
  purgeExternalArtifacts?: ((userId: string) => Promise<void>) | undefined;
  purgeRankingLinks?: ((userId: string) => Promise<void>) | undefined;
}

/**
 * §23.1 7단계 비동기 계정 삭제 워커:
 * 1) REVOKE_CREDENTIALS (계정 비활성화/토큰 철회)
 * 2) INVENTORY (authIdentities 포함 대상 수집)
 * 3) PURGE_RANKING_LINKS (랭킹 기여/알림 토큰 연결 해제)
 * 4) PURGE_DATA (users 하위컬렉션 및 outbox 재귀 삭제)
 * 5) PURGE_EXTERNAL (업로드/내보내기/외부 아티팩트 정리)
 * 6) DELETE_AUTH_AND_MAPPING (Firebase Auth 사용자, authIdentities, 복구키, users 루트 삭제)
 * 7) VERIFY -> COMPLETE (잔존 검증 + tombstone 기록 + 완료 증빙 TTL)
 */
export class AccountDeletionService {
  private readonly deletionRepo: DeletionJobRepository;
  private readonly authAdapter: AuthAdapter;
  private readonly auditLogRepo: AuditLogRepository;
  private readonly maxAttempts: number;
  private readonly leaseMs: number;
  private readonly now: () => Date;
  private readonly onBeforeStep: ((step: DeletionStep, userId: string) => Promise<void> | void) | undefined;
  private readonly purgeExternalArtifacts: ((userId: string) => Promise<void>) | undefined;
  private readonly purgeRankingLinks: ((userId: string) => Promise<void>) | undefined;

  constructor(options: AccountDeletionServiceOptions) {
    this.deletionRepo = options.deletionRepo;
    this.authAdapter = options.authAdapter;
    this.auditLogRepo = options.auditLogRepo;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
    this.now = options.now ?? (() => new Date());
    this.onBeforeStep = options.onBeforeStep;
    this.purgeExternalArtifacts = options.purgeExternalArtifacts;
    this.purgeRankingLinks = options.purgeRankingLinks;
  }

  async processNextDueJob(
    workerId: string,
    requestId: string,
  ): Promise<{ processed: boolean; userId?: string; finalStatus?: DeletionStep }> {
    const nowDate = this.now();
    const nowIso = nowDate.toISOString();
    const lease = await this.deletionRepo.acquireDueLease(workerId, nowIso, this.leaseMs);
    if (!lease) {
      return { processed: false };
    }

    const { userId } = lease;
    try {
      const inventory = await this.deletionRepo.collectDeletionInventory(userId);
      const affectedUids = [...inventory.affectedUids];

      const runStepGuard = async (step: DeletionStep) => {
        if (this.onBeforeStep) {
          await this.onBeforeStep(step, userId);
        }
      };

      // Step 1: REVOKE_CREDENTIALS
      await runStepGuard('REVOKE_CREDENTIALS');
      await this.deletionRepo.advanceCheckpoint(lease, 'REVOKE_CREDENTIALS', {});
      for (const uid of affectedUids) {
        try {
          await this.authAdapter.disableUser(uid);
          await this.authAdapter.revokeRefreshTokens(uid);
        } catch (error) {
          const code = (error as { code?: unknown }).code;
          if (code !== 'auth/user-not-found') {
            throw error;
          }
        }
      }

      // Step 2: INVENTORY
      await runStepGuard('INVENTORY');
      await this.deletionRepo.advanceCheckpoint(lease, 'INVENTORY', {
        inventoryUidsCount: affectedUids.length,
        inventorySubcollections: inventory.subcollections,
      });

      // Step 3: PURGE_RANKING_LINKS
      await runStepGuard('PURGE_RANKING_LINKS');
      await this.deletionRepo.advanceCheckpoint(lease, 'PURGE_RANKING_LINKS', {});
      if (this.purgeRankingLinks) {
        await this.purgeRankingLinks(userId);
      }

      // Step 4: PURGE_DATA
      await runStepGuard('PURGE_DATA');
      await this.deletionRepo.advanceCheckpoint(lease, 'PURGE_DATA', {});
      const { deletedDocs } = await this.deletionRepo.purgeUserSubcollectionsAndData(userId);

      // Step 5: PURGE_EXTERNAL
      await runStepGuard('PURGE_EXTERNAL');
      await this.deletionRepo.advanceCheckpoint(lease, 'PURGE_EXTERNAL', {});
      if (this.purgeExternalArtifacts) {
        await this.purgeExternalArtifacts(userId);
      }

      // Step 6: DELETE_AUTH_AND_MAPPING
      await runStepGuard('DELETE_AUTH_AND_MAPPING');
      await this.deletionRepo.advanceCheckpoint(lease, 'DELETE_AUTH_AND_MAPPING', {});
      for (const uid of affectedUids) {
        await this.authAdapter.deleteUser(uid);
      }
      const { deletedMappings } = await this.deletionRepo.purgeAuthMappingsAndUserRoot(userId);

      // Step 7: VERIFY -> COMPLETE
      await runStepGuard('VERIFY');
      await this.deletionRepo.advanceCheckpoint(lease, 'VERIFY', {});
      const verification = await this.deletionRepo.verifyUserPurged(userId);
      if (!verification.clean) {
        throw new AppHttpError(
          'DELETION_RESIDUAL_FOUND',
          500,
          `삭제 잔존 경로가 확인되어 재시도가 필요합니다: ${verification.remainingPaths.join(', ')}`,
          { retryable: true },
        );
      }

      const completedDate = this.now();
      const completedAt = completedDate.toISOString();
      const jobExpiresAt = new Date(completedDate.getTime() + COMPLETE_EVIDENCE_TTL_MS).toISOString();
      const tombstoneExpiresAt = new Date(completedDate.getTime() + TOMBSTONE_TTL_MS).toISOString();

      await this.deletionRepo.recordDeletionTombstone({
        userId,
        jobId: lease.jobId,
        deletedAt: completedAt,
        affectedUidHashes: affectedUids.map((uid) => sha256Hex(uid)),
        expiresAt: tombstoneExpiresAt,
      });

      await this.deletionRepo.advanceCheckpoint(lease, 'COMPLETE', {
        completedAt,
        expiresAt: jobExpiresAt,
        deletedDocsCount: deletedDocs,
        deletedMappingsCount: deletedMappings,
      });

      await this.auditLogRepo.append({
        actorUid: workerId,
        actorRole: 'SYSTEM_WORKER',
        action: 'DELETION_JOB_COMPLETE',
        targetType: 'USER',
        targetId: userId,
        summaryHash: hashAuditSummary({
          deletedDocs,
          deletedMappings,
          affectedUidCount: affectedUids.length,
        }),
        afterSummary: `COMPLETE (docs=${deletedDocs}, mappings=${deletedMappings})`,
        reason: '7-step verified account deletion completed',
        requestId,
        occurredAt: completedAt,
      });

      return { processed: true, userId, finalStatus: 'COMPLETE' };
    } catch (error) {
      const currentJob = await this.deletionRepo.getDeletionJob(userId);
      const attempts = currentJob?.attempts ?? 1;
      const backoffSec = Math.min(3600, 30 * 2 ** Math.max(0, attempts - 1));
      const nextAttemptAt = new Date(this.now().getTime() + backoffSec * 1000).toISOString();
      const message = error instanceof Error ? error.message : 'DELETION_STEP_FAILED';
      const updated = await this.deletionRepo.markRetryOrAlert(
        lease,
        message,
        nextAttemptAt,
        this.maxAttempts,
      );
      return { processed: true, userId, finalStatus: updated.status };
    }
  }

  async runDueBatch(
    workerId: string,
    requestId: string,
    limit = 10,
  ): Promise<Array<{ userId: string; finalStatus: DeletionStep }>> {
    const results: Array<{ userId: string; finalStatus: DeletionStep }> = [];
    for (let i = 0; i < limit; i++) {
      const next = await this.processNextDueJob(workerId, requestId);
      if (!next.processed || !next.userId || !next.finalStatus) {
        break;
      }
      results.push({ userId: next.userId, finalStatus: next.finalStatus });
    }
    return results;
  }

  /**
   * §23.2 / §26.3 백업 복원 후 삭제 tombstone 재적용: 탈퇴 계정이 백업 복원으로 부활하지 않도록 차단한다.
   */
  async reapplyTombstoneAfterRestore(
    userId: string,
    requestId: string,
    actorUid: string,
  ): Promise<{ reapplied: boolean; deletedDocs: number; deletedMappings: number }> {
    const tombstone = await this.deletionRepo.getDeletionTombstone(userId);
    if (!tombstone) {
      return { reapplied: false, deletedDocs: 0, deletedMappings: 0 };
    }

    const inventory = await this.deletionRepo.collectDeletionInventory(userId);
    for (const uid of inventory.affectedUids) {
      await this.authAdapter.deleteUser(uid);
    }
    const { deletedDocs } = await this.deletionRepo.purgeUserSubcollectionsAndData(userId);
    const { deletedMappings } = await this.deletionRepo.purgeAuthMappingsAndUserRoot(userId);

    const nowIso = this.now().toISOString();
    await this.auditLogRepo.append({
      actorUid,
      actorRole: 'ADMIN',
      action: 'BACKUP_RESTORE_DRILL',
      targetType: 'DELETION_TOMBSTONE',
      targetId: userId,
      summaryHash: hashAuditSummary({ tombstone, deletedDocs, deletedMappings }),
      afterSummary: `Tombstone reapplied (docs=${deletedDocs}, mappings=${deletedMappings})`,
      reason: 'Reapplied deletion tombstone after backup restore drill',
      requestId,
      occurredAt: nowIso,
    });

    return { reapplied: true, deletedDocs, deletedMappings };
  }
}
