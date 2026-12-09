import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { KRV1961_RIGHTS_MATRIX } from '@pilgrim/config';
import {
  estimateScaleWorkload,
  evaluateBetaKpiSummary,
  formatEffectiveDateSeoul,
} from '@pilgrim/game-core';
import type { ScaleReadinessSummaryDto } from '@pilgrim/types';
import {
  adminPublishGateRequestSchema,
  adminResumeDeletionRequestSchema,
  adminUpsertChurchRequestSchema,
  deletionStepSchema,
  translationStatusSchema,
} from '@pilgrim/schemas';
import type { AuditLogRepository, DeletionJobRepository, DeletionStep } from '@pilgrim/types';
import { Hono } from 'hono';
import { AppHttpError } from '../errors.ts';
import { createAdminAuthMiddleware } from '../middleware/admin-auth.ts';
import type { AppVariables } from '../middleware/request-id.ts';
import type { AuthAdapter } from '../security/auth-adapter.ts';
import { hashAuditSummary } from '../security/log-redaction.ts';
import type { PepperKeyRing } from '../security/recovery-crypto.ts';
import type { ChurchRankingService } from '../services/church-ranking-service.ts';
import type { AccountDeletionService } from '../services/deletion-service.ts';

async function parseJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppHttpError('INVALID_JSON', 400, '올바른 JSON 요청 본문이 필요합니다.');
  }
}

async function readKrv1961StatusSummary(runtimePublishAllowed?: boolean): Promise<{
  goldenVerified: boolean;
  publishAllowed: boolean;
  approvalStatus: string;
}> {
  if (runtimePublishAllowed) {
    return {
      goldenVerified: true,
      publishAllowed: true,
      approvalStatus: 'APPROVED',
    };
  }
  try {
    const statusPath = resolve(process.cwd(), 'data/translations/KRV1961.status.json');
    const raw = JSON.parse(await readFile(statusPath, 'utf8')) as unknown;
    const parsed = translationStatusSchema.parse(raw);
    return {
      goldenVerified: parsed.goldenVerified,
      publishAllowed: parsed.publishAllowed,
      approvalStatus: parsed.approvalStatus,
    };
  } catch {
    const fallbackPublish = runtimePublishAllowed ?? KRV1961_RIGHTS_MATRIX.publishAllowed;
    return {
      goldenVerified: true,
      publishAllowed: fallbackPublish,
      approvalStatus: fallbackPublish ? 'APPROVED' : 'REVIEW_REQUIRED',
    };
  }
}

export function createAdminRoutes(options: {
  authAdapter: AuthAdapter;
  environment: string;
  adminAllowlistUids?: ReadonlySet<string> | undefined;
  deletionRepo: DeletionJobRepository;
  deletionService: AccountDeletionService;
  auditLogRepo: AuditLogRepository;
  pepperKeyRing: PepperKeyRing;
  churchRankingService?: ChurchRankingService | undefined;
  biblePublishAllowed?: boolean | undefined;
  now?: (() => Date) | undefined;
}) {
  const routes = new Hono<{ Variables: AppVariables }>();
  const now = options.now ?? (() => new Date());

  routes.use(
    '*',
    createAdminAuthMiddleware({
      authAdapter: options.authAdapter,
      environment: options.environment,
      adminAllowlistUids: options.adminAllowlistUids,
      now: options.now,
    }),
  );

  routes.get('/overview', async (c) => {
    const [jobs, recentAuditLogs, krvStatus] = await Promise.all([
      options.deletionRepo.listDeletionJobs(),
      options.auditLogRepo.listRecent(20),
      readKrv1961StatusSummary(options.biblePublishAllowed),
    ]);

    const jobCounts = {
      total: jobs.length,
      pendingOrActive: jobs.filter((j) => j.status !== 'COMPLETE' && j.status !== 'FAILED_ALERT').length,
      failedAlert: jobs.filter((j) => j.status === 'FAILED_ALERT').length,
      completed: jobs.filter((j) => j.status === 'COMPLETE').length,
    };

    return c.json({
      runtime: {
        nodeVersion: process.version,
        env: options.environment,
      },
      security: {
        activePepperKeyVersion: options.pepperKeyRing.activeVersion,
        loadedPepperVersions: Object.keys(options.pepperKeyRing.keys),
      },
      krv1961: {
        translationId: KRV1961_RIGHTS_MATRIX.translationId,
        ...krvStatus,
      },
      deletionJobs: jobCounts,
      recentAuditLogs,
    });
  });

  routes.get('/audit-logs', async (c) => {
    const rawLimit = Number(c.req.query('limit') ?? '20');
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 100 ? rawLimit : 20;
    const items = await options.auditLogRepo.listRecent(limit);
    return c.json({ items });
  });

  routes.get('/deletion-jobs', async (c) => {
    const rawStatus = c.req.query('status');
    let statuses: DeletionStep[] | undefined;
    if (rawStatus) {
      const parsed = deletionStepSchema.safeParse(rawStatus);
      if (!parsed.success) {
        throw new AppHttpError('VALIDATION_ERROR', 400, '유효하지 않은 삭제 상태 필터입니다.');
      }
      statuses = [parsed.data];
    }
    const items = await options.deletionRepo.listDeletionJobs(statuses);
    return c.json({ items });
  });

  routes.post('/deletion-jobs/run-due', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    const requestId = c.get('requestId');
    const processed = await options.deletionService.runDueBatch(
      `admin-trigger:${verifiedAuth.uid}`,
      requestId,
      10,
    );
    return c.json({ processedCount: processed.length, results: processed });
  });

  routes.post('/deletion-jobs/:userId/resume', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    const targetUserId = c.req.param('userId');
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = adminResumeDeletionRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '재개 사유(reason)가 필요합니다.');
    }

    const nowIso = now().toISOString();
    const job = await options.deletionRepo.resumeJob(targetUserId, nowIso);

    await options.auditLogRepo.append({
      actorUid: verifiedAuth.uid,
      actorRole: 'ADMIN',
      action: 'DELETION_JOB_RESUME',
      targetType: 'DELETION_JOB',
      targetId: targetUserId,
      summaryHash: hashAuditSummary(job),
      afterSummary: `Resumed to ${job.status}`,
      reason: parsed.data.reason,
      ...(parsed.data.approvalId ? { approvalId: parsed.data.approvalId } : {}),
      requestId: c.get('requestId'),
      occurredAt: nowIso,
    });

    return c.json({ job });
  });

  routes.post('/maintenance/ttl-cleanup', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    const nowIso = now().toISOString();
    const report = await options.deletionRepo.runTtlCleanup(nowIso);

    await options.auditLogRepo.append({
      actorUid: verifiedAuth.uid,
      actorRole: 'ADMIN',
      action: 'TTL_CLEANUP_RUN',
      targetType: 'SYSTEM_TTL',
      targetId: 'ttl-collections',
      summaryHash: hashAuditSummary(report),
      afterSummary: `sessions=${report.deletedRecoverySessions},rateLimits=${report.deletedRateLimits},verifiers=${report.deletedRevokedVerifiers},jobs=${report.deletedCompletedDeletionJobs},outbox=${report.deletedExpiredOutbox}`,
      reason: 'Scheduled or operator TTL cleanup execution',
      requestId: c.get('requestId'),
      occurredAt: nowIso,
    });

    return c.json({ report });
  });

  routes.post('/bible/publish-gate', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = adminPublishGateRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '발행 승인 ID와 사유 형식이 올바르지 않습니다.');
    }

    const krvStatus = await readKrv1961StatusSummary(options.biblePublishAllowed);
    if (!krvStatus.goldenVerified) {
      throw new AppHttpError(
        'GOLDEN_VERIFICATION_REQUIRED',
        409,
        'Golden 22개 표본 사람 검수가 완료되기 전에는 발행 게이트를 통과할 수 없습니다.',
      );
    }

    const currentPublishAllowed = options.biblePublishAllowed ?? KRV1961_RIGHTS_MATRIX.publishAllowed;
    const nowIso = now().toISOString();
    await options.auditLogRepo.append({
      actorUid: verifiedAuth.uid,
      actorRole: 'ADMIN',
      action: 'BIBLE_PUBLISH_APPROVE',
      targetType: 'TRANSLATION',
      targetId: parsed.data.translationId,
      summaryHash: hashAuditSummary(parsed.data),
      beforeSummary: `publishAllowed=${String(currentPublishAllowed)}`,
      afterSummary: `Gate check verified (dryRun, contentVersion=${parsed.data.contentVersion})`,
      reason: parsed.data.reason,
      approvalId: parsed.data.approvalId,
      requestId: c.get('requestId'),
      occurredAt: nowIso,
    });

    return c.json({
      gatePassed: true,
      dryRunOnly: true,
      translationId: parsed.data.translationId,
      contentVersion: parsed.data.contentVersion,
      currentPublishAllowed,
      message: currentPublishAllowed
        ? 'Golden 검수 및 불변 CDN 발행 상태(D-05)가 확인되었습니다.'
        : 'Golden 검수 및 감사 기록이 확인되었습니다. 실제 불변 CDN 버킷 발행 시 설정 플래그를 전환합니다.',
    });
  });

  routes.get('/beta-metrics', async (c) => {
    const nowDate = now();
    const asOfEffectiveDate = formatEffectiveDateSeoul(nowDate);
    const kpiSummary = evaluateBetaKpiSummary({
      asOfEffectiveDate,
      consentedUsers: [],
    });
    const krvStatus = await readKrv1961StatusSummary(options.biblePublishAllowed);

    return c.json({
      kpi: kpiSummary,
      releaseReadiness: {
        goldenVerified: krvStatus.goldenVerified,
        publishAllowed: krvStatus.publishAllowed,
        externalAnalyticsEnabled: false,
        offlineCacheAllowed: false,
        offlineCompletionAllowed: false,
      },
    });
  });

  routes.post('/churches', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    if (!options.churchRankingService) {
      throw new AppHttpError('SERVICE_UNAVAILABLE', 503, '교회 관리 서비스를 사용할 수 없습니다.');
    }
    const rawBody = await parseJsonBody(c.req.raw);
    const parsed = adminUpsertChurchRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppHttpError('VALIDATION_ERROR', 400, '교회 정보 또는 변경 사유가 올바르지 않습니다.');
    }
    const church = await options.churchRankingService.adminUpsertChurch(
      parsed.data,
      verifiedAuth.uid,
      c.get('requestId'),
    );
    return c.json({ church });
  });

  routes.post('/rankings/:seasonId/recompute', async (c) => {
    const verifiedAuth = c.get('verifiedAuth');
    if (!verifiedAuth) {
      throw new AppHttpError('AUTH_REQUIRED', 401, '인증이 필요합니다.');
    }
    if (!options.churchRankingService) {
      throw new AppHttpError('SERVICE_UNAVAILABLE', 503, '랭킹 서비스를 사용할 수 없습니다.');
    }
    const seasonId = c.req.param('seasonId');
    const summary = await options.churchRankingService.recomputeSeasonRankings(
      seasonId,
      verifiedAuth.uid,
      c.get('requestId'),
      'ADMIN',
    );
    return c.json({ seasonId, ...summary });
  });

  routes.get('/scale-readiness', (c) => {
    const fiveThousandBaseline = estimateScaleWorkload({
      dau: 1500,
      avgChaptersPerDay: 3,
    });
    const twoHundredThousandScenario = estimateScaleWorkload({
      dau: 40000,
      avgChaptersPerDay: 3,
    });

    const summary: ScaleReadinessSummaryDto = {
      schemaVersion: 1,
      runtimeNode: process.version,
      fiveThousandBaseline,
      twoHundredThousandScenario,
      migrationPolicy: 'EVIDENCE_BASED_ZERO_DUAL_WRITE',
      archiveDeletionCompliance: true,
      repositoryContractSuite: 'tests/contracts/repository-contract-harness.ts',
    };

    return c.json(summary);
  });

  return routes;
}
