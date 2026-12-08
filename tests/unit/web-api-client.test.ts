import { describe, expect, it } from 'vitest';
import { createPilgrimApiClient, PilgrimApiError } from '../../apps/web/src/lib/api-client.ts';

describe('web typed API client', () => {
  it('injects Authorization Bearer and AppCheck headers on protected mutations', async () => {
    let capturedUrl = '';
    let capturedMethod = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';

    const client = createPilgrimApiClient({
      baseUrl: 'https://api.pilgrim.test/',
      getIdToken: async () => 'firebase-id-token-123',
      getAppCheckToken: async () => 'app-check-token-456',
      fetchImpl: async (input, init) => {
        capturedUrl = String(input);
        capturedMethod = init?.method ?? 'GET';
        capturedHeaders = Object.fromEntries(new Headers(init?.headers).entries());
        capturedBody = typeof init?.body === 'string' ? init.body : '';
        return new Response(
          JSON.stringify({
            user: {
              id: 'usr_1',
              nickname: '순례자',
              locale: 'ko-KR',
              timezone: 'Asia/Seoul',
              status: 'ACTIVE',
              ageBand: 'ADULT_14_PLUS',
              currentPilgrimageId: 'pil_1',
              createdAt: '2026-12-08T00:00:00.000Z',
            },
            security: {
              approvedIdentities: [],
              hasActiveRecoveryKey: false,
              activePepperKeyVersion: null,
              recentSecurityEvents: [],
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const result = await client.createOrGetMe({
      ageBand: 'AGE_14_PLUS',
      nickname: '순례자',
      locale: 'ko-KR',
      timezone: 'Asia/Seoul',
      consent: {
        policyVersion: '1',
        noticeRef: 'pilgrim-onboarding-v1',
        items: {
          serviceTerms: true,
          privacyPolicy: true,
          sensitiveFaithData: true,
          churchRankingOptIn: false,
        },
      },
    });

    expect(result.user.id).toBe('usr_1');
    expect(capturedUrl).toBe('https://api.pilgrim.test/v1/me');
    expect(capturedMethod).toBe('POST');
    expect(capturedHeaders['authorization']).toBe('Bearer firebase-id-token-123');
    expect(capturedHeaders['x-firebase-appcheck']).toBe('app-check-token-456');
    expect(JSON.parse(capturedBody)).toMatchObject({ ageBand: 'AGE_14_PLUS' });
  });

  it('sends X-Deletion-Status-Token and maps structured API errors into PilgrimApiError', async () => {
    let seenDeletionHeader = '';
    const client = createPilgrimApiClient({
      baseUrl: 'https://api.pilgrim.test',
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/v1/deletion-status')) {
          seenDeletionHeader = new Headers(init?.headers).get('x-deletion-status-token') ?? '';
          return new Response(
            JSON.stringify({ status: 'DONE', step: 'DONE', completedAt: '2026-12-08T00:05:00.000Z' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            error: {
              code: 'RATE_LIMIT_EXCEEDED',
              message: '잠시 후 다시 시도해 주세요.',
              retryable: true,
              requestId: 'req-abc-123',
            },
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const status = await client.getDeletionStatus('receipt-xyz');
    expect(seenDeletionHeader).toBe('receipt-xyz');
    expect(status.step).toBe('DONE');

    await expect(client.searchChurches({ query: '새벽문', limit: 10 })).rejects.toEqual(
      expect.objectContaining({
        name: 'PilgrimApiError',
        status: 429,
        code: 'RATE_LIMIT_EXCEEDED',
        retryable: true,
        requestId: 'req-abc-123',
      }),
    );

    const failCatch = client.searchChurches().catch((err: unknown) => err);
    const errInstance = await failCatch;
    expect(errInstance).toBeInstanceOf(PilgrimApiError);
  });
});
