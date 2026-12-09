import {
  DEFAULT_OFFLINE_POLICY,
  DEFAULT_ONBOARDING_POLICY,
  ITEM_CATALOG_V1,
  KRV1961_RIGHTS_MATRIX,
  PILGRIMAGE_STAGES_V1,
  type ProgressScheme,
} from '@pilgrim/config';
import type {
  AccountRepository,
  AuditLogRepository,
  BibleDeliveryService,
  ChurchAndRankingRepository,
  DeletionJobRepository,
  HighlightRepository,
  ReadingRepository,
  ServerOutboxRepository,
} from '@pilgrim/types';
import { Hono } from 'hono';
import { AppHttpError } from './errors.ts';
import { parseAdminAllowlist } from './middleware/admin-auth.ts';
import { jsonError } from './middleware/error-handler.ts';
import { requestIdMiddleware, type AppVariables } from './middleware/request-id.ts';
import {
  createCorsAllowlistMiddleware,
  createRateLimitMiddleware,
  createRedactedRequestLoggerMiddleware,
  parseAllowedOrigins,
  type RateLimitOptions,
} from './middleware/security-ops.ts';
import {
  FirestoreAuditLogRepository,
  InMemoryAuditLogRepository,
} from './repositories/audit-log.ts';
import { FirestoreAccountAndDeletionRepository } from './repositories/firestore-account.ts';
import { FirestoreChurchAndRankingRepository } from './repositories/firestore-church-ranking.ts';
import { FirestoreHighlightRepository } from './repositories/firestore-highlight.ts';
import { FirestoreReadingRepository } from './repositories/firestore-reading.ts';
import { InMemoryAccountAndDeletionRepository } from './repositories/in-memory-account.ts';
import { InMemoryChurchAndRankingRepository } from './repositories/in-memory-church-ranking.ts';
import { InMemoryHighlightRepository } from './repositories/in-memory-highlight.ts';
import { InMemoryReadingRepository } from './repositories/in-memory-reading.ts';
import { createAccountRoutes } from './routes/account.ts';
import { createAdminRoutes } from './routes/admin.ts';
import { createBibleRoutes } from './routes/bible.ts';
import { createChurchRankingRoutes } from './routes/church-ranking.ts';
import { createHighlightRoutes } from './routes/highlights.ts';
import { createReadingRoutes } from './routes/reading.ts';
import { createRecoveryRoutes } from './routes/recovery.ts';
import {
  type AuthAdapter,
  FirebaseAdminAuthAdapter,
} from './security/auth-adapter.ts';
import { hashAuditSummary, redactSensitiveForLog } from './security/log-redaction.ts';
import { type PepperKeyRing, loadPepperKeyRing } from './security/recovery-crypto.ts';
import { AccountService } from './services/account-service.ts';
import {
  BibleDeliveryError,
  CdnBibleDeliveryService,
  LocalReviewBibleDeliveryService,
} from './services/bible-delivery.ts';
import { ArchiveService } from './services/archive-service.ts';
import { ChurchRankingService } from './services/church-ranking-service.ts';
import { AccountDeletionService } from './services/deletion-service.ts';
import { HighlightService } from './services/highlight-service.ts';
import { ReadingService } from './services/reading-service.ts';

export {
  AccountDeletionService,
  AppHttpError,
  ArchiveService,
  BibleDeliveryError,
  CdnBibleDeliveryService,
  ChurchRankingService,
  FirebaseAdminAuthAdapter,
  FirestoreAccountAndDeletionRepository,
  FirestoreAuditLogRepository,
  FirestoreChurchAndRankingRepository,
  FirestoreHighlightRepository,
  FirestoreReadingRepository,
  InMemoryAccountAndDeletionRepository,
  InMemoryAuditLogRepository,
  InMemoryChurchAndRankingRepository,
  InMemoryHighlightRepository,
  InMemoryReadingRepository,
  LocalReviewBibleDeliveryService,
  createCorsAllowlistMiddleware,
  createRateLimitMiddleware,
  createRedactedRequestLoggerMiddleware,
  hashAuditSummary,
  parseAllowedOrigins,
  redactSensitiveForLog,
};
export type { AuthAdapter, PepperKeyRing, RateLimitOptions };

export interface CreateAppOptions {
  environment?: string;
  dataDir?: string | undefined;
  bibleCdnBaseUrl?: string | undefined;
  biblePublishAllowed?: boolean | undefined;
  bibleDeliveryService?: BibleDeliveryService | undefined;
  allowedOrigins?: ReadonlySet<string> | readonly string[] | undefined;
  rateLimit?: RateLimitOptions | false | undefined;
  logSink?: ((entry: Record<string, unknown>) => void) | undefined;
  authAdapter?: AuthAdapter | undefined;
  accountRepository?: AccountRepository | undefined;
  deletionJobRepository?: DeletionJobRepository | undefined;
  auditLogRepository?: AuditLogRepository | undefined;
  churchRankingRepository?: ChurchAndRankingRepository | undefined;
  readingRepository?: ReadingRepository | undefined;
  highlightRepository?: HighlightRepository | undefined;
  outboxRepository?: ServerOutboxRepository | undefined;
  progressScheme?: ProgressScheme | undefined;
  enableServerOutbox?: boolean | undefined;
  pepperKeyRing?: PepperKeyRing | undefined;
  adminAllowlistUids?: ReadonlySet<string> | undefined;
  now?: (() => Date) | undefined;
}

function shouldUseFirebaseBackend(envName: string): boolean {
  return (
    envName === 'production' ||
    Boolean(process.env['FIRESTORE_EMULATOR_HOST']) ||
    Boolean(process.env['FIREBASE_AUTH_EMULATOR_HOST']) ||
    process.env['PILGRIM_USE_FIREBASE'] === 'true'
  );
}

export function createApp(options: CreateAppOptions = {}) {
  const app = new Hono<{ Variables: AppVariables }>();
  const envName = options.environment ?? process.env['PILGRIM_ENV'] ?? 'development';

  const bibleCdnBaseUrl = options.bibleCdnBaseUrl ?? process.env['PILGRIM_BIBLE_CDN_BASE_URL'];
  const effectiveBiblePublishAllowed =
    options.biblePublishAllowed ??
    ((Boolean(bibleCdnBaseUrl?.trim()) && process.env['PILGRIM_BIBLE_PUBLISH_ALLOWED'] === 'true') ||
      KRV1961_RIGHTS_MATRIX.publishAllowed);
  const bibleService =
    options.bibleDeliveryService ??
    (bibleCdnBaseUrl
      ? new CdnBibleDeliveryService({
          baseUrl: bibleCdnBaseUrl,
          contentVersion: process.env['PILGRIM_BIBLE_CONTENT_VERSION'],
          manifestHash: process.env['PILGRIM_BIBLE_MANIFEST_HASH'],
          publishAllowed: effectiveBiblePublishAllowed,
        })
      : new LocalReviewBibleDeliveryService({
          environment: envName,
          dataDir: options.dataDir,
        }));

  const useFirebase = shouldUseFirebaseBackend(envName);
  const authAdapter =
    options.authAdapter ?? new FirebaseAdminAuthAdapter({ environment: envName });

  let defaultAccountRepo:
    | InMemoryAccountAndDeletionRepository
    | FirestoreAccountAndDeletionRepository
    | null = null;
  const getDefaultAccountRepo = () => {
    if (!defaultAccountRepo) {
      defaultAccountRepo = useFirebase
        ? new FirestoreAccountAndDeletionRepository({ environment: envName })
        : new InMemoryAccountAndDeletionRepository();
    }
    return defaultAccountRepo;
  };

  let defaultReadingRepo: InMemoryReadingRepository | FirestoreReadingRepository | null = null;
  const getDefaultReadingRepo = () => {
    if (!defaultReadingRepo) {
      if (useFirebase) {
        defaultReadingRepo = new FirestoreReadingRepository({ environment: envName });
      } else {
        const acctRepo =
          options.accountRepository instanceof InMemoryAccountAndDeletionRepository
            ? options.accountRepository
            : defaultAccountRepo instanceof InMemoryAccountAndDeletionRepository
              ? defaultAccountRepo
              : undefined;
        defaultReadingRepo = new InMemoryReadingRepository(acctRepo);
      }
    }
    return defaultReadingRepo;
  };

  const accountRepo = options.accountRepository ?? getDefaultAccountRepo();
  const deletionRepo = options.deletionJobRepository ?? getDefaultAccountRepo();
  const readingRepo = options.readingRepository ?? getDefaultReadingRepo();
  const highlightRepo =
    options.highlightRepository ??
    (useFirebase
      ? new FirestoreHighlightRepository({ environment: envName })
      : new InMemoryHighlightRepository());
  const auditLogRepo =
    options.auditLogRepository ??
    (useFirebase
      ? new FirestoreAuditLogRepository({ environment: envName })
      : new InMemoryAuditLogRepository());
  const churchRankingRepo =
    options.churchRankingRepository ??
    (useFirebase
      ? new FirestoreChurchAndRankingRepository({ environment: envName })
      : new InMemoryChurchAndRankingRepository());
  const pepperKeyRing = options.pepperKeyRing ?? loadPepperKeyRing(envName);
  const adminAllowlistUids = options.adminAllowlistUids ?? parseAdminAllowlist();

  if (deletionRepo instanceof InMemoryAccountAndDeletionRepository) {
    if (readingRepo instanceof InMemoryReadingRepository) {
      deletionRepo.registerPurgeParticipant(readingRepo);
    }
    if (highlightRepo instanceof InMemoryHighlightRepository) {
      deletionRepo.registerPurgeParticipant(highlightRepo);
    }
    if (churchRankingRepo instanceof InMemoryChurchAndRankingRepository) {
      deletionRepo.registerPurgeParticipant(churchRankingRepo);
    }
  }

  const accountService = new AccountService({
    authAdapter,
    accountRepo,
    deletionRepo,
    pepperKeyRing,
    now: options.now,
  });

  const readingService = new ReadingService({
    readingRepo,
    progressScheme: options.progressScheme,
    enableServerOutbox: options.enableServerOutbox,
    now: options.now,
  });

  const highlightService = new HighlightService({
    highlightRepo,
    now: options.now,
  });

  const churchRankingService = new ChurchRankingService({
    churchRankingRepo,
    auditLogRepo,
    now: options.now,
  });

  const deletionService = new AccountDeletionService({
    deletionRepo,
    authAdapter,
    auditLogRepo,
    now: options.now,
    purgeRankingLinks: (userId) => churchRankingService.purgeUserRankingLinks(userId),
  });

  const allowedOrigins =
    options.allowedOrigins instanceof Set
      ? options.allowedOrigins
      : Array.isArray(options.allowedOrigins)
        ? new Set<string>(options.allowedOrigins)
        : parseAllowedOrigins(process.env['CORS_ALLOWED_ORIGINS'], envName);

  app.use('*', requestIdMiddleware);
  app.use(
    '*',
    createRedactedRequestLoggerMiddleware({
      environment: envName,
      logSink: options.logSink,
    }),
  );
  app.use('*', createCorsAllowlistMiddleware({ allowedOrigins }));
  if (options.rateLimit !== false) {
    app.use('*', createRateLimitMiddleware(options.rateLimit));
  }
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (envName === 'production') {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  });

  const healthPayload = () => ({
    ok: true,
    service: 'pilgrim-api',
    env: envName,
    node: process.version,
  });

  app.get('/healthz', (c) => c.json(healthPayload()));
  app.get('/v1/healthz', (c) => c.json(healthPayload()));

  app.get('/readyz', (c) => {
    return c.json({
      ready: true,
      schemaVersion: 1,
      translationPreview: KRV1961_RIGHTS_MATRIX.translationId,
      publishAllowed: effectiveBiblePublishAllowed,
    });
  });

  app.get('/v1/release-status', (c) => {
    return c.json({
      schemaVersion: 1,
      env: envName,
      krv1961: {
        translationId: KRV1961_RIGHTS_MATRIX.translationId,
        publishAllowed: effectiveBiblePublishAllowed,
        readerAllowed: KRV1961_RIGHTS_MATRIX.readerAllowed,
        offlineAllowed: KRV1961_RIGHTS_MATRIX.offlineAllowed,
      },
      decisions: {
        d01: 'd3+d2+d5-google-priority',
        d02: 'node24-cloud-run-deployed',
        d03: 'pixelcore+static-fallback',
        d04: '14-items+66-seals',
        d05: effectiveBiblePublishAllowed ? 'immutable-gcs-cdn-published' : 'golden-verified-awaiting-cdn-publish',
        d06: 'offline-cache-false-completion-false',
        d08: 'deletion-status-token-30d-ttl',
        d09: 'prod-isolated-mfa-allowlist',
        d10: 'beta1-ranking-v1-defaults',
      },
    });
  });

  app.get('/v1/onboarding-policy', (c) => {
    return c.json(DEFAULT_ONBOARDING_POLICY);
  });

  app.get('/v1/offline-policy', (c) => {
    return c.json(DEFAULT_OFFLINE_POLICY);
  });

  app.get('/v1/catalog/items', (c) => {
    return c.json({
      schemaVersion: 1,
      catalogVersion: 1,
      items: ITEM_CATALOG_V1,
    });
  });

  app.get('/v1/catalog/stages', (c) => {
    return c.json({
      schemaVersion: 1,
      stageConfigVersion: 1,
      stages: PILGRIMAGE_STAGES_V1,
    });
  });

  app.get('/v1/deletion-status', async (c) => {
    const rawToken = c.req.header('X-Deletion-Status-Token') ?? '';
    const status = await accountService.getDeletionStatusByReceiptToken(rawToken);
    c.header('Cache-Control', 'no-store');
    return c.json(status);
  });

  app.route('/v1/bible', createBibleRoutes(bibleService));
  app.route(
    '/v1/me',
    createAccountRoutes({
      authAdapter,
      accountService,
      readingService,
      highlightService,
    }),
  );
  app.route('/v1/recovery', createRecoveryRoutes({ authAdapter, accountService }));
  app.route('/v1', createReadingRoutes({ authAdapter, accountService, readingService }));
  app.route('/v1', createHighlightRoutes({ authAdapter, accountService, highlightService }));
  app.route(
    '/v1',
    createChurchRankingRoutes({ authAdapter, accountService, churchRankingService }),
  );
  app.route(
    '/v1/admin',
    createAdminRoutes({
      authAdapter,
      environment: envName,
      adminAllowlistUids,
      deletionRepo,
      deletionService,
      auditLogRepo,
      pepperKeyRing,
      churchRankingService,
      biblePublishAllowed: effectiveBiblePublishAllowed,
      now: options.now,
    }),
  );

  app.notFound((c) => {
    return jsonError(c, 404, 'NOT_FOUND', '요청한 API 경로를 찾을 수 없습니다.');
  });

  app.onError((err, c) => {
    if (err instanceof AppHttpError) {
      if (err.headers) {
        for (const [key, value] of Object.entries(err.headers)) {
          c.header(key, value);
        }
      }
      return jsonError(c, err.status, err.code, err.message, err.retryable);
    }

    if (err instanceof BibleDeliveryError) {
      return jsonError(c, err.status, err.code, err.message, err.retryable);
    }

    const message =
      envName === 'production'
        ? '일시적인 서버 오류가 발생했습니다.'
        : err instanceof Error
          ? err.message
          : 'INTERNAL_ERROR';
    return jsonError(c, 500, 'INTERNAL_ERROR', message, true);
  });

  return app;
}
