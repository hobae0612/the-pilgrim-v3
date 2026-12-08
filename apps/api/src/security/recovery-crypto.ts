import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

const BASE32_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const DEV_FALLBACK_PEPPER_SECRET = 'pilgrim-dev-local-pepper-do-not-use-in-production-v1';

const pepperMapSchema = z.record(z.string().min(1), z.string().min(16));

export interface PepperKeyRing {
  activeVersion: string;
  keys: Record<string, string>;
}

export function loadPepperKeyRing(environment: string): PepperKeyRing {
  const rawJson = process.env['PILGRIM_RECOVERY_PEPPERS_JSON'];
  const configuredActive = process.env['PILGRIM_RECOVERY_ACTIVE_PEPPER_VERSION'];

  if (rawJson) {
    const parsed = pepperMapSchema.parse(JSON.parse(rawJson) as unknown);
    const versions = Object.keys(parsed);
    const activeVersion = configuredActive ?? versions[0];
    if (!activeVersion || !parsed[activeVersion]) {
      throw new Error('INVALID_ACTIVE_PEPPER_VERSION');
    }
    return { activeVersion, keys: parsed };
  }

  if (environment === 'production') {
    throw new Error('PILGRIM_RECOVERY_PEPPERS_JSON_REQUIRED_IN_PRODUCTION');
  }

  return {
    activeVersion: 'v1',
    keys: {
      v1: DEV_FALLBACK_PEPPER_SECRET,
    },
  };
}

function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31] ?? '';
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31] ?? '';
  }

  return output;
}

function computeChecksum(keyId: string, secret: string): string {
  const digest = createHash('sha256')
    .update(`${keyId}:${secret}`, 'utf8')
    .digest();
  const c1 = BASE32_ALPHABET[(digest[0] ?? 0) & 31] ?? '0';
  const c2 = BASE32_ALPHABET[(digest[1] ?? 0) & 31] ?? '0';
  return `${c1}${c2}`;
}

export interface GeneratedRecoveryKey {
  keyId: string;
  secret: string;
  formattedKey: string;
}

export function generateRecoveryKey(): GeneratedRecoveryKey {
  // 16 random bytes = 128-bit cryptographic entropy
  const entropy = randomBytes(16);
  const keyId = randomBytes(4).toString('hex');
  const secret = encodeBase32(entropy);
  const checksum = computeChecksum(keyId, secret);
  const payload = `${secret}${checksum}`;
  const groups: string[] = [];
  for (let i = 0; i < payload.length; i += 4) {
    groups.push(payload.slice(i, i + 4));
  }
  const formattedKey = `PLG-${keyId.toUpperCase()}-${groups.join('-')}`;

  return { keyId, secret, formattedKey };
}

export interface ParsedRecoveryKey {
  keyId: string;
  secret: string;
}

export function parseRecoveryKey(raw: string): ParsedRecoveryKey | null {
  const compact = raw.toUpperCase().replace(/[\s-]+/g, '');
  if (!compact.startsWith('PLG') || compact.length !== 39) {
    return null;
  }

  const keyId = compact.slice(3, 11).toLowerCase();
  const secret = compact.slice(11, 37);
  const checksum = compact.slice(37, 39);

  if (!/^[0-9a-f]{8}$/.test(keyId) || !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(secret)) {
    return null;
  }

  const expectedChecksum = computeChecksum(keyId, secret);
  const actualBuf = Buffer.from(checksum, 'utf8');
  const expectedBuf = Buffer.from(expectedChecksum, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  return { keyId, secret };
}

export function computeRecoveryHmac(
  keyId: string,
  secret: string,
  pepperSecret: string,
): string {
  return createHmac('sha256', pepperSecret)
    .update(`${keyId}:${secret}`, 'utf8')
    .digest('hex');
}

export function verifyRecoveryHmac(
  keyId: string,
  secret: string,
  expectedDigest: string,
  pepperSecret: string,
): boolean {
  const actualDigest = computeRecoveryHmac(keyId, secret, pepperSecret);
  return constantTimeHexEqual(actualDigest, expectedDigest);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || !/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) {
    return false;
  }
  const bufA = Buffer.from(a.toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.toLowerCase(), 'utf8');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}
