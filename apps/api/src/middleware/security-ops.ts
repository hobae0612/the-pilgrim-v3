import type { Context, MiddlewareHandler } from 'hono';
import { redactSensitiveForLog } from '../security/log-redaction.ts';
import { jsonError } from './error-handler.ts';
import type { AppVariables } from './request-id.ts';

const DEFAULT_DEV_ORIGINS = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:5174',
  'http://localhost:5174',
  'http://127.0.0.1:4173',
  'http://localhost:4173',
] as const;

export function parseAllowedOrigins(
  rawValue = process.env['CORS_ALLOWED_ORIGINS'] ?? '',
  envName = process.env['PILGRIM_ENV'] ?? 'development',
): ReadonlySet<string> {
  const origins = new Set<string>();
  const parts = rawValue
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  for (const part of parts) {
    try {
      const parsed = new URL(part);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore invalid origin entries so misconfiguration fails closed rather than opening CORS.
    }
  }

  if (origins.size === 0 && envName !== 'production') {
    for (const devOrigin of DEFAULT_DEV_ORIGINS) {
      origins.add(devOrigin);
    }
  }

  return origins;
}

export function createCorsAllowlistMiddleware(options: {
  allowedOrigins: ReadonlySet<string>;
}): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    const origin = c.req.header('origin')?.trim();
    if (!origin) {
      await next();
      return;
    }

    if (!options.allowedOrigins.has(origin)) {
      return jsonError(c, 403, 'CORS_ORIGIN_DENIED', '허용되지 않은 Origin 요청입니다.');
    }

    c.header('Access-Control-Allow-Origin', origin);
    c.header('Vary', 'Origin');
    c.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    c.header(
      'Access-Control-Allow-Headers',
      'Authorization,Content-Type,X-Request-Id,X-Firebase-AppCheck,X-Admin-Session-Token,X-Deletion-Status-Token',
    );
    c.header('Access-Control-Max-Age', '600');

    if (c.req.method === 'OPTIONS') {
      return c.body(null, 204);
    }

    await next();
  };
}

export interface RateLimitOptions {
  windowMs?: number | undefined;
  maxRequests?: number | undefined;
  adminMaxRequests?: number | undefined;
  now?: (() => number) | undefined;
  keyExtractor?: ((c: Context<{ Variables: AppVariables }>) => string) | undefined;
}

interface RateBucket {
  count: number;
  resetAtMs: number;
}

function defaultClientKey(c: Context<{ Variables: AppVariables }>): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) {
      return first;
    }
  }
  const realIp = c.req.header('x-real-ip')?.trim();
  if (realIp) {
    return realIp;
  }
  return 'local-client';
}

export function createRateLimitMiddleware(
  options: RateLimitOptions = {},
): MiddlewareHandler<{ Variables: AppVariables }> {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 180;
  const adminMaxRequests = options.adminMaxRequests ?? 60;
  const nowFn = options.now ?? (() => Date.now());
  const keyExtractor = options.keyExtractor ?? defaultClientKey;
  const buckets = new Map<string, RateBucket>();

  return async (c, next) => {
    const path = c.req.path;
    if (path === '/healthz' || path === '/readyz' || c.req.method === 'OPTIONS') {
      await next();
      return;
    }

    const nowMs = nowFn();
    if (buckets.size > 5000) {
      for (const [k, bucket] of buckets) {
        if (bucket.resetAtMs <= nowMs) {
          buckets.delete(k);
        }
      }
    }

    const bucketScope = path.startsWith('/v1/admin') ? 'admin' : 'api';
    const limit = bucketScope === 'admin' ? adminMaxRequests : maxRequests;
    const key = `${bucketScope}:${keyExtractor(c)}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAtMs <= nowMs) {
      bucket = {
        count: 0,
        resetAtMs: nowMs + windowMs,
      };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, limit - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAtMs - nowMs) / 1000));

    c.header('X-RateLimit-Limit', String(limit));
    c.header('X-RateLimit-Remaining', String(remaining));
    c.header('X-RateLimit-Reset', String(resetSeconds));

    if (bucket.count > limit) {
      c.header('Retry-After', String(resetSeconds));
      return jsonError(
        c,
        429,
        'RATE_LIMIT_EXCEEDED',
        '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
        true,
      );
    }

    await next();
  };
}

export interface RedactedRequestLoggerOptions {
  environment?: string | undefined;
  logSink?: ((entry: Record<string, unknown>) => void) | undefined;
  now?: (() => number) | undefined;
}

export function createRedactedRequestLoggerMiddleware(
  options: RedactedRequestLoggerOptions = {},
): MiddlewareHandler<{ Variables: AppVariables }> {
  const envName = options.environment ?? process.env['PILGRIM_ENV'] ?? 'development';
  const nowFn = options.now ?? (() => Date.now());
  const sink =
    options.logSink ??
    (envName === 'production' || process.env['PILGRIM_REQUEST_LOG'] === 'true'
      ? (entry: Record<string, unknown>) => {
          console.info(JSON.stringify(entry));
        }
      : null);

  return async (c, next) => {
    const startedAt = nowFn();
    try {
      await next();
    } finally {
      if (sink) {
        const redacted = redactSensitiveForLog({
          level: 'info',
          event: 'http_request',
          requestId: c.get('requestId'),
          method: c.req.method,
          path: c.req.path,
          status: c.res.status,
          durationMs: Math.max(0, nowFn() - startedAt),
          origin: c.req.header('origin') ?? null,
        });
        sink(redacted);
      }
    }
  };
}
