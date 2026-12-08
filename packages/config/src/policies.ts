import type { OfflinePolicyDto, OnboardingPolicyDto } from '@pilgrim/types';

export const CANDIDATE_KRV1961_CONTENT_VERSION =
  'candidate-f7321332e261bb248d94341a27aa6d57fe5c08e09445a6b750dc98cdcfdb4d86';

export const DEFAULT_OFFLINE_POLICY: OfflinePolicyDto = {
  policyVersion: 1,
  contentVersion: CANDIDATE_KRV1961_CONTENT_VERSION,
  contentCacheAllowed: false,
  offlineCompletionAllowed: false,
};

export const DEFAULT_ONBOARDING_POLICY: OnboardingPolicyDto = {
  policyVersion: 1,
  minimumAge: 14,
  defaultTranslationId: 'KRV1961',
  defaultReadingMode: 'WORD_WAY',
};

export const DEFAULT_COMEBACK_CONFIG = {
  configVersion: 1,
  inactivityDaysThreshold: 7,
} as const;

export const KRV1961_RIGHTS_MATRIX = {
  translationId: 'KRV1961',
  provider: '대한성서공회(Korean Bible Society)',
  attributionText: '성경전서 개역한글판(1961) · 대한성서공회 공식 본문',
  licenseEvidenceId: 'KBS-FAQ-2017-10-27',
  readerAllowed: true,
  offlineAllowed: false,
  searchAllowed: false,
  highlightAllowed: true,
  quoteShareAllowed: false,
  audioAllowed: false,
  publishAllowed: false,
} as const;
