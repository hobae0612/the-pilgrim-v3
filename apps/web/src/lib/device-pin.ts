const PIN_PATTERN = /^\d{4,6}$/;
const PBKDF2_ITERATIONS = 100_000;
const BASE_LOCKOUT_MS = 30_000;
const MAX_FREE_ATTEMPTS = 5;

export interface StoredDevicePinRecord {
  algorithm: 'PBKDF2-SHA256';
  iterations: number;
  saltHex: string;
  hashHex: string;
  failedAttempts: number;
  lockedUntilEpochMs: number | null;
  createdAt: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isValidPinFormat(pin: string): boolean {
  return PIN_PATTERN.test(pin);
}

async function derivePinHashHex(pin: string, salt: Uint8Array): Promise<string> {
  const encoder = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
    },
    baseKey,
    256,
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

export async function createDevicePinRecord(
  pin: string,
  nowIso = new Date().toISOString(),
): Promise<StoredDevicePinRecord> {
  if (!isValidPinFormat(pin)) {
    throw new Error('INVALID_PIN_FORMAT');
  }
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const hashHex = await derivePinHashHex(pin, salt);

  return {
    algorithm: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltHex: bytesToHex(salt),
    hashHex,
    failedAttempts: 0,
    lockedUntilEpochMs: null,
    createdAt: nowIso,
  };
}

export function computePinLockoutMs(failedAttempts: number): number {
  if (failedAttempts < MAX_FREE_ATTEMPTS) {
    return 0;
  }
  const exponent = Math.min(failedAttempts - MAX_FREE_ATTEMPTS, 5);
  return BASE_LOCKOUT_MS * 2 ** exponent;
}

export async function verifyDevicePinAttempt(
  record: StoredDevicePinRecord,
  candidatePin: string,
  nowMs = Date.now(),
): Promise<{
  matched: boolean;
  locked: boolean;
  retryAfterSec: number;
  nextRecord: StoredDevicePinRecord;
}> {
  if (record.lockedUntilEpochMs !== null && nowMs < record.lockedUntilEpochMs) {
    return {
      matched: false,
      locked: true,
      retryAfterSec: Math.ceil((record.lockedUntilEpochMs - nowMs) / 1000),
      nextRecord: record,
    };
  }

  if (!isValidPinFormat(candidatePin)) {
    const nextAttempts = record.failedAttempts + 1;
    const lockoutMs = computePinLockoutMs(nextAttempts);
    const lockedUntilEpochMs = lockoutMs > 0 ? nowMs + lockoutMs : null;
    return {
      matched: false,
      locked: lockoutMs > 0,
      retryAfterSec: lockoutMs > 0 ? Math.ceil(lockoutMs / 1000) : 0,
      nextRecord: {
        ...record,
        failedAttempts: nextAttempts,
        lockedUntilEpochMs,
      },
    };
  }

  const saltBytes = hexToBytes(record.saltHex);
  const derived = await derivePinHashHex(candidatePin, saltBytes);
  const matched = constantTimeEqualHex(derived, record.hashHex);

  if (matched) {
    return {
      matched: true,
      locked: false,
      retryAfterSec: 0,
      nextRecord: {
        ...record,
        failedAttempts: 0,
        lockedUntilEpochMs: null,
      },
    };
  }

  const nextAttempts = record.failedAttempts + 1;
  const lockoutMs = computePinLockoutMs(nextAttempts);
  const lockedUntilEpochMs = lockoutMs > 0 ? nowMs + lockoutMs : null;

  return {
    matched: false,
    locked: lockoutMs > 0,
    retryAfterSec: lockoutMs > 0 ? Math.ceil(lockoutMs / 1000) : 0,
    nextRecord: {
      ...record,
      failedAttempts: nextAttempts,
      lockedUntilEpochMs,
    },
  };
}
