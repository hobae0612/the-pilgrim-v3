import { randomUUID } from 'node:crypto';
import { FirestoreAuditLogRepository } from './repositories/audit-log.ts';
import { FirestoreAccountAndDeletionRepository } from './repositories/firestore-account.ts';
import { FirebaseAdminAuthAdapter } from './security/auth-adapter.ts';
import { hashAuditSummary } from './security/log-redaction.ts';
import { AccountDeletionService } from './services/deletion-service.ts';

async function main() {
  const args = new Set(process.argv.slice(2));
  const runDue = args.has('--due');
  const runTtl = args.has('--ttl-cleanup');

  if (!runDue && !runTtl) {
    console.error('Usage: worker-cli --due | --ttl-cleanup');
    process.exitCode = 1;
    return;
  }

  const environment = process.env['PILGRIM_ENV'] ?? 'development';
  const authAdapter = new FirebaseAdminAuthAdapter({ environment });
  const deletionRepo = new FirestoreAccountAndDeletionRepository({ environment });
  const auditLogRepo = new FirestoreAuditLogRepository({ environment });
  const deletionService = new AccountDeletionService({
    deletionRepo,
    authAdapter,
    auditLogRepo,
  });

  const workerId = `worker:${process.pid}:${randomUUID().slice(0, 8)}`;
  const requestId = randomUUID();
  const output: Record<string, unknown> = {
    environment,
    nodeVersion: process.version,
    executedAt: new Date().toISOString(),
  };

  if (runDue) {
    const dueResults = await deletionService.runDueBatch(workerId, requestId, 20);
    output['deletionBatch'] = {
      processedCount: dueResults.length,
      statuses: dueResults.map((r) => r.finalStatus),
    };
  }

  if (runTtl) {
    const ttlReport = await deletionRepo.runTtlCleanup(new Date().toISOString());
    await auditLogRepo.append({
      actorUid: workerId,
      actorRole: 'SYSTEM_WORKER',
      action: 'TTL_CLEANUP_RUN',
      targetType: 'SYSTEM_TTL',
      targetId: 'scheduled-ttl-cleanup',
      summaryHash: hashAuditSummary(ttlReport),
      afterSummary: `sessions=${ttlReport.deletedRecoverySessions},rateLimits=${ttlReport.deletedRateLimits},verifiers=${ttlReport.deletedRevokedVerifiers},jobs=${ttlReport.deletedCompletedDeletionJobs},outbox=${ttlReport.deletedExpiredOutbox}`,
      reason: 'Scheduled P8 worker CLI --ttl-cleanup',
      requestId,
      occurredAt: ttlReport.executedAt,
    });
    output['ttlCleanup'] = ttlReport;
  }

  console.log(JSON.stringify(output));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'WORKER_CLI_FAILED');
  process.exitCode = 1;
});
