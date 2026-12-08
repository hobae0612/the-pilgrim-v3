import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  computeRecoveryHmac,
  constantTimeHexEqual,
  generateRecoveryKey,
  loadPepperKeyRing,
  parseRecoveryKey,
  verifyRecoveryHmac,
} from '../../apps/api/src/security/recovery-crypto.ts';
import {
  computePinLockoutMs,
  createDevicePinRecord,
  isValidPinFormat,
  verifyDevicePinAttempt,
} from '../../apps/web/src/lib/device-pin.ts';

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
}

describe('P3 recovery key 128-bit crypto and pepper key rotation', () => {
  it('generates verifiable 128-bit recovery keys with checksum and rejects tampering', () => {
    const key = generateRecoveryKey();
    expect(key.formattedKey.startsWith('PLG-')).toBe(true);

    const parsed = parseRecoveryKey(key.formattedKey);
    expect(parsed).not.toBeNull();
    expect(parsed?.keyId).toBe(key.keyId);
    expect(parsed?.secret).toBe(key.secret);

    // Lowercase and missing hyphens should still normalize & pass
    expect(parseRecoveryKey(key.formattedKey.toLowerCase().replaceAll('-', ''))).toEqual(parsed);

    // Single-character tampering fails checksum
    const lastChar = key.formattedKey.at(-1) === '0' ? '1' : '0';
    const tampered = `${key.formattedKey.slice(0, -1)}${lastChar}`;
    expect(parseRecoveryKey(tampered)).toBeNull();
  });

  it('supports zero-downtime pepperKeyVersion verification across active and previous keys', () => {
    const key = generateRecoveryKey();
    const pepperV1 = 'pepper-secret-version-1-min-16-chars';
    const pepperV2 = 'pepper-secret-version-2-min-16-chars';

    const digestFromV1 = computeRecoveryHmac(key.keyId, key.secret, pepperV1);
    const ringAfterRotation = {
      activeVersion: 'v2',
      keys: {
        v1: pepperV1,
        v2: pepperV2,
      },
    };

    const verifySecretV1 = ringAfterRotation.keys['v1'];
    const verifySecretV2 = ringAfterRotation.keys['v2'];
    expect(verifySecretV1).toBeTruthy();
    expect(verifySecretV2).toBeTruthy();
    expect(verifyRecoveryHmac(key.keyId, key.secret, digestFromV1, verifySecretV1 ?? '')).toBe(true);
    expect(verifyRecoveryHmac(key.keyId, key.secret, digestFromV1, verifySecretV2 ?? '')).toBe(false);
    expect(constantTimeHexEqual(digestFromV1, digestFromV1)).toBe(true);

    expect(() => loadPepperKeyRing('production')).toThrow(/PILGRIM_RECOVERY_PEPPERS_JSON/);
  });
});

describe('P3 Web Crypto device PIN convenience lock', () => {
  it('hashes PIN with random PBKDF2 salt and enforces 5-failure exponential lockout', async () => {
    expect(isValidPinFormat('1234')).toBe(true);
    expect(isValidPinFormat('123')).toBe(false);
    expect(isValidPinFormat('12ab')).toBe(false);

    let record = await createDevicePinRecord('2468');
    expect(record.algorithm).toBe('PBKDF2-SHA256');
    expect(record.hashHex).not.toContain('2468');

    const baseTime = 1_700_000_000_000;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const fail = await verifyDevicePinAttempt(record, '0000', baseTime);
      expect(fail.matched).toBe(false);
      expect(fail.locked).toBe(false);
      record = fail.nextRecord;
    }

    // 5th failure triggers lockout (30s)
    const fifthFail = await verifyDevicePinAttempt(record, '0000', baseTime);
    expect(fifthFail.matched).toBe(false);
    expect(fifthFail.locked).toBe(true);
    expect(fifthFail.retryAfterSec).toBe(30);
    expect(computePinLockoutMs(5)).toBe(30_000);
    expect(computePinLockoutMs(6)).toBe(60_000);

    // Even correct PIN is blocked during local lockout window
    const blocked = await verifyDevicePinAttempt(fifthFail.nextRecord, '2468', baseTime + 5_000);
    expect(blocked.matched).toBe(false);
    expect(blocked.locked).toBe(true);

    // After lockout window expires, correct PIN succeeds and resets attempts
    const unlocked = await verifyDevicePinAttempt(fifthFail.nextRecord, '2468', baseTime + 31_000);
    expect(unlocked.matched).toBe(true);
    expect(unlocked.locked).toBe(false);
    expect(unlocked.nextRecord.failedAttempts).toBe(0);
  });
});
