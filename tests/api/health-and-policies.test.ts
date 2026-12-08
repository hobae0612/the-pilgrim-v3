import { createApp } from '@pilgrim/api';
import { apiErrorSchema, offlinePolicySchema, onboardingPolicySchema } from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';

describe('pilgrim-api baseline contracts', () => {
  const app = createApp({ environment: 'test' });

  it('serves /healthz, /readyz, and /v1/release-status with X-Request-Id header', async () => {
    const healthRes = await app.request('/healthz');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('X-Request-Id')).toBeTruthy();
    expect(healthRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await healthRes.json()).toMatchObject({ ok: true, service: 'pilgrim-api', env: 'test' });

    const readyRes = await app.request('/readyz');
    expect(readyRes.status).toBe(200);
    expect(await readyRes.json()).toMatchObject({ ready: true, publishAllowed: false });

    const releaseRes = await app.request('/v1/release-status');
    expect(releaseRes.status).toBe(200);
    expect(await releaseRes.json()).toMatchObject({
      decisions: { d03: 'pixelcore+static-fallback', d04: '14-items+66-seals' },
    });
  });

  it('serves validated onboarding, offline, item catalog (14), and stage config (12)', async () => {
    const onboarding = onboardingPolicySchema.parse(
      await (await app.request('/v1/onboarding-policy')).json(),
    );
    expect(onboarding.minimumAge).toBe(14);

    const offline = offlinePolicySchema.parse(
      await (await app.request('/v1/offline-policy')).json(),
    );
    expect(offline.contentCacheAllowed).toBe(false);
    expect(offline.offlineCompletionAllowed).toBe(false);

    const itemsPayload = (await (await app.request('/v1/catalog/items')).json()) as {
      items: unknown[];
    };
    expect(itemsPayload.items).toHaveLength(14);

    const stagesPayload = (await (await app.request('/v1/catalog/stages')).json()) as {
      stages: unknown[];
    };
    expect(stagesPayload.stages).toHaveLength(12);
  });

  it('returns standard v3 error envelope on 404', async () => {
    const res = await app.request('/v1/does-not-exist');
    expect(res.status).toBe(404);
    const parsed = apiErrorSchema.parse(await res.json());
    expect(parsed.error.code).toBe('NOT_FOUND');
    expect(parsed.error.retryable).toBe(false);
  });
});
