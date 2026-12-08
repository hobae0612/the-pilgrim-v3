import { sha256Hex } from './recovery-crypto.ts';

const SENSITIVE_KEY_PATTERNS = [
  'authorization',
  'token',
  'idtoken',
  'googleidtoken',
  'recoverykey',
  'proofverifier',
  'sessiontoken',
  'statusreceipttoken',
  'pin',
  'pepper',
  'secret',
  'password',
  'selectedtext',
  'rawbody',
  'body',
] as const;

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SENSITIVE_KEY_PATTERNS.some((pattern) => lower === pattern || lower.includes(pattern));
}

function redactValue(value: unknown, depth: number): unknown {
  if (depth > 4) {
    return '[TRUNCATED]';
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  const result: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveKey(key)) {
      result[key] = '[REDACTED]';
    } else {
      result[key] = redactValue(nested, depth + 1);
    }
  }
  return result;
}

/**
 * §24.4 운영 로그 마스킹: PIN·Auth Token·복구키·Secret·본문 개인 기록·request body를 로그에서 제거한다.
 */
export function redactSensitiveForLog(entry: Record<string, unknown>): Record<string, unknown> {
  return redactValue(entry, 0) as Record<string, unknown>;
}

export function hashAuditSummary(input: unknown): string {
  return sha256Hex(JSON.stringify(input ?? null));
}
