import {
  evaluateBetaKpiSummary,
  evaluateComebackCohortReturn,
  evaluateRetentionCohort,
} from '@pilgrim/game-core';
import { betaKpiSummarySchema } from '@pilgrim/schemas';
import { describe, expect, it } from 'vitest';
import {
  AppHttpError,
  type AuthAdapter,
  InMemoryAccountAndDeletionRepository,
  InMemoryAuditLogRepository,
  createApp,
} from '../../apps/api/src/app.ts';
import type {
  AuthProviderUserRecord,
  VerifiedAuthToken,
  VerifiedGoogleOAuthToken,
} from '../../apps/api/src/security/auth-adapter.ts';

class MetricsAdminTestAuthAdapter implements AuthAdapter {
  private readonly tokens = new Map<string, { uid: string; provider: string; mfa?: string }>();

  bind(token: string, uid: string, provider: string, mfa?: string) {
    this.tokens.set(token, { uid, provider, ...(mfa ? { mfa } : {}) });
  }

  async verifyIdToken(idToken: string): Promise<VerifiedAuthToken> {
    const found = this.tokens.get(idToken);
    if (!found) {
      throw new AppHttpError('INVALID_AUTH_TOKEN', 401, 'Invalid token');
    }
    return {
      uid: found.uid,
      signInProvider: found.provider,
      authTimeSec: Math.floor(Date.parse('2026-12-08T10:00:00.000Z') / 1000),
      ...(found.mfa ? { mfaSecondFactor: found.mfa } : {}),
      firebaseIdentities: {},
    };
  }

  async verifyAppCheckToken(): Promise<void> {}
  async verifyGoogleOAuthIdToken(): Promise<VerifiedGoogleOAuthToken> {
    throw new Error('UNUSED');
  }
  async getUserRecord(uid: string): Promise<AuthProviderUserRecord> {
    return { uid, disabled: false, providerIds: [], creationTimeMs: Date.now() };
  }
  async revokeRefreshTokens(): Promise<void> {}
  async disableUser(): Promise<void> {}
  async deleteUser(): Promise<void> {}
}

describe('P9 Privacy-Safe Beta KPI, 19A Comeback Metrics, and /v1/admin/beta-metrics', () => {
  it('accurately evaluates 7-day inactivity & 30-day comeback return cohort', () => {
    const result = evaluateComebackCohortReturn(
      [
        // Active within < 7 days of asOfDate ('2026-11-15') -> never entered 7-day inactive cohort
        { activeDates: ['2026-11-01', '2026-11-07', '2026-11-12'] },
        // Gap 10 days (>=7 and <=37) -> entered inactive & returned within 30 days
        { activeDates: ['2026-11-01', '2026-11-11'] },
        // Gap 45 days (>=7 and >37) -> entered inactive & returned too late
        { activeDates: ['2026-10-01', '2026-11-15'] },
        // Last active 2026-11-01, no return by asOfDate 2026-11-15 -> inactive, not returned
        { activeDates: ['2026-11-01'] },
      ],
      { asOfEffectiveDate: '2026-11-15' },
    );

    expect(result.inactiveCohortCount).toBe(3);
    expect(result.returnedWithin30dCount).toBe(1);
    expect(result.returnRate).toBe(0.333);
  });

  it('evaluates D7 / D30 retention cohorts accurately', () => {
    const records = [
      { signupEffectiveDate: '2026-11-01', activeDates: ['2026-11-01', '2026-11-08', '2026-12-01'] },
      { signupEffectiveDate: '2026-11-01', activeDates: ['2026-11-01', '2026-11-05'] },
      // Signed up 3 days ago -> ineligible for D7 or D30
      { signupEffectiveDate: '2026-11-28', activeDates: ['2026-11-28'] },
    ];

    const d7 = evaluateRetentionCohort(records, 7, '2026-12-01');
    expect(d7.eligibleCohortCount).toBe(2);
    expect(d7.activeOnTargetDayCount).toBe(1);
    expect(d7.retentionRate).toBe(0.5);

    const d30 = evaluateRetentionCohort(records, 30, '2026-12-01');
    expect(d30.eligibleCohortCount).toBe(2);
    expect(d30.activeOnTargetDayCount).toBe(1);
    expect(d30.retentionRate).toBe(0.5);
  });

  it('suppresses rates below minCohortSize (10) and calculates full zero-PII KPIs when >= 10', () => {
    const smallSummary = evaluateBetaKpiSummary({
      asOfEffectiveDate: '2026-12-08',
      consentedUsers: [
        {
          signupEffectiveDate: '2026-11-01',
          completedChapterCount: 3,
          startedSecondPilgrimage: false,
          activeDates: ['2026-11-01', '2026-11-08'],
        },
      ],
    });
    expect(smallSummary.suppressed).toBe(true);
    expect(smallSummary.firstPilgrimageStartRate).toBeNull();
    expect(smallSummary.comebackCohortCount).toBe(0);
    expect(smallSummary.externalAnalyticsEnabled).toBe(false);

    const cohort = Array.from({ length: 10 }, (_, idx) => ({
      signupEffectiveDate: '2026-11-01',
      completedChapterCount: idx < 8 ? 5 : 0,
      startedSecondPilgrimage: idx < 2,
      activeDates:
        idx < 4
          ? ['2026-11-01', '2026-11-08', '2026-11-20', '2026-12-01']
          : idx < 6
            ? ['2026-11-01', '2026-11-20']
            : ['2026-11-01'],
    }));
    const fullSummary = betaKpiSummarySchema.parse(
      evaluateBetaKpiSummary({
        asOfEffectiveDate: '2026-12-01',
        consentedUsers: cohort,
      }),
    );

    expect(fullSummary.suppressed).toBe(false);
    expect(fullSummary.cohortSize).toBe(10);
    expect(fullSummary.firstPilgrimageStartRate).toBe(0.8);
    expect(fullSummary.secondPilgrimageStartRate).toBe(0.2);
    expect(fullSummary.d7RetentionRate).toBe(0.4);
    expect(fullSummary.d30RetentionRate).toBe(0.4);
    expect(fullSummary.comebackCohortCount).toBe(10);
    expect(fullSummary.comebackReturnedCount).toBe(6);
    expect(fullSummary.comeback7dTo30dReturnRate).toBe(0.6);
    expect(fullSummary.externalAnalyticsEnabled).toBe(false);

    const serialized = JSON.stringify(fullSummary);
    expect(serialized).not.toContain('userId');
    expect(serialized).not.toContain('churchId');
  });

  it('serves GET /v1/admin/beta-metrics only to MFA-verified allowlisted admins', async () => {
    const fixedClock = new Date('2026-12-08T10:00:00.000Z');
    const authAdapter = new MetricsAdminTestAuthAdapter();
    authAdapter.bind('tok-anon', 'uid-admin', 'anonymous', 'totp');
    authAdapter.bind('tok-admin', 'uid-admin', 'google.com', 'totp');

    const accountRepo = new InMemoryAccountAndDeletionRepository();
    const auditLogRepo = new InMemoryAuditLogRepository();
    const app = createApp({
      environment: 'test',
      authAdapter,
      accountRepository: accountRepo,
      deletionJobRepository: accountRepo,
      auditLogRepository: auditLogRepo,
      adminAllowlistUids: new Set(['uid-admin']),
      now: () => fixedClock,
    });

    expect(
      (await app.request('/v1/admin/beta-metrics', { headers: { Authorization: 'Bearer tok-anon' } })).status,
    ).toBe(403);

    const res = await app.request('/v1/admin/beta-metrics', {
      headers: { Authorization: 'Bearer tok-admin' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      kpi: unknown;
      releaseReadiness: {
        goldenVerified: boolean;
        publishAllowed: boolean;
        externalAnalyticsEnabled: boolean;
      };
    };
    const kpi = betaKpiSummarySchema.parse(body.kpi);
    expect(kpi.suppressed).toBe(true);
    expect(kpi.externalAnalyticsEnabled).toBe(false);
    expect(body.releaseReadiness.goldenVerified).toBe(true);
    expect(body.releaseReadiness.publishAllowed).toBe(false);
    expect(body.releaseReadiness.externalAnalyticsEnabled).toBe(false);
  });
});
